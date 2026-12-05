import type { CapturedRequest } from "./types";

export const HOOK_STORAGE_KEY = "hooknest-hook-id";

export function newHookId(): string {
  return crypto.randomUUID();
}

export function getSavedHookId(): string | null {
  try {
    return localStorage.getItem(HOOK_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveHookId(id: string) {
  try {
    localStorage.setItem(HOOK_STORAGE_KEY, id);
  } catch {
    /* storage unavailable */
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export const METHOD_STYLES: Record<string, string> = {
  GET: "bg-sky-50 text-sky-700 ring-sky-500/30 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/30",
  POST: "bg-emerald-50 text-emerald-700 ring-emerald-500/30 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/30",
  PUT: "bg-amber-50 text-amber-700 ring-amber-500/30 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/30",
  PATCH: "bg-violet-50 text-violet-700 ring-violet-500/30 dark:bg-violet-400/10 dark:text-violet-300 dark:ring-violet-400/30",
  DELETE: "bg-rose-50 text-rose-700 ring-rose-500/30 dark:bg-rose-400/10 dark:text-rose-300 dark:ring-rose-400/30",
};
export const methodStyle = (m: string) =>
  `ring-1 ring-inset ${METHOD_STYLES[m] ?? "bg-slate-100 text-slate-700 ring-slate-400/30 dark:bg-slate-400/10 dark:text-slate-300 dark:ring-slate-400/30"}`;

export function statusStyle(status: number): string {
  if (status < 300) return "text-emerald-600 dark:text-emerald-300";
  if (status < 400) return "text-sky-600 dark:text-sky-300";
  if (status < 500) return "text-amber-600 dark:text-amber-300";
  return "text-rose-600 dark:text-rose-300";
}

/** Try to parse a request body as JSON; returns undefined if it isn't JSON. */
export function tryParseJson(body: string): unknown {
  const t = body.trim();
  if (!t || (t[0] !== "{" && t[0] !== "[")) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

const SKIP_CURL_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "accept-encoding",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-real-ip",
]);

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function toCurl(req: CapturedRequest, origin: string): string {
  const parts = [`curl -X ${req.method} ${shq(origin + req.url)}`];
  for (const [k, v] of Object.entries(req.headers)) {
    if (!SKIP_CURL_HEADERS.has(k.toLowerCase())) parts.push(`-H ${shq(`${k}: ${v}`)}`);
  }
  if (req.body && req.bodyEncoding === "text") parts.push(`--data-raw ${shq(req.body)}`);
  return parts.join(" \\\n  ");
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
