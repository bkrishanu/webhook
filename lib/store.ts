import { Redis } from "@upstash/redis";
import {
  CapturedRequest,
  DEFAULT_RESPONSE,
  Delivery,
  ForwardConfig,
  MAX_DELIVERIES_PER_REQUEST,
  MAX_REQUESTS,
  ResponseConfig,
  RETENTION_SECONDS,
} from "./types";

/**
 * Storage layer. Uses Upstash Redis when credentials are present
 * (KV_REST_API_* from the Vercel Marketplace, or UPSTASH_REDIS_REST_*).
 * During local development without credentials it falls back to memory.
 */

export class StorageNotConfiguredError extends Error {
  constructor() {
    super(
      "Storage is not configured. Connect Upstash Redis to this Vercel project (see README).",
    );
  }
}

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const redis = url && token ? new Redis({ url, token, automaticDeserialization: false }) : null;

// ---- in-memory fallback (local dev only) ----
type Mem = { lists: Map<string, string[]>; kv: Map<string, string>; hashes: Map<string, Map<string, string>> };
const g = globalThis as unknown as { __hooknestMem?: Mem };
const mem: Mem = (g.__hooknestMem ??= { lists: new Map(), kv: new Map(), hashes: new Map() });
mem.hashes ??= new Map();

function ensureStorage() {
  if (!redis && process.env.NODE_ENV === "production") {
    throw new StorageNotConfiguredError();
  }
}

const listKey = (hookId: string) => `hook:${hookId}:requests`;
const configKey = (hookId: string) => `hook:${hookId}:config`;
const forwardsKey = (hookId: string) => `hook:${hookId}:forwards`;
const deliveriesKey = (hookId: string) => `hook:${hookId}:deliveries`;

export async function saveRequest(req: CapturedRequest): Promise<void> {
  ensureStorage();
  const key = listKey(req.hookId);
  const value = JSON.stringify(req);
  if (redis) {
    const p = redis.pipeline();
    p.lpush(key, value);
    p.ltrim(key, 0, MAX_REQUESTS - 1);
    p.expire(key, RETENTION_SECONDS);
    await p.exec();
    return;
  }
  const list = mem.lists.get(key) ?? [];
  list.unshift(value);
  mem.lists.set(key, list.slice(0, MAX_REQUESTS));
}

async function rawList(hookId: string, count: number): Promise<string[]> {
  ensureStorage();
  const key = listKey(hookId);
  if (redis) return (await redis.lrange<string>(key, 0, count - 1)) ?? [];
  return (mem.lists.get(key) ?? []).slice(0, count);
}

function parse(raw: string[]): CapturedRequest[] {
  const out: CapturedRequest[] = [];
  for (const r of raw) {
    try {
      out.push(typeof r === "string" ? JSON.parse(r) : (r as CapturedRequest));
    } catch {
      /* skip corrupt entry */
    }
  }
  return out;
}

const cutoff = () => Date.now() - RETENTION_SECONDS * 1000;

/** All stored requests, newest first. */
export async function listRequests(hookId: string): Promise<CapturedRequest[]> {
  return parse(await rawList(hookId, MAX_REQUESTS)).filter((r) => r.receivedAt >= cutoff());
}

/** Requests newer than `since` (ms). Only scans the most recent 50 to keep polling cheap. */
export async function listRequestsSince(hookId: string, since: number): Promise<CapturedRequest[]> {
  return parse(await rawList(hookId, 50)).filter((r) => r.receivedAt > since);
}

export async function deleteRequest(hookId: string, reqId: string): Promise<boolean> {
  const key = listKey(hookId);
  const raw = await rawList(hookId, MAX_REQUESTS);
  const match = raw.find((r) => {
    try {
      return JSON.parse(r).id === reqId;
    } catch {
      return false;
    }
  });
  if (!match) return false;
  if (redis) {
    await redis.lrem(key, 1, match);
  } else {
    mem.lists.set(key, (mem.lists.get(key) ?? []).filter((r) => r !== match));
  }
  await deleteDeliveries(hookId, reqId);
  return true;
}

export async function getRequest(hookId: string, reqId: string): Promise<CapturedRequest | null> {
  return (await listRequests(hookId)).find((r) => r.id === reqId) ?? null;
}

export async function clearRequests(hookId: string): Promise<void> {
  ensureStorage();
  const key = listKey(hookId);
  if (redis) await redis.del(key, deliveriesKey(hookId));
  else {
    mem.lists.delete(key);
    mem.hashes.delete(deliveriesKey(hookId));
  }
}

