"use client";

import { Braces, Eye, History, Loader2, Plus, Settings2, Wand2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_RESPONSE, type CapturedRequest, type ResponseConfig } from "@/lib/types";
import { PLACEHOLDER_HELP, hasPlaceholders, renderTemplate, type TemplateContext } from "@/lib/template";
import { tryParseJson } from "@/lib/client";

const STATUS_PRESETS = [200, 201, 202, 204, 400, 401, 403, 404, 500, 503];

const TEMPLATES: { name: string; contentType: string; body: string }[] = [
  {
    name: "Acknowledge",
    contentType: "application/json",
    body: '{\n  "success": true,\n  "requestId": "{{request.id}}",\n  "receivedAt": "{{timestamp.iso}}"\n}',
  },
  {
    name: "Echo fields",
    contentType: "application/json",
    body:
      '{\n  "event": "{{body.event | unknown}}",\n  "id": {{json body.id}},\n  "traceId": "{{headers.x-request-id}}",\n  "method": "{{method}}",\n  "path": "{{path}}"\n}',
  },
  {
    name: "Echo everything",
    contentType: "application/json",
    body: '{\n  "method": "{{method}}",\n  "path": "{{path}}",\n  "query": {{json query}},\n  "headers": {{json headers}},\n  "body": {{json body}}\n}',
  },
  {
    name: "Plain text",
    contentType: "text/plain",
    body: "OK {{method}} {{path}} ({{request.id}})",
  },
];

// Stand-in request for the preview when nothing has been captured yet.
const DEMO: TemplateContext = {
  id: "00000000-demo-4000-8000-000000000000",
  method: "POST",
  path: "/orders",
  url: "/h/demo/orders?page=2",
  ip: "203.0.113.7",
  contentType: "application/json",
  userAgent: "curl/8.6.0",
  size: 64,
  receivedAt: Date.now(),
  query: { page: "2" },
  headers: { "content-type": "application/json", "x-request-id": "req_8f3a2c" },
  body: '{"event":"order.created","id":1234,"order":{"id":1234,"total":49.9}}',
};

const toCtx = (r: CapturedRequest): TemplateContext => ({ ...r, body: r.bodyEncoding === "text" ? r.body : "" });

// ---- unsaved-draft storage (per webhook, in this browser) ----
const draftKey = (hookId: string) => `hooknest-response-draft-${hookId}`;

function sameConfig(a: ResponseConfig, b: ResponseConfig): boolean {
  return (
    a.status === b.status &&
    a.contentType === b.contentType &&
    a.body === b.body &&
    JSON.stringify(a.headers.map((h) => [h.key, h.value])) === JSON.stringify(b.headers.map((h) => [h.key, h.value]))
  );
}

function readDraft(hookId: string): ResponseConfig | null {
  try {
    const raw = localStorage.getItem(draftKey(hookId));
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (typeof d?.status !== "number" || typeof d?.body !== "string" || !Array.isArray(d?.headers)) return null;
    return { status: d.status, contentType: String(d.contentType ?? ""), body: d.body, headers: d.headers };
  } catch {
    return null;
  }
}

function writeDraft(hookId: string, cfg: ResponseConfig) {
  try {
    localStorage.setItem(draftKey(hookId), JSON.stringify(cfg));
  } catch {
    /* storage unavailable */
  }
}

function clearDraft(hookId: string) {
  try {
    localStorage.removeItem(draftKey(hookId));
  } catch {
    /* storage unavailable */
  }
}

/** True when this browser holds unsaved response edits for the webhook. */
export function hasResponseDraft(hookId: string): boolean {
  return readDraft(hookId) !== null;
}

