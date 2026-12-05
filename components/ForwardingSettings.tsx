"use client";

import {
  CircleCheck,
  CircleMinus,
  CircleX,
  Code2,
  Filter,
  FlaskConical,
  Forward,
  Loader2,
  Lock,
  LockOpen,
  MessageCircle,
  MessageSquare,
  Pin,
  Plus,
  Share2,
  Trash2,
  Users,
  Webhook,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { CapturedRequest, Delivery, ForwardCondition, ForwardConfig, ForwardDestination, ForwardHeader } from "@/lib/types";
import { MAX_DESTINATIONS } from "@/lib/types";
import { CONDITION_OPS, FORWARD_METHODS, PRESETS, firstFailedCondition, newDestination, newId } from "@/lib/forward-shared";
import { renderTemplate, type TemplateContext } from "@/lib/template";
import { statusStyle, tryParseJson } from "@/lib/client";

export const PRESET_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  webhook: Webhook,
  zapier: Workflow,
  slack: MessageSquare,
  discord: MessageCircle,
  teams: Users,
  facebook: Share2,
  pinterest: Pin,
  custom: Code2,
};

const host = (url: string) => {
  try {
    return new URL(url.replace(/\{\{[^}]*\}\}/g, "x")).host;
  } catch {
    return url || "No URL yet";
  }
};

const toCtx = (r: CapturedRequest): TemplateContext => ({ ...r, body: r.bodyEncoding === "text" ? r.body : "" });

