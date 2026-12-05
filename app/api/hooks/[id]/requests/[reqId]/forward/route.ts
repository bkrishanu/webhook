import { NextRequest, NextResponse } from "next/server";
import { addDeliveries, getForwards, getRequest } from "@/lib/store";
import { badHookId, handleError, isValidHookId } from "@/lib/api";
import { deliver, forwardToAll, sourceFromStored } from "@/lib/forward";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ id: string; reqId: string }> };

/**
 * Resends a stored request. With { destinationId } it goes to that destination
 * regardless of its conditions or on/off switch; without, to every enabled
 * destination whose conditions match (as when it first arrived).
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id, reqId } = await ctx.params;
  if (!isValidHookId(id)) return badHookId();
  try {
    const input = (await req.json().catch(() => ({}))) as { destinationId?: string };
    const [captured, forwards] = await Promise.all([getRequest(id, reqId), getForwards(id)]);
    if (!captured) return NextResponse.json({ error: "Request not found" }, { status: 404 });

    const source = sourceFromStored(captured);
    let results;
    if (input.destinationId) {
      const dest = forwards.destinations.find((d) => d.id === input.destinationId);
      if (!dest) return NextResponse.json({ error: "That destination no longer exists" }, { status: 404 });
      results = [await deliver(id, dest, source, { manual: true, ignoreConditions: true })];
    } else {
      if (!forwards.destinations.some((d) => d.enabled)) {
        return NextResponse.json({ error: "No forwarding destinations are turned on" }, { status: 400 });
      }
      results = await forwardToAll(id, forwards.destinations, source, { manual: true });
    }
    const deliveries = await addDeliveries(id, reqId, results);
    return NextResponse.json({ deliveries, bodyTruncated: captured.bodyTruncated });
  } catch (err) {
    return handleError(err);
  }
}