// ---- forwarding ----

export async function getForwards(hookId: string): Promise<ForwardConfig> {
  ensureStorage();
  const key = forwardsKey(hookId);
  let raw: string | null;
  if (redis) {
    raw = await redis.get<string>(key);
    if (raw) await redis.expire(key, CONFIG_TTL);
  } else {
    raw = mem.kv.get(key) ?? null;
  }
  if (!raw) return { destinations: [] };
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return { destinations: Array.isArray(parsed?.destinations) ? parsed.destinations : [] };
  } catch {
    return { destinations: [] };
  }
}

export async function setForwards(hookId: string, config: ForwardConfig): Promise<void> {
  ensureStorage();
  const key = forwardsKey(hookId);
  const value = JSON.stringify(config);
  if (redis) await redis.set(key, value, { ex: CONFIG_TTL });
  else mem.kv.set(key, value);
}

/** Appends delivery attempts to a request's log (newest last). */
export async function addDeliveries(hookId: string, reqId: string, deliveries: Delivery[]): Promise<Delivery[]> {
  ensureStorage();
  if (deliveries.length === 0) return (await getDeliveries(hookId, [reqId]))[reqId] ?? [];
  const key = deliveriesKey(hookId);
  const existing = (await getDeliveries(hookId, [reqId]))[reqId] ?? [];
  const next = [...existing, ...deliveries].slice(-MAX_DELIVERIES_PER_REQUEST);
  const value = JSON.stringify(next);
  if (redis) {
    const p = redis.pipeline();
    p.hset(key, { [reqId]: value });
    p.expire(key, RETENTION_SECONDS);
    await p.exec();
  } else {
    const h = mem.hashes.get(key) ?? new Map<string, string>();
    h.set(reqId, value);
    mem.hashes.set(key, h);
  }
  return next;
}

export async function getDeliveries(hookId: string, reqIds: string[]): Promise<Record<string, Delivery[]>> {
  ensureStorage();
  const out: Record<string, Delivery[]> = {};
  if (reqIds.length === 0) return out;
  const key = deliveriesKey(hookId);
  let values: (string | null)[];
  if (redis) {
    // With automaticDeserialization off, Upstash returns hmget as a raw array in
    // field order; with it on, as an object keyed by field. Handle both.
    const res = (await redis.hmget(key, ...reqIds)) as unknown;
    values = reqIds.map((id, i) => {
      if (Array.isArray(res)) return (res[i] as string | null) ?? null;
      if (res && typeof res === "object") return ((res as Record<string, string | null>)[id] as string | null) ?? null;
      return null;
    });
  } else {
    const h = mem.hashes.get(key);
    values = reqIds.map((id) => h?.get(id) ?? null);
  }
  reqIds.forEach((id, i) => {
    const v = values[i];
    if (!v) return;
    try {
      out[id] = typeof v === "string" ? JSON.parse(v) : (v as Delivery[]);
    } catch {
      /* skip corrupt entry */
    }
  });
  return out;
}

export async function deleteDeliveries(hookId: string, reqId: string): Promise<void> {
  const key = deliveriesKey(hookId);
  if (redis) await redis.hdel(key, reqId);
  else mem.hashes.get(key)?.delete(reqId);
}

// Response config lives 30 days and is refreshed whenever it is read or saved.
const CONFIG_TTL = 30 * 24 * 60 * 60;

export async function getConfig(hookId: string): Promise<ResponseConfig> {
  ensureStorage();
  const key = configKey(hookId);
  let raw: string | null;
  if (redis) {
    raw = await redis.get<string>(key);
    if (raw) await redis.expire(key, CONFIG_TTL);
  } else {
    raw = mem.kv.get(key) ?? null;
  }
  if (!raw) return DEFAULT_RESPONSE;
  try {
    return { ...DEFAULT_RESPONSE, ...(typeof raw === "string" ? JSON.parse(raw) : raw) };
  } catch {
    return DEFAULT_RESPONSE;
  }
}

export async function setConfig(hookId: string, config: ResponseConfig): Promise<void> {
  ensureStorage();
  const key = configKey(hookId);
  const value = JSON.stringify(config);
  if (redis) await redis.set(key, value, { ex: CONFIG_TTL });
  else mem.kv.set(key, value);
}
