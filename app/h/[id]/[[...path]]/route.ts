import { after, NextRequest, NextResponse } from "next/server";
import { addDeliveries, getConfig, getForwards, saveRequest } from "@/lib/store";
import { badHookId, handleError, isValidHookId } from "@/lib/api";
import { CapturedRequest, MAX_BODY_BYTES, MAX_STORED_RESPONSE_CHARS } from "@/lib/types";
import { renderTemplate, type TemplateContext } from "@/lib/template";
import { forwardToAll, HOPS_HEADER } from "@/lib/forward";

export const dynamic = "force-dynamic";
// Leaves room for forwarding, which runs after the response is sent.
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string; path?: string[] }> };

const TEXT_TYPES = /^(text\/|application\/(json|xml|x-www-form-urlencoded|javascript|graphql|.*\+json|.*\+xml))/i;
const HIDDEN_HEADERS = /^(x-vercel-|x-middleware-|x-matched-path|forwarded$)/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "*",
  "Access-Control-Allow-Headers": "*",
};

async function capture(req: NextRequest, ctx: Ctx) {
  const { id, path } = await ctx.params;
  if (!isValidHookId(id)) return badHookId();

  try {
    const buf = new Uint8Array(await req.arrayBuffer());
    const contentType = req.headers.get("content-type") ?? "";
    const truncated = buf.byteLength > MAX_BODY_BYTES;
    const slice = truncated ? buf.subarray(0, MAX_BODY_BYTES) : buf;
    const isText = buf.byteLength === 0 || !contentType || TEXT_TYPES.test(contentType);

    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
      if (!HIDDEN_HEADERS.test(key)) headers[key] = value;
    });

    const query: Record<string, string | string[]> = {};
    req.nextUrl.searchParams.forEach((value, key) => {
      const prev = query[key];
      query[key] = prev === undefined ? value : Array.isArray(prev) ? [...prev, value] : [prev, value];
    });

    const captured: CapturedRequest = {
      id: crypto.randomUUID(),
      hookId: id,
      method: req.method,
      path: "/" + (path ?? []).join("/"),
      url: req.nextUrl.pathname + req.nextUrl.search,
      query,
      headers,
      body: isText ? new TextDecoder().decode(slice) : Buffer.from(slice).toString("base64"),
      bodyEncoding: isText ? "text" : "base64",
      bodyTruncated: truncated,
      size: buf.byteLength,
      contentType,
      ip:
        req.headers.get("x-real-ip") ??
        req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
        "unknown",
      userAgent: req.headers.get("user-agent") ?? "",
      receivedAt: Date.now(),
    };

    const [config, forwards] = await Promise.all([getConfig(id), getForwards(id)]);

    // Fill template placeholders ({{body.x}}, {{headers.y}}, ...) from this request.
    // Use the full body text, not the stored (possibly truncated) copy.
    const ctx: TemplateContext = { ...captured, body: isText ? new TextDecoder().decode(buf) : "" };
    const jsonMode = /json/i.test(config.contentType);
    const responseBody = renderTemplate(config.body, ctx, jsonMode);

    const resHeaders = new Headers(CORS);
    if (config.contentType) resHeaders.set("Content-Type", config.contentType);
    for (const h of config.headers) {
      if (h.key.trim()) {
        try {
          resHeaders.set(h.key.trim(), renderTemplate(h.value, ctx).replace(/[\r\n]+/g, " "));
        } catch {
          /* ignore invalid header names or values */
        }
      }
    }
    resHeaders.set("X-HookNest-Request-Id", captured.id);

    const noBody = req.method === "HEAD" || [204, 304].includes(config.status);
    const sentBody = noBody ? "" : responseBody;
    const sentHeaders: Record<string, string> = {};
    resHeaders.forEach((v, k) => {
      if (!k.startsWith("access-control-")) sentHeaders[k] = v;
    });
    captured.response = {
      status: config.status,
      contentType: config.contentType,
      body: sentBody.slice(0, MAX_STORED_RESPONSE_CHARS),
      bodyTruncated: sentBody.length > MAX_STORED_RESPONSE_CHARS || undefined,
      headers: sentHeaders,
    };

    await saveRequest(captured);

    // Forward to the configured destinations after the caller has its response.
    if (forwards.destinations.some((d) => d.enabled)) {
      const source = {
        req: captured,
        body: buf,
        bodyText: ctx.body,
        hops: Number(req.headers.get(HOPS_HEADER) ?? 0) || 0,
      };
      after(async () => {
        try {
          const deliveries = await forwardToAll(id, forwards.destinations, source);
          await addDeliveries(id, captured.id, deliveries);
        } catch (err) {
          console.error("forwarding failed", err);
        }
      });
    }

    return new NextResponse(noBody ? null : sentBody, { status: config.status, headers: resHeaders });
  } catch (err) {
    return handleError(err);
  }
}

export {
  capture as GET,
  capture as POST,
  capture as PUT,
  capture as PATCH,
  capture as DELETE,
  capture as HEAD,
  capture as OPTIONS,
};
