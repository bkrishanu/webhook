/**
 * Forwarding logic shared by the server and the dashboard: conditions,
 * presets and config validation. No Node-only APIs here.
 */
import type { ConditionOp, ForwardCondition, ForwardConfig, ForwardDestination, ForwardHeader } from "./types";
import { MAX_DESTINATIONS } from "./types";
import { parseBody, resolvePath, toText, type TemplateContext } from "./template";

export const CONDITION_OPS: { op: ConditionOp; label: string; needsValue: boolean }[] = [
  { op: "equals", label: "equals", needsValue: true },
  { op: "not_equals", label: "does not equal", needsValue: true },
  { op: "contains", label: "contains", needsValue: true },
  { op: "not_contains", label: "does not contain", needsValue: true },
  { op: "exists", label: "exists", needsValue: false },
  { op: "not_exists", label: "does not exist", needsValue: false },
  { op: "matches", label: "matches regex", needsValue: true },
];

export const FORWARD_METHODS = ["POST", "PUT", "PATCH", "GET", "DELETE"];

/** Strips {{ }} so users may type either "body.type" or "{{body.type}}". */
const cleanField = (f: string) => f.trim().replace(/^\{\{\s*|\s*\}\}$/g, "");

export function conditionMatches(c: ForwardCondition, ctx: TemplateContext, parsedBody?: unknown): boolean {
  const value = resolvePath(ctx, cleanField(c.field), parsedBody);
  const present = value !== undefined && value !== null && value !== "";
  const text = present ? toText(value) : "";
  const expected = c.value ?? "";
  switch (c.op) {
    case "exists":
      return present;
    case "not_exists":
      return !present;
    case "equals":
      return text === expected;
    case "not_equals":
      return text !== expected;
    case "contains":
      return text.toLowerCase().includes(expected.toLowerCase());
    case "not_contains":
      return !text.toLowerCase().includes(expected.toLowerCase());
    case "matches":
      try {
        return expected.length <= 200 && new RegExp(expected).test(text);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

/** Returns null when every condition matches, otherwise a description of the first that failed. */
export function firstFailedCondition(conditions: ForwardCondition[], ctx: TemplateContext): string | null {
  const parsed = parseBody(ctx.body, ctx.contentType);
  for (const c of conditions) {
    if (!c.field.trim()) continue;
    if (!conditionMatches(c, ctx, parsed)) {
      const op = CONDITION_OPS.find((o) => o.op === c.op);
      return `${cleanField(c.field)} ${op?.label ?? c.op}${op?.needsValue ? ` "${c.value}"` : ""}`;
    }
  }
  return null;
}

export const newId = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 12);

const header = (key: string, value: string, secret = false): ForwardHeader => ({ id: newId(), key, value, secret });

// ---------------- Presets ----------------

export interface Preset {
  id: string;
  name: string;
  description: string;
  /** Shown under the URL field to explain where to get it. */
  help: string;
  build: () => Partial<ForwardDestination>;
}

const json = (o: unknown) => JSON.stringify(o, null, 2);

export const PRESETS: Preset[] = [
  {
    id: "webhook",
    name: "Any webhook URL",
    description: "Replay the request unchanged to another endpoint",
    help: "Paste the URL of the app or service that should receive a copy of every request.",
    build: () => ({ mode: "original", url: "https://" }),
  },
  {
    id: "zapier",
    name: "Zapier / Make / n8n",
    description: "Hand off to an automation platform (also the way to reach Instagram)",
    help:
      "Zapier: create a Zap with the “Webhooks by Zapier → Catch Hook” trigger and paste its URL. Make: use a “Custom webhook” module. " +
      "From there you can post to Instagram, Google Sheets, email and thousands of other apps.",
    build: () => ({ mode: "original", url: "https://hooks.zapier.com/hooks/catch/…" }),
  },
  {
    id: "slack",
    name: "Slack",
    description: "Post a message to a Slack channel",
    help: "In Slack, create an app with Incoming Webhooks enabled and paste the https://hooks.slack.com/services/… URL.",
    build: () => ({
      mode: "custom",
      method: "POST",
      url: "https://hooks.slack.com/services/…",
      contentType: "application/json",
      body: json({ text: "*{{method}} {{path}}* received by HookNest\n```{{body}}```" }),
    }),
  },
  {
    id: "discord",
    name: "Discord",
    description: "Post a message to a Discord channel",
    help: "In Discord: Channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.",
    build: () => ({
      mode: "custom",
      method: "POST",
      url: "https://discord.com/api/webhooks/…",
      contentType: "application/json",
      body: json({ content: "**{{method}} {{path}}** received by HookNest\n```json\n{{body}}\n```" }),
    }),
  },
  {
    id: "teams",
    name: "Microsoft Teams",
    description: "Post a card to a Teams channel via a Workflows webhook",
    help: "In Teams: channel ⋯ → Workflows → “Post to a channel when a webhook request is received”, then paste the URL it gives you.",
    build: () => ({
      mode: "custom",
      method: "POST",
      url: "https://",
      contentType: "application/json",
      body: json({
        type: "message",
        attachments: [
          {
            contentType: "application/vnd.microsoft.card.adaptive",
            content: {
              type: "AdaptiveCard",
              $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
              version: "1.4",
              body: [
                { type: "TextBlock", text: "{{method}} {{path}}", weight: "Bolder", size: "Medium" },
                { type: "TextBlock", text: "{{body}}", wrap: true, fontType: "Monospace" },
              ],
            },
          },
        ],
      }),
    }),
  },
  {
    id: "facebook",
    name: "Facebook Page post",
    description: "Publish a post on a Facebook Page (Graph API)",
    help:
      "Replace YOUR_PAGE_ID and add a Page access token with pages_manage_posts permission (from a Meta developer app) as the secret " +
      "Authorization header. Map the message from your payload, e.g. {{body.message}}.",
    build: () => ({
      mode: "custom",
      method: "POST",
      url: "https://graph.facebook.com/YOUR_PAGE_ID/feed",
      contentType: "application/json",
      body: json({ message: "{{body.message}}" }),
      headers: [header("Authorization", "", true)],
    }),
  },
  {
    id: "pinterest",
    name: "Pinterest pin",
    description: "Create a pin on a board (Pinterest API v5)",
    help:
      "Replace YOUR_BOARD_ID and put an access token with pins:write and boards:read scopes in the secret Authorization header. " +
      "The payload needs an image URL, e.g. {{body.image_url}}.",
    build: () => ({
      mode: "custom",
      method: "POST",
      url: "https://api.pinterest.com/v5/pins",
      contentType: "application/json",
      body: json({
        board_id: "YOUR_BOARD_ID",
        title: "{{body.title}}",
        description: "{{body.description}}",
        link: "{{body.link}}",
        media_source: { source_type: "image_url", url: "{{body.image_url}}" },
      }),
      headers: [header("Authorization", "", true)],
    }),
  },
  {
    id: "custom",
    name: "Custom API request",
    description: "Build any request with {{placeholders}}",
    help: "Any HTTPS API. Put tokens in a secret header so they are never shown again after saving.",
    build: () => ({ mode: "custom", method: "POST", url: "https://", contentType: "application/json", body: "{{json body}}" }),
  },
];

export function newDestination(presetId = "webhook"): ForwardDestination {
  const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0];
  return {
    id: newId(),
    name: p.name,
    enabled: true,
    url: "",
    mode: "original",
    appendPath: false,
    method: "POST",
    contentType: "application/json",
    body: "",
    headers: [],
    conditions: [],
    preset: p.id,
    ...p.build(),
  };
}

// ---------------- Validation (server-side on save) ----------------

const OPS = new Set(CONDITION_OPS.map((o) => o.op));
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);

