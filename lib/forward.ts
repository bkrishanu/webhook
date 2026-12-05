/**
 * Server-side forwarding: sends a captured request on to its destinations
 * and records each attempt as a Delivery.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { firstFailedCondition } from "./forward-shared";
import { renderTemplate, type TemplateContext } from "./template";
import {
  type CapturedRequest,
  type Delivery,
  type ForwardDestination,
  FORWARD_TIMEOUT_MS,
  MAX_DELIVERY_RESPONSE_CHARS,
} from "./types";

/** Requests that already went through this many HookNest forwards are not forwarded again. */
const MAX_HOPS = 3;
export const HOPS_HEADER = "x-hooknest-hops";

// Headers never copied from the incoming request when replaying it.
const DROP_HEADERS =
  /^(host|connection|keep-alive|transfer-encoding|te|trailer|upgrade|content-length|accept-encoding|cookie|forwarded|via|proxy-.*|x-forwarded-.*|x-real-ip|x-vercel-.*|x-middleware-.*|x-matched-path|x-invoke-.*|cf-.*|cdn-loop|x-hooknest-.*)$/i;

const TEXTUAL = /^(text\/|application\/(json|xml|x-www-form-urlencoded|javascript|graphql|problem\+json|.*\+json|.*\+xml))/i;

// ---------------- URL safety (SSRF protection) ----------------

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
}
const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => (n >>> (32 - bits)) === ipv4ToInt(base) >>> (32 - bits));
  }
  const v6 = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

const allowPrivate = () => process.env.NODE_ENV !== "production" || process.env.HOOKNEST_ALLOW_PRIVATE_FORWARDING === "1";

/** Throws with a readable message when the URL may not be forwarded to. */
export async function assertForwardable(rawUrl: string, hookId: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http:// and https:// URLs can be used");
  if (url.username || url.password) throw new Error("URLs with a username or password are not allowed; use a secret header");
  if (url.pathname.startsWith(`/h/${hookId}`)) throw new Error("A webhook can't forward to itself");
  if (allowPrivate()) return url;

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || /\.(localhost|local|internal|home\.arpa)$/.test(host)) {
    throw new Error("Private and internal addresses can't be forwarded to");
  }
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0) throw new Error(`Could not resolve ${host}`);
  if (addresses.some(isPrivateAddress)) throw new Error("Private and internal addresses can't be forwarded to");
  return url;
}

// ---------------- Sending ----------------

export interface ForwardSource {
  req: CapturedRequest;
  /** Exact body bytes (the full body when forwarding live, the stored copy on resend). */
  body: Uint8Array;
  /** Body as text for templates ("" when binary). */
  bodyText: string;
  /** Hop count of the incoming request. */
  hops: number;
}

export function sourceFromStored(req: CapturedRequest): ForwardSource {
  const body = req.bodyEncoding === "base64" ? new Uint8Array(Buffer.from(req.body, "base64")) : new TextEncoder().encode(req.body);
  return {
    req,
    body,
    bodyText: req.bodyEncoding === "text" ? req.body : "",
    hops: Number(req.headers[HOPS_HEADER] ?? 0) || 0,
  };
}

const ctxOf = (src: ForwardSource): TemplateContext => ({ ...src.req, body: src.bodyText });

function buildUrl(dest: ForwardDestination, src: ForwardSource, ctx: TemplateContext): string {
  let url = renderTemplate(dest.url.trim(), ctx, "url");
  if (dest.mode === "original" && dest.appendPath) {
    const u = new URL(url);
    const sub = src.req.path && src.req.path !== "/" ? src.req.path : "";
    if (sub) u.pathname = u.pathname.replace(/\/$/, "") + sub;
    const q = src.req.url.indexOf("?");
    if (q >= 0) {
      new URLSearchParams(src.req.url.slice(q + 1)).forEach((v, k) => u.searchParams.append(k, v));
    }
    url = u.toString();
  }
  return url;
}