/** Comparable form of a config (ignores the API-only hasValue flag). */
const snapshot = (c: ForwardConfig) =>
  JSON.stringify(c.destinations.map((d) => ({ ...d, headers: d.headers.map(({ hasValue: _h, ...h }) => h) })));

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition ${
        on ? "border-brand-400/60 bg-brand-500/80 shadow-[0_0_12px_-2px_rgb(34_211_238/0.7)]" : "border-slate-300 bg-slate-200 dark:border-white/10 dark:bg-white/[0.06]"
      }`}
    >
      <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

export function ForwardingSettings({
  hookId,
  sample,
  onClose,
  onSaved,
}: {
  hookId: string;
  sample: CapturedRequest | null;
  onClose: () => void;
  onSaved: (config: ForwardConfig) => void;
}) {
  const [cfg, setCfg] = useState<ForwardConfig | null>(null);
  const [saved, setSaved] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/hooks/${hookId}/forwards`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .catch(() => ({ destinations: [] }))
      .then((c: ForwardConfig) => {
        setCfg(c);
        setSaved(snapshot(c));
        setSelectedId(c.destinations[0]?.id ?? null);
        setPicking(c.destinations.length === 0);
      });
  }, [hookId]);

  const dirty = !!cfg && snapshot(cfg) !== saved;

  const requestClose = () => {
    if (dirty && !confirm("Discard your unsaved forwarding changes?")) return;
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && requestClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const selected = cfg?.destinations.find((d) => d.id === selectedId) ?? null;

  const update = (id: string, patch: Partial<ForwardDestination>) =>
    cfg && setCfg({ destinations: cfg.destinations.map((d) => (d.id === id ? { ...d, ...patch } : d)) });

  const add = (presetId: string) => {
    if (!cfg) return;
    const d = newDestination(presetId);
    setCfg({ destinations: [...cfg.destinations, d] });
    setSelectedId(d.id);
    setPicking(false);
  };

  const remove = (id: string) => {
    if (!cfg) return;
    const rest = cfg.destinations.filter((d) => d.id !== id);
    setCfg({ destinations: rest });
    setSelectedId(rest[0]?.id ?? null);
    if (rest.length === 0) setPicking(true);
  };

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/hooks/${hookId}/forwards`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save");
      setCfg(data);
      setSaved(snapshot(data));
      onSaved(data);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const activeCount = cfg?.destinations.filter((d) => d.enabled).length ?? 0;

  return (
    // The backdrop deliberately does not close the dialog.
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm dark:bg-black/60">
      <div
        className="glass glow-border flex max-h-[92vh] w-full max-w-6xl animate-fade-in flex-col overflow-hidden rounded-2xl bg-white/95! shadow-2xl dark:bg-ink-900/95!"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fwd-title"
      >
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-white/[0.06]">
          <div>
            <h2 id="fwd-title" className="flex items-center gap-2 font-display font-semibold text-slate-900 dark:text-white">
              <Forward className="h-5 w-5 text-accent-500 dark:text-accent-400" /> Forwarding
              {dirty && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 font-sans text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Unsaved changes
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Send a copy of every incoming request to other apps and webhooks. It runs right after the caller gets its response, so a slow
              destination never delays it.
            </p>
          </div>
          <button type="button" onClick={requestClose} className="btn-ghost px-2!" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        {!cfg ? (
          <div className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-brand-500" />
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 md:grid-cols-[17rem_minmax(0,1fr)]">
            {/* Destination list */}
            <div className="scrollbar-thin flex min-h-0 flex-col gap-1.5 overflow-y-auto border-b border-slate-200/80 p-3 md:border-r md:border-b-0 dark:border-white/[0.06]">
              <div className="label-xs flex items-center justify-between px-1 pb-1">
                <span>Destinations</span>
                <span>
                  {activeCount} on / {cfg.destinations.length}
                </span>
              </div>
              {cfg.destinations.map((d) => {
                const Icon = PRESET_ICONS[d.preset ?? ""] ?? Webhook;
                const active = d.id === selectedId && !picking;
                return (
                  <div
                    key={d.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(d.id);
                      setPicking(false);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && (setSelectedId(d.id), setPicking(false))}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 transition ${
                      active
                        ? "border-accent-400/40 bg-gradient-to-r from-accent-500/15 to-brand-400/5"
                        : "border-transparent hover:border-slate-200 hover:bg-white/70 dark:hover:border-white/[0.06] dark:hover:bg-white/[0.03]"
                    } ${d.enabled ? "" : "opacity-60"}`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-500/10 text-accent-600 dark:text-accent-300">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-100">{d.name}</span>
                      <span className="block truncate font-mono text-[10px] text-slate-500">
                        {host(d.url)}
                        {d.conditions.length > 0 && ` · ${d.conditions.length} rule${d.conditions.length > 1 ? "s" : ""}`}
                      </span>
                    </span>
                    <Toggle on={d.enabled} onChange={(v) => update(d.id, { enabled: v })} label={d.enabled ? "Turn off" : "Turn on"} />
                  </div>
                );
              })}
              {cfg.destinations.length < MAX_DESTINATIONS && (
                <button
                  type="button"
                  onClick={() => setPicking(true)}
                  className={`mt-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2.5 text-sm font-medium transition ${
                    picking
                      ? "border-brand-400/60 bg-brand-400/10 text-brand-700 dark:text-brand-200"
                      : "border-slate-300 text-slate-600 hover:border-brand-400/60 hover:text-brand-700 dark:border-white/10 dark:text-slate-300 dark:hover:text-brand-200"
                  }`}
                >
                  <Plus className="h-4 w-4" /> Add destination
                </button>
              )}
            </div>

            {/* Editor / preset picker */}
            <div className="scrollbar-thin min-h-0 overflow-y-auto p-5">
              {picking || !selected ? (
                <PresetPicker onPick={add} />
              ) : (
                <DestinationEditor
                  key={selected.id}
                  hookId={hookId}
                  dest={selected}
                  sample={sample}
                  onChange={(patch) => update(selected.id, patch)}
                  onDelete={() => remove(selected.id)}
                />
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 px-5 py-3 dark:border-white/[0.06]">
          <p className="text-[11px] text-slate-500">
            Secret headers are stored but never shown again after saving. Anyone with this webhook&apos;s ID can see everything else here.
          </p>
          <div className="flex items-center gap-2">
            {error && <span className="text-sm text-rose-600 dark:text-rose-300">{error}</span>}
            <button type="button" onClick={requestClose} className="btn-ghost">
              {dirty ? "Discard changes" : "Close"}
            </button>
            <button type="button" onClick={save} disabled={saving || !dirty} className="btn-primary px-5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save forwarding
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PresetPicker({ onPick }: { onPick: (presetId: string) => void }) {
  return (
    <div>
      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Where should requests go?</h3>
      <p className="mt-1 text-sm text-slate-500">Pick a starting point. Everything can be changed afterwards.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {PRESETS.map((p) => {
          const Icon = PRESET_ICONS[p.id] ?? Webhook;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onPick(p.id)}
              className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white/60 p-3 text-left transition hover:border-accent-400/50 hover:bg-accent-500/5 dark:border-white/[0.06] dark:bg-white/[0.02]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-400/20 to-accent-500/20 text-accent-600 dark:text-accent-300">
                <Icon className="h-4.5 w-4.5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-slate-800 group-hover:text-accent-700 dark:text-slate-100 dark:group-hover:text-accent-200">
                  {p.name}
                </span>
                <span className="block text-xs text-slate-500">{p.description}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-slate-400">
        <strong className="text-slate-800 dark:text-slate-200">About social apps:</strong> Facebook and Pinterest accept posts through their APIs
        with an access token from a developer app, so use those presets. Instagram publishing takes two API calls in a row, which a single
        forward can&apos;t do, so route Instagram through Zapier or Make.
      </div>
    </div>
  );
}

function DestinationEditor({
  hookId,
  dest,
  sample,
  onChange,
  onDelete,
}: {
  hookId: string;
  dest: ForwardDestination;
  sample: CapturedRequest | null;
  onChange: (patch: Partial<ForwardDestination>) => void;
  onDelete: () => void;
}) {
  const preset = PRESETS.find((p) => p.id === dest.preset);
  const ctx = useMemo(() => (sample ? toCtx(sample) : null), [sample]);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ delivery: Delivery; usedRequest: { method: string; path: string; sample: boolean }; conditionFailed: string | null } | null>(null);
  const [testError, setTestError] = useState("");

  const preview = useMemo(() => {
    if (!ctx) return null;
    try {
      return {
        url: renderTemplate(dest.url, ctx, "url"),
        body: dest.mode === "custom" ? renderTemplate(dest.body, ctx, /json/i.test(dest.contentType)) : null,
        failed: firstFailedCondition(dest.conditions, ctx),
      };
    } catch {
      return null;
    }
  }, [ctx, dest]);
  const invalidJson =
    !!preview?.body && /json/i.test(dest.contentType) && preview.body.trim() !== "" && tryParseJson(preview.body) === undefined;

  const setHeader = (id: string, patch: Partial<ForwardHeader>) =>
    onChange({ headers: dest.headers.map((h) => (h.id === id ? { ...h, ...patch } : h)) });
  const setCond = (i: number, patch: Partial<ForwardCondition>) =>
    onChange({ conditions: dest.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    setTestError("");
    try {
      const res = await fetch(`/api/hooks/${hookId}/forwards/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destination: dest, requestId: sample?.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Test failed");
      setTest(data);
    } catch (e) {
      setTestError(e instanceof Error ? e.message : "Test failed");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={dest.name}
          onChange={(e) => onChange({ name: e.target.value })}
          className="field max-w-xs font-display text-base! font-semibold"
          aria-label="Destination name"
        />
        <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <Toggle on={dest.enabled} onChange={(v) => onChange({ enabled: v })} label="Enabled" />
          {dest.enabled ? "On" : "Off"}
        </label>
        <button
          type="button"
          onClick={() => confirm(`Delete “${dest.name}”?`) && onDelete()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
      </div>

      {preset && <p className="-mt-2 text-xs leading-relaxed text-slate-500">{preset.help}</p>}

      {/* Mode */}
      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-sm dark:border-white/[0.08]">
        {(
          [
            ["original", "Forward as-is"],
            ["custom", "Custom request"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => onChange({ mode: m })}
            className={`rounded-md px-3 py-1 font-medium transition ${
              dest.mode === m ? "bg-accent-500/15 text-accent-700 dark:text-accent-200" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="-mt-3 text-xs text-slate-500">
        {dest.mode === "original"
          ? "Sends the same method, headers and body that HookNest received (signature headers included)."
          : "Builds a new request from templates. Use {{placeholders}} to map fields from the incoming request."}
      </p>

      {/* URL + method */}
      <div>
        <label className="label-xs mb-1.5 block">Destination URL</label>
        <div className="flex gap-2">
          {dest.mode === "custom" && (
            <select value={dest.method} onChange={(e) => onChange({ method: e.target.value })} className="field w-28 font-mono">
              {FORWARD_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
          <input
            value={dest.url}
            onChange={(e) => onChange({ url: e.target.value })}
            placeholder="https://example.com/webhook"
            spellCheck={false}
            className="field font-mono text-xs"
          />
        </div>
        {dest.mode === "original" && (
          <label className="mt-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input type="checkbox" checked={dest.appendPath} onChange={(e) => onChange({ appendPath: e.target.checked })} className="accent-cyan-500" />
            Add the sub-path and query string (e.g. <code className="font-mono">/h/…/orders?x=1</code> →{" "}
            <code className="font-mono">{host(dest.url)}/…/orders?x=1</code>)
          </label>
        )}
        {preview && preview.url !== dest.url && <p className="mt-1 truncate font-mono text-[11px] text-slate-500">→ {preview.url}</p>}
      </div>

      {/* Body */}
      {dest.mode === "custom" && dest.method !== "GET" && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="label-xs">Body template</label>
              <input
                value={dest.contentType}
                onChange={(e) => onChange({ contentType: e.target.value })}
                className="w-48 rounded-md border border-slate-200 bg-transparent px-2 py-0.5 font-mono text-[11px] outline-none focus:border-brand-400 dark:border-white/[0.08]"
                aria-label="Content-Type"
                title="Content-Type"
              />
            </div>
            <textarea
              rows={9}
              spellCheck={false}
              value={dest.body}
              onChange={(e) => onChange({ body: e.target.value })}
              className="field scrollbar-thin font-mono text-xs leading-relaxed"
            />
          </div>
          <div>
            <div className="label-xs mb-1.5">
              Preview {sample ? `· ${sample.method} ${sample.path}` : "· no captured request yet"}
            </div>
            <pre className="scrollbar-thin h-[calc(100%-1.5rem)] max-h-64 min-h-32 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs break-all whitespace-pre-wrap text-slate-700 dark:border-white/[0.06] dark:bg-ink-950/80 dark:text-slate-300">
              {preview?.body ?? "Send a request to your webhook URL to preview with real data."}
            </pre>
            {invalidJson && (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-300">This doesn&apos;t render as valid JSON for this request.</p>
            )}
          </div>
        </div>
      )}

      {/* Headers */}
      <div>
        <label className="label-xs mb-1.5 block">{dest.mode === "original" ? "Extra headers (override the original ones)" : "Headers"}</label>
        <div className="space-y-2">
          {dest.headers.map((h) => (
            <div key={h.id} className="flex gap-2">
              <input
                placeholder="Header name"
                value={h.key}
                onChange={(e) => setHeader(h.id, { key: e.target.value })}
                className="field w-2/5 font-mono text-xs"
              />
              <input
                type={h.secret ? "password" : "text"}
                autoComplete="off"
                placeholder={h.secret ? (h.hasValue ? "•••••••• saved · type to replace" : "e.g. Bearer YOUR_ACCESS_TOKEN") : "Value, e.g. {{headers.x-request-id}}"}
                value={h.value}
                onChange={(e) => setHeader(h.id, { value: e.target.value })}
                className="field font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setHeader(h.id, { secret: !h.secret, value: h.secret && h.hasValue ? "" : h.value, hasValue: false })}
                className={`rounded-lg px-2 transition ${h.secret ? "text-amber-500 hover:bg-amber-400/10" : "text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]"}`}
                title={h.secret ? "Secret: never shown again after saving. Click to make it a normal header." : "Make secret (write-only)"}
                aria-label="Toggle secret"
              >
                {h.secret ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => onChange({ headers: dest.headers.filter((x) => x.id !== h.id) })}
                className="rounded-lg px-2 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500"
                aria-label="Remove header"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => onChange({ headers: [...dest.headers, { id: newId(), key: "", value: "", secret: false }] })}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300"
            >
              <Plus className="h-4 w-4" /> Add header
            </button>
            <button
              type="button"
              onClick={() => onChange({ headers: [...dest.headers, { id: newId(), key: "Authorization", value: "", secret: true }] })}
              className="inline-flex items-center gap-1 text-sm font-medium text-amber-600 hover:text-amber-500 dark:text-amber-300"
            >
              <Lock className="h-3.5 w-3.5" /> Add secret token
            </button>
          </div>
        </div>
      </div>

      {/* Conditions */}
      <div>
        <label className="label-xs mb-1.5 flex items-center gap-1.5">
          <Filter className="h-3.5 w-3.5 text-accent-500" /> Only forward when{" "}
          {dest.conditions.length > 1 ? "all of these match" : "this matches"}
        </label>
        <div className="space-y-2">
          {dest.conditions.map((c, i) => {
            const op = CONDITION_OPS.find((o) => o.op === c.op);
            return (
              <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
                <input
                  placeholder="body.type, method, headers.x-event…"
                  value={c.field}
                  onChange={(e) => setCond(i, { field: e.target.value })}
                  className="field font-mono text-xs sm:w-2/5"
                />
                <select value={c.op} onChange={(e) => setCond(i, { op: e.target.value as ForwardCondition["op"] })} className="field text-xs sm:w-44">
                  {CONDITION_OPS.map((o) => (
                    <option key={o.op} value={o.op}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {op?.needsValue ? (
                  <input
                    placeholder="value"
                    value={c.value}
                    onChange={(e) => setCond(i, { value: e.target.value })}
                    className="field font-mono text-xs"
                  />
                ) : (
                  <span className="hidden flex-1 sm:block" />
                )}
                <button
                  type="button"
                  onClick={() => onChange({ conditions: dest.conditions.filter((_, j) => j !== i) })}
                  className="rounded-lg px-2 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500"
                  aria-label="Remove condition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => onChange({ conditions: [...dest.conditions, { field: "", op: "equals", value: "" }] })}
            className="inline-flex items-center gap-1 text-sm font-medium text-accent-600 hover:text-accent-500 dark:text-accent-300"
          >
            <Plus className="h-4 w-4" /> Add condition
          </button>
          {dest.conditions.length === 0 && <p className="text-xs text-slate-500">No conditions: every request is forwarded.</p>}
          {preview && dest.conditions.some((c) => c.field.trim()) && (
            <p className={`text-xs ${preview.failed ? "text-amber-600 dark:text-amber-300" : "text-emerald-600 dark:text-emerald-300"}`}>
              {preview.failed
                ? `The selected request (${sample?.method} ${sample?.path}) would be skipped: ${preview.failed}.`
                : `The selected request (${sample?.method} ${sample?.path}) would be forwarded.`}
            </p>
          )}
        </div>
      </div>

      {/* Test */}
      <div className="rounded-xl border border-slate-200 p-3 dark:border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={runTest} disabled={testing || !dest.url.trim()} className="btn-ghost border border-slate-200 dark:border-white/[0.08]">
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4 text-accent-500" />} Send test
          </button>
          <span className="text-xs text-slate-500">
            Sends {sample ? `the selected request (${sample.method} ${sample.path})` : "a sample request"} to this destination now, using the
            settings above (saved or not). Conditions are ignored for tests.
          </span>
        </div>
        {testError && <p className="mt-2 text-sm text-rose-600 dark:text-rose-300">{testError}</p>}
        {test && (
          <div className="mt-3">
            {test.conditionFailed && (
              <p className="mb-2 text-xs text-amber-600 dark:text-amber-300">
                Note: live forwarding would skip this request ({test.conditionFailed}).
              </p>
            )}
            <DeliveryRow d={test.delivery} />
          </div>
        )}
      </div>
    </div>
  );
}

/** One delivery attempt: outcome, status, timing and (expandable) response. */
export function DeliveryRow({ d, action }: { d: Delivery; action?: React.ReactNode }) {
  const Icon = d.outcome === "success" ? CircleCheck : d.outcome === "skipped" ? CircleMinus : CircleX;
  const color =
    d.outcome === "success"
      ? "text-emerald-600 dark:text-emerald-300"
      : d.outcome === "skipped"
        ? "text-slate-400"
        : "text-rose-600 dark:text-rose-300";
  return (
    <div className="rounded-xl border border-slate-200 bg-white/60 p-3 dark:border-white/[0.06] dark:bg-white/[0.02]">
      <div className="flex flex-wrap items-center gap-2">
        <Icon className={`h-4 w-4 shrink-0 ${color}`} />
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{d.destinationName}</span>
        {d.status !== undefined && <span className={`font-mono text-xs font-bold ${statusStyle(d.status)}`}>{d.status}</span>}
        {d.outcome !== "skipped" && <span className="font-mono text-[11px] text-slate-400">{d.durationMs} ms</span>}
        {d.manual && (
          <span className="rounded border border-accent-400/30 px-1 font-mono text-[10px] text-accent-600 dark:text-accent-300">manual</span>
        )}
        <span className="ml-auto font-mono text-[10px] text-slate-400">{new Date(d.at).toLocaleTimeString()}</span>
        {action}
      </div>
      {d.outcome !== "skipped" && (
        <div className="mt-1 truncate font-mono text-[11px] text-slate-500" title={d.url}>
          {d.method} {d.url}
        </div>
      )}
      {d.error && <div className={`mt-1 text-xs ${d.outcome === "skipped" ? "text-slate-500" : "text-rose-600 dark:text-rose-300"}`}>{d.error}</div>}
      {d.responseBody !== undefined && d.responseBody !== "" && (
        <details className="mt-1.5">
          <summary className="label-xs cursor-pointer select-none hover:text-brand-600 dark:hover:text-brand-300">
            Response body{d.responseContentType ? ` · ${d.responseContentType.split(";")[0]}` : ""}
          </summary>
          <pre className="scrollbar-thin mt-1.5 max-h-48 overflow-auto rounded-lg bg-slate-50 p-2 font-mono text-[11px] break-all whitespace-pre-wrap text-slate-700 dark:bg-ink-950/80 dark:text-slate-300">
            {d.responseBody}
            {d.responseTruncated && "\n… (truncated)"}
          </pre>
        </details>
      )}
    </div>
  );
}