/**
 * Cleans a config sent by the browser. Secret headers sent with an empty
 * value keep the value already stored for the same destination and header id.
 */
export function sanitizeForwardConfig(input: unknown, stored: ForwardConfig): { config?: ForwardConfig; error?: string } {
  const list = (input as ForwardConfig)?.destinations;
  if (!Array.isArray(list)) return { error: "destinations must be a list" };
  if (list.length > MAX_DESTINATIONS) return { error: `At most ${MAX_DESTINATIONS} destinations` };

  const destinations: ForwardDestination[] = [];
  for (const raw of list) {
    const d = raw as Partial<ForwardDestination>;
    const id = str(d.id, 40) || newId();
    const url = str(d.url, 2000).trim();
    const name = str(d.name, 80).trim() || "Destination";
    if (d.enabled !== false && !/^https?:\/\/[^\s/]+/i.test(url.replace(/\{\{[^}]*\}\}/g, "x"))) {
      return { error: `“${name}”: enter a full http:// or https:// URL` };
    }
    const prev = stored.destinations.find((x) => x.id === id);
    const headers: ForwardHeader[] = (Array.isArray(d.headers) ? d.headers : []).slice(0, 20).flatMap((h) => {
      const key = str(h?.key, 200).trim();
      if (!key) return [];
      const hid = str(h?.id, 40) || newId();
      const secret = !!h?.secret;
      let value = str(h?.value, 4000);
      if (secret && value === "") {
        const old = prev?.headers.find((x) => x.id === hid && x.secret);
        value = old?.value ?? "";
      }
      return [{ id: hid, key, value, secret }];
    });
    const conditions: ForwardCondition[] = (Array.isArray(d.conditions) ? d.conditions : []).slice(0, 10).flatMap((c) => {
      const field = str(c?.field, 200).trim();
      if (!field || !OPS.has(c?.op as ConditionOp)) return [];
      return [{ field, op: c.op as ConditionOp, value: str(c?.value, 500) }];
    });
    const method = str(d.method, 10).toUpperCase();
    destinations.push({
      id,
      name,
      enabled: d.enabled !== false,
      url,
      mode: d.mode === "custom" ? "custom" : "original",
      appendPath: !!d.appendPath,
      method: FORWARD_METHODS.includes(method) ? method : "POST",
      contentType: str(d.contentType, 200),
      body: str(d.body, 20_000),
      headers,
      conditions,
      preset: d.preset ? str(d.preset, 40) : undefined,
    });
  }
  return { config: { destinations } };
}

/** Hides secret header values before a config is sent to the browser. */
export function redactForwardConfig(config: ForwardConfig): ForwardConfig {
  return {
    destinations: config.destinations.map((d) => ({
      ...d,
      headers: d.headers.map((h) => (h.secret ? { ...h, value: "", hasValue: h.value !== "" } : h)),
    })),
  };
}