async function readResponse(res: Response): Promise<Pick<Delivery, "responseBody" | "responseTruncated" | "responseContentType">> {
  const contentType = res.headers.get("content-type") ?? "";
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength === 0) return { responseContentType: contentType, responseBody: "" };
  if (contentType && !TEXTUAL.test(contentType)) {
    return { responseContentType: contentType, responseBody: `(${buf.byteLength} bytes of ${contentType})` };
  }
  const text = new TextDecoder().decode(buf);
  return {
    responseContentType: contentType,
    responseBody: text.slice(0, MAX_DELIVERY_RESPONSE_CHARS),
    responseTruncated: text.length > MAX_DELIVERY_RESPONSE_CHARS || undefined,
  };
}

/** Sends one request to one destination. Never throws. */
export async function deliver(
  hookId: string,
  dest: ForwardDestination,
  src: ForwardSource,
  opts: { manual?: boolean; ignoreConditions?: boolean } = {},
): Promise<Delivery> {
  const started = Date.now();
  const ctx = ctxOf(src);
  const base: Delivery = {
    id: crypto.randomUUID(),
    destinationId: dest.id,
    destinationName: dest.name,
    method: dest.mode === "original" ? src.req.method : dest.method,
    url: dest.url,
    at: started,
    durationMs: 0,
    outcome: "failed",
    manual: opts.manual || undefined,
  };

  if (!opts.ignoreConditions) {
    const failed = firstFailedCondition(dest.conditions, ctx);
    if (failed) return { ...base, outcome: "skipped", error: `Condition not met: ${failed}` };
  }
  // Loop protection only applies to automatic forwarding, not to a manual resend or test.
  if (!opts.manual && src.hops >= MAX_HOPS) {
    return { ...base, outcome: "skipped", error: `Not forwarded: this request already passed through ${src.hops} HookNest forwards (loop protection)` };
  }

  try {
    const url = buildUrl(dest, src, ctx);
    base.url = url;
    await assertForwardable(url, hookId);

    const headers = new Headers();
    let body: BodyInit | undefined;
    if (dest.mode === "original") {
      for (const [k, v] of Object.entries(src.req.headers)) {
        if (!DROP_HEADERS.test(k)) {
          try {
            headers.set(k, v);
          } catch {
            /* skip invalid header */
          }
        }
      }
      if (src.req.ip && src.req.ip !== "unknown") headers.set("X-Forwarded-For", src.req.ip);
      if (!["GET", "HEAD"].includes(src.req.method) && src.body.byteLength) body = src.body as BodyInit;
    } else {
      if (dest.contentType) headers.set("Content-Type", dest.contentType);
      if (!["GET", "HEAD"].includes(dest.method)) {
        body = renderTemplate(dest.body, ctx, /json/i.test(dest.contentType));
      }
    }
    for (const h of dest.headers) {
      const value = renderTemplate(h.value, ctx).replace(/[\r\n]+/g, " ").trim();
      if (!h.key.trim() || !value) continue;
      try {
        headers.set(h.key.trim(), value);
      } catch {
        throw new Error(`Invalid header “${h.key}”`);
      }
    }
    headers.set("X-HookNest-Request-Id", src.req.id);
    headers.set("X-HookNest-Hops", String(src.hops + 1));
    if (!headers.has("user-agent")) headers.set("User-Agent", "HookNest-Forwarder/1.0");

    const res = await fetch(url, {
      method: base.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      cache: "no-store",
    });
    const info = await readResponse(res);
    return {
      ...base,
      ...info,
      status: res.status,
      outcome: res.status >= 200 && res.status < 300 ? "success" : "failed",
      error: res.status >= 300 && res.status < 400 ? `Redirect to ${res.headers.get("location") ?? "?"} (redirects are not followed)` : undefined,
      durationMs: Date.now() - started,
    };
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    let message = err.name === "TimeoutError" ? `Timed out after ${FORWARD_TIMEOUT_MS / 1000}s` : err.message;
    if (err.cause?.code) message = `${message} (${err.cause.code})`;
    return { ...base, outcome: "failed", error: message, durationMs: Date.now() - started };
  }
}

/** Forwards to every enabled destination in parallel. */
export async function forwardToAll(
  hookId: string,
  destinations: ForwardDestination[],
  src: ForwardSource,
  opts: { manual?: boolean } = {},
): Promise<Delivery[]> {
  const enabled = destinations.filter((d) => d.enabled);
  return Promise.all(enabled.map((d) => deliver(hookId, d, src, opts)));
}
