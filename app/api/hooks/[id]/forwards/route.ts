import { NextRequest, NextResponse } from "next/server";
import { getForwards, setForwards } from "@/lib/store";
import { badHookId, handleError, isValidHookId } from "@/lib/api";
import { redactForwardConfig, sanitizeForwardConfig } from "@/lib/forward-shared";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Forwarding destinations. Secret header values are never returned. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isValidHookId(id)) return badHookId();
  try {
    return NextResponse.json(redactForwardConfig(await getForwards(id)), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleError(err);
  }
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isValidHookId(id)) return badHookId();
  try {
    const input = await req.json().catch(() => null);
    const { config, error } = sanitizeForwardConfig(input, await getForwards(id));
    if (!config) return NextResponse.json({ error }, { status: 400 });
    await setForwards(id, config);
    return NextResponse.json(redactForwardConfig(config));
  } catch (err) {
    return handleError(err);
  }
}