export function ResponseSettings({
  hookId,
  sample,
  onClose,
}: {
  hookId: string;
  sample: CapturedRequest | null;
  onClose: () => void;
}) {
  const [cfg, setCfg] = useState<ResponseConfig | null>(null);
  const [saved, setSaved] = useState<ResponseConfig | null>(null);
  const [restored, setRestored] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch(`/api/hooks/${hookId}/config`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .catch(() => DEFAULT_RESPONSE)
      .then((server: ResponseConfig) => {
        setSaved(server);
        const draft = readDraft(hookId);
        if (draft && !sameConfig(draft, server)) {
          setCfg(draft);
          setRestored(true);
        } else {
          clearDraft(hookId);
          setCfg(server);
        }
      });
  }, [hookId]);

  const dirty = !!cfg && !!saved && !sameConfig(cfg, saved);

  // Keep unsaved edits as a draft in this browser, so closing the dialog
  // (or reloading the page) never loses them.
  useEffect(() => {
    if (!cfg || !saved) return;
    if (dirty) writeDraft(hookId, cfg);
    else clearDraft(hookId);
  }, [cfg, saved, dirty, hookId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const discard = () => {
    if (dirty && !confirm("Discard your unsaved response changes?")) return;
    clearDraft(hookId);
    onClose();
  };

  const ctx = useMemo(() => (sample ? toCtx(sample) : DEMO), [sample]);

  const preview = useMemo(() => {
    if (!cfg) return null;
    const body = renderTemplate(cfg.body, ctx, /json/i.test(cfg.contentType));
    const headers = cfg.headers.filter((h) => h.key.trim()).map((h) => ({ key: h.key.trim(), value: renderTemplate(h.value, ctx) }));
    const invalidJson = /json/i.test(cfg.contentType) && body.trim() !== "" && tryParseJson(body) === undefined;
    return { body, headers, invalidJson };
  }, [cfg, ctx]);

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/hooks/${hookId}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save");
      clearDraft(hookId);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const setHeader = (i: number, field: "key" | "value", v: string) =>
    cfg && setCfg({ ...cfg, headers: cfg.headers.map((h, j) => (j === i ? { ...h, [field]: v } : h)) });

  /** Inserts a placeholder at the cursor in the body editor. */
  const insert = (token: string) => {
    if (!cfg) return;
    const el = bodyRef.current;
    const start = el?.selectionStart ?? cfg.body.length;
    const end = el?.selectionEnd ?? cfg.body.length;
    const body = cfg.body.slice(0, start) + token + cfg.body.slice(end);
    setCfg({ ...cfg, body });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const noBody = cfg ? [204, 304].includes(cfg.status) : false;

  return (
    // Clicking the backdrop deliberately does nothing, so a stray click can't close the editor.
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm dark:bg-black/60">
      <div
        className="glass glow-border scrollbar-thin max-h-[92vh] w-full max-w-5xl animate-fade-in overflow-y-auto rounded-2xl bg-white/95! shadow-2xl dark:bg-ink-900/95!"
        role="dialog"
        aria-modal="true"
        aria-labelledby="resp-title"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/80 bg-white/90 px-5 py-4 backdrop-blur dark:border-white/[0.06] dark:bg-ink-900/90">
          <div>
            <h2 id="resp-title" className="flex items-center gap-2 font-display font-semibold text-slate-900 dark:text-white">
              <Settings2 className="h-5 w-5 text-brand-600 dark:text-brand-400" /> Response
              {dirty && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 font-sans text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Unsaved changes
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              What your webhook URL sends back. Use <code className="font-mono text-brand-700 dark:text-brand-300">{"{{placeholders}}"}</code> to
              return values from each incoming request.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost px-2!"
            aria-label="Close"
            title={dirty ? "Close (your unsaved changes are kept as a draft)" : "Close"}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {restored && dirty && (
          <div className="mx-5 mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            <History className="h-4 w-4 shrink-0" />
            Restored your unsaved changes from last time. Save them to make them live, or discard them to go back to the saved
            response.
          </div>
        )}

        {!cfg || !preview ? (
          <div className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-brand-500" />
          </div>
        ) : (
          <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
            {/* Editor */}
            <div className="space-y-4">
              <div>
                <label className="label-xs mb-1.5 block">Status code</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="number"
                    min={200}
                    max={599}
                    value={cfg.status}
                    onChange={(e) => setCfg({ ...cfg, status: Number(e.target.value) })}
                    className="field w-24 font-mono"
                  />
                  {STATUS_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setCfg({ ...cfg, status: s })}
                      className={`rounded-md border px-2 py-1 font-mono text-xs transition ${
                        cfg.status === s
                          ? "border-brand-400/50 bg-brand-400/15 text-brand-700 dark:text-brand-200"
                          : "border-slate-200 text-slate-600 hover:border-brand-400/40 dark:border-white/[0.08] dark:text-slate-400"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label-xs mb-1.5 block">Content-Type</label>
                <input value={cfg.contentType} onChange={(e) => setCfg({ ...cfg, contentType: e.target.value })} className="field font-mono" />
              </div>
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="label-xs">Body template</label>
                  <div className="flex flex-wrap items-center gap-1">
                    <Wand2 className="h-3.5 w-3.5 text-accent-500" />
                    {TEMPLATES.map((t) => (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() => setCfg({ ...cfg, body: t.body, contentType: t.contentType })}
                        className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent-600 hover:bg-accent-500/10 dark:text-accent-300"
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={bodyRef}
                  rows={10}
                  spellCheck={false}
                  value={cfg.body}
                  onChange={(e) => setCfg({ ...cfg, body: e.target.value })}
                  className="field scrollbar-thin font-mono text-xs leading-relaxed"
                />
                {noBody && <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">Status {cfg.status} is sent without a body.</p>}
              </div>
              <div>
                <label className="label-xs mb-1.5 block">Extra headers (values accept placeholders)</label>
                <div className="space-y-2">
                  {cfg.headers.map((h, i) => (
                    <div key={i} className="flex gap-2">
                      <input
                        placeholder="Header name"
                        value={h.key}
                        onChange={(e) => setHeader(i, "key", e.target.value)}
                        className="field font-mono text-xs"
                      />
                      <input
                        placeholder="Value, e.g. {{headers.x-request-id}}"
                        value={h.value}
                        onChange={(e) => setHeader(i, "value", e.target.value)}
                        className="field font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setCfg({ ...cfg, headers: cfg.headers.filter((_, j) => j !== i) })}
                        className="rounded-lg px-2 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500"
                        aria-label="Remove header"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCfg({ ...cfg, headers: [...cfg.headers, { key: "", value: "" }] })}
                    className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200"
                  >
                    <Plus className="h-4 w-4" /> Add header
                  </button>
                </div>
              </div>
            </div>

            {/* Reference + preview */}
            <div className="space-y-4">
              <div>
                <div className="label-xs mb-1.5 flex items-center gap-1.5">
                  <Braces className="h-3.5 w-3.5 text-brand-500" /> Placeholders: click to insert
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PLACEHOLDER_HELP.map((p) => (
                    <button
                      key={p.token}
                      type="button"
                      onClick={() => insert(p.token)}
                      title={p.desc}
                      className="rounded-md border border-brand-400/25 bg-brand-400/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-brand-700 transition hover:border-brand-400/60 hover:bg-brand-400/15 dark:text-brand-200"
                    >
                      {p.token}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  Tip: in a request&apos;s detail view, click any body key, query name or header name to copy its placeholder. With a JSON
                  content type, string values are escaped for you. <code className="font-mono">{"{{json …}}"}</code> inserts objects, numbers
                  or quoted strings as-is, with or without quotes around it.
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.08]">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]">
                  <span className="label-xs flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-accent-500" /> Live preview
                  </span>
                  <span className="truncate font-mono text-[10px] text-slate-400">
                    {sample ? `using ${sample.method} ${sample.path}` : "using a sample request"}
                  </span>
                </div>
                <div className="bg-white p-3 dark:bg-ink-950/80">
                  <div className="mb-2 font-mono text-xs">
                    <span className="text-slate-400">HTTP/1.1 </span>
                    <span className="font-bold text-brand-700 dark:text-brand-300">{cfg.status}</span>
                    {cfg.contentType && <div className="text-slate-500">content-type: {cfg.contentType}</div>}
                    {preview.headers.map((h, i) => (
                      <div key={i} className="break-all text-slate-500">
                        {h.key.toLowerCase()}: {h.value}
                      </div>
                    ))}
                  </div>
                  <pre className="scrollbar-thin max-h-64 overflow-auto font-mono text-xs break-all whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                    {noBody ? <span className="text-slate-400">(no body)</span> : preview.body || <span className="text-slate-400">(empty)</span>}
                  </pre>
                  {preview.invalidJson && !noBody && (
                    <p className="mt-2 rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
                      The rendered body isn&apos;t valid JSON for this request. Check quotes around placeholders, or use {"{{json …}}"}.
                    </p>
                  )}
                  {!hasPlaceholders(cfg.body) && (
                    <p className="mt-2 text-[11px] text-slate-500">No placeholders yet, so every caller gets this exact body.</p>
                  )}
                </div>
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 lg:col-span-2 dark:text-rose-300">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-4 lg:col-span-2 dark:border-white/[0.06]">
              <button type="button" onClick={() => setCfg(DEFAULT_RESPONSE)} className="btn-ghost">
                Reset to default
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {dirty && (
                  <span className="hidden text-[11px] text-slate-500 sm:inline">Changes are kept as a draft until you save or discard.</span>
                )}
                <button
                  type="button"
                  onClick={dirty ? discard : onClose}
                  className={`btn-ghost ${dirty ? "hover:bg-rose-500/10! hover:text-rose-600! dark:hover:text-rose-300!" : ""}`}
                >
                  {dirty ? "Discard changes" : "Close"}
                </button>
                <button type="button" onClick={save} disabled={saving || !dirty} className="btn-primary px-5">
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save response
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
