export interface CapturedRequest {
  id: string;
  hookId: string;
  method: string;
  path: string;
  url: string;
  query: Record<string, string | string[]>;
  headers: Record<string, string>;
  body: string;
  bodyEncoding: "text" | "base64";
  bodyTruncated: boolean;
  size: number;
  contentType: string;
  ip: string;
  userAgent: string;
  receivedAt: number;
  /** What the webhook sent back (after template placeholders were filled in). */
  response?: SentResponse;
}

export interface SentResponse {
  status: number;
  contentType: string;
  body: string;
  bodyTruncated?: boolean;
  headers: Record<string, string>;
}

export interface ResponseConfig {
  status: number;
  contentType: string;
  body: string;
  headers: { key: string; value: string }[];
}

export const DEFAULT_RESPONSE: ResponseConfig = {
  status: 200,
  contentType: "application/json",
  body: '{\n  "success": true,\n  "message": "Received by HookNest",\n  "requestId": "{{request.id}}"\n}',
  headers: [],
};

// ---------------- Forwarding ----------------

export type ConditionOp = "equals" | "not_equals" | "contains" | "not_contains" | "exists" | "not_exists" | "matches";

export interface ForwardCondition {
  /** A placeholder path, e.g. "method", "body.type", "headers.x-github-event". */
  field: string;
  op: ConditionOp;
  value: string;
}

export interface ForwardHeader {
  id: string;
  key: string;
  /** Accepts {{placeholders}}. For secret headers the API never returns the stored value. */
  value: string;
  secret: boolean;
  /** Set by the API on secret headers that have a stored value (value is then ""). */
  hasValue?: boolean;
}

export interface ForwardDestination {
  id: string;
  name: string;
  enabled: boolean;
  /** Accepts {{placeholders}}. */
  url: string;
  /** "original": replay the incoming request. "custom": build a new request from templates. */
  mode: "original" | "custom";
  /** Original mode: add the sub-path and query string after /h/<id> to the URL. */
  appendPath: boolean;
  /** Custom mode only. */
  method: string;
  contentType: string;
  body: string;
  headers: ForwardHeader[];
  /** All must match for the request to be forwarded. */
  conditions: ForwardCondition[];
  /** Preset this destination was created from, for display only. */
  preset?: string;
}

export interface ForwardConfig {
  destinations: ForwardDestination[];
}

export interface Delivery {
  id: string;
  destinationId: string;
  destinationName: string;
  method: string;
  url: string;
  at: number;
  durationMs: number;
  /** "skipped" = conditions didn't match or forwarding was blocked. */
  outcome: "success" | "failed" | "skipped";
  status?: number;
  error?: string;
  responseContentType?: string;
  responseBody?: string;
  responseTruncated?: boolean;
  /** True when sent from the dashboard's Resend button. */
  manual?: boolean;
}

export const MAX_DESTINATIONS = 10;
export const MAX_DELIVERIES_PER_REQUEST = 30;
export const FORWARD_TIMEOUT_MS = 10_000;
export const MAX_DELIVERY_RESPONSE_CHARS = 4_000;

export const MAX_REQUESTS = 500;
export const RETENTION_SECONDS = 7 * 24 * 60 * 60;
export const MAX_BODY_BYTES = 100 * 1024;
export const MAX_STORED_RESPONSE_CHARS = 20_000;

const HOOK_ID_RE = /^[a-zA-Z0-9-]{8,64}$/;
export function isValidHookId(id: string): boolean {
  return HOOK_ID_RE.test(id);
}
