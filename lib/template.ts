/**
 * Response templating. Placeholders like {{body.order.id}} are replaced with
 * values taken from the incoming request. Pure TypeScript with no Node APIs,
 * so the dashboard can use it for a live preview too.
 *
 * Syntax:
 *   {{path}}                 value at path ("" if missing)
 *   {{path | fallback}}      fallback text when the value is missing
 *   {{json path}}            value encoded as JSON (strings get quotes;
 *                            "{{json path}}" in quotes is not double-quoted)
 *
 * Paths:
 *   body / body.a.b / body.items[0].id   parsed JSON or form body (body alone = raw text)
 *   query.name                           query string parameter
 *   headers.name                         request header (case-insensitive)
 *   method, path, url, ip, contentType, userAgent, size
 *   request.id, timestamp (ms), timestamp.iso, timestamp.unix, uuid
 */

export interface TemplateContext {
  id: string;
  method: string;
  path: string;
  url: string;
  ip: string;
  contentType: string;
  userAgent: string;
  size: number;
  receivedAt: number;
  query: Record<string, string | string[]>;
  headers: Record<string, string>;
  /** Raw body text ("" for binary bodies). */
  body: string;
}

const PLACEHOLDER = /\{\{\s*(json\s+)?([^{}|]+?)\s*(?:\|\s*([^{}]*?)\s*)?\}\}/g;
const QUOTED_JSON = /"\{\{\s*json\s+([^{}|]+?)\s*(?:\|\s*([^{}]*?)\s*)?\}\}"/g;

export function hasPlaceholders(text: string): boolean {
  PLACEHOLDER.lastIndex = 0;
  return PLACEHOLDER.test(text);
}

/** Parses the body as JSON, or as form fields; undefined when it is neither. */
export function parseBody(body: string, contentType: string): unknown {
  const t = body.trim();
  if (!t) return undefined;
  if (t[0] === "{" || t[0] === "[") {
    try {
      return JSON.parse(t);
    } catch {
      /* not JSON */
    }
  }
  if (/x-www-form-urlencoded/i.test(contentType)) {
    const out: Record<string, string | string[]> = {};
    new URLSearchParams(t).forEach((v, k) => {
      const prev = out[k];
      out[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v];
    });
    return out;
  }
  return undefined;
}

/** Splits "a.b[0].c" or "a.b.0.c" into ["a","b","0","c"]. */
function splitPath(path: string): string[] {
  return path
    .replace(/\[(\d+|"[^"]*"|'[^']*')\]/g, (_, k: string) => "." + k.replace(/^["']|["']$/g, ""))
    .split(".")
    .filter(Boolean);
}

function dig(value: unknown, keys: string[]): unknown {
  let cur = value;
  for (const k of keys) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      cur = /^-?\d+$/.test(k) ? cur.at(Number(k)) : k === "length" ? cur.length : undefined;
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[k];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function resolvePath(ctx: TemplateContext, path: string, parsedBody?: unknown): unknown {
  const [root, ...rest] = splitPath(path.trim());
  switch (root) {
    case "body": {
      if (rest.length === 0) return ctx.body;
      const parsed = parsedBody !== undefined ? parsedBody : parseBody(ctx.body, ctx.contentType);
      return dig(parsed, rest);
    }
    case "query":
      return rest.length ? dig(ctx.query, rest) : ctx.query;
    case "headers":
    case "header": {
      if (!rest.length) return ctx.headers;
      const name = rest.join(".").toLowerCase();
      const hit = Object.entries(ctx.headers).find(([k]) => k.toLowerCase() === name);
      return hit?.[1];
    }
    case "request":
      return rest[0] === "id" ? ctx.id : undefined;
    case "id":
      return ctx.id;
    case "method":
      return ctx.method;
    case "path":
      return ctx.path;
    case "url":
      return ctx.url;
    case "ip":
      return ctx.ip;
    case "contentType":
      return ctx.contentType;
    case "userAgent":
      return ctx.userAgent;
    case "size":
      return ctx.size;
    case "timestamp":
    case "now":
      if (rest[0] === "iso") return new Date(ctx.receivedAt).toISOString();
      if (rest[0] === "unix") return Math.floor(ctx.receivedAt / 1000);
      return ctx.receivedAt;
    case "uuid":
      return crypto.randomUUID();
    default:
      return undefined;
  }
}

export function toText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/**
 * Renders a template. When `jsonMode` is true (JSON content type), plain
 * string values are escaped so `"{{body.note}}"` stays valid JSON even if
 * the note contains quotes or newlines. With "url", values are URL-encoded
 * (for placeholders inside a destination URL).
 */
export function renderTemplate(template: string, ctx: TemplateContext, mode: boolean | "url" = false): string {
  if (!template.includes("{{")) return template;
  if (mode === "url") {
    return template.replace(PLACEHOLDER, (_m, _json: string | undefined, path: string, fallback: string | undefined) => {
      const value = resolvePath(ctx, path, parseBody(ctx.body, ctx.contentType));
      const text = value === undefined || value === null || value === "" ? (fallback ?? "") : toText(value);
      return encodeURIComponent(text);
    });
  }
  const jsonMode = mode === true;
  const parsed = parseBody(ctx.body, ctx.contentType);
  const isMissing = (v: unknown) => v === undefined || v === null || v === "";

  // "{{json path}}" wrapped in quotes: {{json}} already adds quotes where needed,
  // so drop the surrounding ones instead of producing ""value"".
  const unquoted = template.replace(QUOTED_JSON, (_m, path: string, fallback: string | undefined) => {
    const value = resolvePath(ctx, path, parsed);
    if (isMissing(value) && fallback !== undefined) return JSON.stringify(fallback);
    return value === undefined ? "null" : JSON.stringify(value);
  });

  return unquoted.replace(PLACEHOLDER, (_m, json: string | undefined, path: string, fallback: string | undefined) => {
    const value = resolvePath(ctx, path, parsed);
    const missing = isMissing(value);
    if (json) {
      if (missing && fallback !== undefined) return fallback;
      return value === undefined ? "null" : JSON.stringify(value);
    }
    if (missing) return fallback ?? "";
    const text = toText(value);
    return jsonMode && typeof value === "string" ? JSON.stringify(text).slice(1, -1) : text;
  });
}

/** Placeholder reference shown in the dashboard. */
export const PLACEHOLDER_HELP: { token: string; desc: string }[] = [
  { token: "{{body.event}}", desc: "Field from a JSON or form body" },
  { token: "{{body.items[0].id}}", desc: "Array element" },
  { token: "{{json body.order}}", desc: "Value as JSON (objects, quoted strings)" },
  { token: "{{query.page}}", desc: "Query string parameter" },
  { token: "{{headers.x-request-id}}", desc: "Request header" },
  { token: "{{method}}", desc: "HTTP method" },
  { token: "{{path}}", desc: "Sub-path after /h/<id>" },
  { token: "{{ip}}", desc: "Caller IP address" },
  { token: "{{request.id}}", desc: "HookNest request ID" },
  { token: "{{timestamp.iso}}", desc: "Received time (ISO 8601)" },
  { token: "{{uuid}}", desc: "Random UUID" },
  { token: "{{body.status | pending}}", desc: "Fallback when missing" },
];
