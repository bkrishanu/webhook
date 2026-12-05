import { NextRequest, NextResponse } from "next/server";
import { getForwards, getRequest, listRequestsSince } from "@/lib/store";
import { badHookId, handleError, isValidHookId } from "@/lib/api";
import { firstFailedCondition, sanitizeForwardConfig } from "@/lib/forward-shared";
import { deliver, sourceFromStored } from "@/lib/forward";
import type { CapturedRequest } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Sends one (possibly unsaved) destination a request, so it can be tried out
 * from the editor. Uses the given captured request, the latest one, or a sample.
 * The result is returned but not stored.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isValidHookId(id)) return badHookId();
  try {
    const input = (await req.json().catch(() => null)) as { destination?: unknown; requestId?: string } | null;
    // Sanitizing fills in stored secret values for secret headers left blank.
    const { config, error } = sanitizeForwardConfig({ destinations: [input?.destination] }, await getForwards(id));
    if (!config) return NextResponse.json({ error }, { status: 400 });
    const dest = { ...config.destinations[0], enabled: true };

    let captured: CapturedRequest | null = input?.requestId ? await getRequest(id, input.requestId) : null;
    captured ??= (await listRequestsSince(id, 0))[0] ?? null;
    captured ??= sampleRequest(id);

    const source = sourceFromStored(captured);
    const conditionFailed = firstFailedCondition(dest.conditions, { ...captured, body: source.bodyText });
    const delivery = await deliver(id, dest, source, { manual: true, ignoreConditions: true });
    return NextResponse.json({
      delivery,
      usedRequest: { id: captured.id, method: captured.method, path: captured.path, sample: captured.id.startsWith("sample-") },
      conditionFailed,
    });
  } catch (err) {
    return handleError(err);
  }
}

function sampleRequest(hookId: string): CapturedRequest {
  const body = JSON.stringify({
    event: "hooknest.test",
    message: "Test message from HookNest",
    title: "HookNest test",
    description: "Sent from the forwarding editor",
    link: "https://example.com",
    image_url: "https://picsum.photos/600/400",
  });
  return {
    id: `sample-${crypto.randomUUID()}`,
    hookId,
    method: "POST",
    path: "/",
    url: `/h/${hookId}`,
    query: {},
    headers: { "content-type": "application/json" },
    body,
    bodyEncoding: "text",
    bodyTruncated: false,
    size: body.length,
    contentType: "application/json",
    ip: "unknown",
    userAgent: "HookNest test",
    receivedAt: Date.now(),
  };
}
