"use client";

import { Activity, AlertTriangle, Bookmark, Braces, Forward, RefreshCw, Send, Settings2, Sparkles, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CapturedRequest, Delivery, ForwardConfig } from "@/lib/types";
import { ForwardingSettings } from "./ForwardingSettings";
import { MAX_REQUESTS } from "@/lib/types";
import { newHookId, saveHookId } from "@/lib/client";
import { CopyButton } from "./CopyButton";
import { Logo } from "./Logo";
import { RequestDetail } from "./RequestDetail";
import { RequestList } from "./RequestList";
import { ResponseSettings, hasResponseDraft } from "./ResponseSettings";
import { ThemeToggle } from "./ThemeToggle";

const POLL_MS = 3000;

export function Inbox({ hookId }: { hookId: string }) {
  const router = useRouter();
  const [origin, setOrigin] = useState("");
  const [requests, setRequests] = useState<CapturedRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("ALL");
  const [showSettings, setShowSettings] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [showForwarding, setShowForwarding] = useState(false);
  const [forwarding, setForwarding] = useState<ForwardConfig | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, Delivery[]>>({});
  const [now, setNow] = useState(() => Date.now());
  const latestRef = useRef(0);

  useEffect(() => {
    setOrigin(window.location.origin);
    saveHookId(hookId);
    setHasDraft(hasResponseDraft(hookId));
    fetch(`/api/hooks/${hookId}/forwards`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((c: ForwardConfig | null) => c && setForwarding(c))
      .catch(() => {});
  }, [hookId]);

  const activeForwards = forwarding?.destinations.filter((d) => d.enabled).length ?? 0;

  /** Resends a request (to one destination, or to all enabled ones). */
  const resend = async (reqId: string, destinationId?: string) => {
    const res = await fetch(`/api/hooks/${hookId}/requests/${reqId}/forward`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destinationId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Resend failed");
    setDeliveries((prev) => ({ ...prev, [reqId]: data.deliveries }));
  };

  const webhookUrl = `${origin}/h/${hookId}`;
  const dashboardUrl = `${origin}/inbox/${hookId}`;

  const merge = useCallback((incoming: CapturedRequest[], replace: boolean) => {
    setRequests((prev) => {
      const base = replace ? [] : prev;
      const seen = new Set(base.map((r) => r.id));
      const fresh = incoming.filter((r) => !seen.has(r.id));
      const next = [...fresh, ...base].sort((a, b) => b.receivedAt - a.receivedAt).slice(0, MAX_REQUESTS);
      latestRef.current = next[0]?.receivedAt ?? 0;
      return next;
    });
  }, []);

  const load = useCallback(
    async (full: boolean) => {
      try {
        const since = full ? 0 : latestRef.current;
        const res = await fetch(`/api/hooks/${hookId}/requests${since ? `?since=${since}` : ""}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load requests");
        merge(data.requests, full);
        if (data.deliveries) {
          setDeliveries((prev) => (full ? data.deliveries : { ...prev, ...data.deliveries }));
        }
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load requests");
      } finally {
        setLoaded(true);
      }
    },
    [hookId, merge],
  );

  // Initial load + polling (paused while the tab is hidden).
  useEffect(() => {
    latestRef.current = 0;
    setRequests([]);
    setSelectedId(null);
    load(true);
    const t = setInterval(() => {
      if (!document.hidden) load(false);
      setNow(Date.now());
    }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // Auto-select the newest request on desktop if nothing is selected.
  useEffect(() => {
    if (!selectedId && requests.length > 0 && window.matchMedia("(min-width: 1024px)").matches) {
      setSelectedId(requests[0].id);
    }
  }, [requests, selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (method !== "ALL" && r.method !== method) return false;
      if (!q) return true;
      return (
        r.body.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.ip.toLowerCase().includes(q) ||
        Object.entries(r.headers).some(([k, v]) => k.includes(q) || v.toLowerCase().includes(q))
      );
    });
  }, [requests, search, method]);

  const selected = requests.find((r) => r.id === selectedId) ?? null;

  const lastMinute = useMemo(() => requests.filter((r) => now - r.receivedAt < 60_000).length, [requests, now]);

  const deleteOne = async (id: string) => {
    setRequests((prev) => prev.filter((r) => r.id !== id));
    setSelectedId(null);
    await fetch(`/api/hooks/${hookId}/requests/${id}`, { method: "DELETE" });
  };

  const clearAll = async () => {
    if (!confirm("Delete all requests for this webhook URL?")) return;
    setRequests([]);
    setDeliveries({});
    setSelectedId(null);
    await fetch(`/api/hooks/${hookId}/requests`, { method: "DELETE" });
  };

  const createNew = () => {
    if (!confirm("Create a new webhook URL? Your current URL keeps working; bookmark its dashboard link to come back to it.")) return;
    const id = newHookId();
    saveHookId(id);
    router.push(`/inbox/${id}`);
  };

  const sampleCurl = `curl -X POST '${webhookUrl}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"event":"order.created","order":{"id":1234}}'`;

  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/70 backdrop-blur-xl dark:border-white/[0.06] dark:bg-ink-950/70">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <Logo />
          <div className="flex items-center gap-1 sm:gap-2">
            <button type="button" onClick={() => setShowSettings(true)} className="btn-ghost relative">
              <Settings2 className="h-4 w-4" />
              <span className="hidden sm:inline">Response</span>
              {hasDraft && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-400" title="Unsaved response draft" />
              )}
            </button>
            <button type="button" onClick={() => setShowForwarding(true)} className="btn-ghost">
              <Forward className="h-4 w-4" />
              <span className="hidden sm:inline">Forwarding</span>
              {activeForwards > 0 && (
                <span className="rounded-md bg-emerald-400/15 px-1.5 font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                  {activeForwards}
                </span>
              )}
            </button>
            <button type="button" onClick={createNew} className="btn-primary">
              <Sparkles className="h-4 w-4" />
              <span className="hidden sm:inline">New URL</span>
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Endpoint console */}
      <div className="px-4 pt-4 lg:px-6">
        <div className="glass glow-border relative overflow-hidden rounded-2xl">
          {/* scanning light */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 w-1/4 animate-scan bg-gradient-to-r from-transparent via-brand-400/[0.07] to-transparent"
            aria-hidden="true"
          />
          <div className="relative flex flex-col gap-4 p-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex items-center gap-3">
                <span className="label-xs">Endpoint</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-600 uppercase dark:text-emerald-300">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  </span>
                  Listening
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-white/[0.08] dark:bg-ink-950/80">
                  <span className="shrink-0 rounded bg-brand-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand-700 dark:text-brand-300">
                    ANY
                  </span>
                  <code className="min-w-0 truncate font-mono text-sm text-slate-800 sm:text-[15px] dark:text-white">{webhookUrl}</code>
                </div>
                <CopyButton text={webhookUrl} label="Copy" className="py-2.5!" />
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <Bookmark className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Dashboard: <code className="font-mono text-slate-600 dark:text-slate-400">{dashboardUrl}</code>
                </span>
                <CopyButton text={dashboardUrl} className="px-1.5! py-1!" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-[36rem]">
              <Stat icon={<Activity className="h-3.5 w-3.5" />} label="Captured" value={String(requests.length)} />
              <Stat icon={<Zap className="h-3.5 w-3.5" />} label="Last 60s" value={String(lastMinute)} />
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="group rounded-xl border border-slate-200 bg-white/60 p-3 text-left transition hover:border-accent-400/50 dark:border-white/[0.06] dark:bg-white/[0.02] dark:hover:bg-accent-500/10"
              >
                <div className="label-xs flex items-center gap-1.5">
                  <Braces className="h-3.5 w-3.5 text-accent-500 dark:text-accent-400" /> Response
                </div>
                <div className="mt-1 truncate font-display text-sm font-semibold text-slate-700 group-hover:text-accent-600 dark:text-slate-200 dark:group-hover:text-accent-300">
                  {hasDraft ? <span className="text-amber-600 dark:text-amber-300">Unsaved draft →</span> : "Configure →"}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setShowForwarding(true)}
                className="group rounded-xl border border-slate-200 bg-white/60 p-3 text-left transition hover:border-accent-400/50 dark:border-white/[0.06] dark:bg-white/[0.02] dark:hover:bg-accent-500/10"
              >
                <div className="label-xs flex items-center gap-1.5">
                  <Forward className="h-3.5 w-3.5 text-accent-500 dark:text-accent-400" /> Forwarding
                </div>
                <div className="mt-1 truncate font-display text-sm font-semibold text-slate-700 group-hover:text-accent-600 dark:text-slate-200 dark:group-hover:text-accent-300">
                  {activeForwards > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgb(52_211_153)]" />
                      {activeForwards} active →
                    </span>
                  ) : (
                    "Set up →"
                  )}
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-800 lg:mx-6 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
          <button type="button" onClick={() => load(true)} className="ml-auto inline-flex items-center gap-1 font-medium underline">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Main */}
      <div className="flex min-h-0 flex-1 gap-4 p-4 lg:px-6">
        <aside
          className={`glass w-full shrink-0 overflow-hidden rounded-2xl lg:flex lg:w-80 xl:w-96 ${selected ? "hidden" : "flex"} flex-col`}
        >
          <RequestList
            requests={filtered}
            total={requests.length}
            selectedId={selectedId}
            onSelect={setSelectedId}
            search={search}
            onSearch={setSearch}
            method={method}
            onMethod={setMethod}
            onClearAll={clearAll}
            now={now}
            deliveries={deliveries}
          />
        </aside>

        <main className={`scrollbar-thin min-w-0 flex-1 overflow-y-auto lg:block ${selected ? "block" : "hidden"}`}>
          {selected ? (
            <RequestDetail
              req={selected}
              onDelete={() => deleteOne(selected.id)}
              onBack={() => setSelectedId(null)}
              deliveries={deliveries[selected.id]}
              forwarding={forwarding}
              onResend={(destinationId) => resend(selected.id, destinationId)}
              onOpenForwarding={() => setShowForwarding(true)}
              now={now}
            />
          ) : (
            loaded && (
              <div className="mx-auto flex max-w-2xl flex-col items-center py-12 text-center">
                <div className="relative mb-6">
                  <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-400 to-accent-500 opacity-40 blur-xl" />
                  <div className="glass relative flex h-16 w-16 items-center justify-center rounded-2xl text-brand-600 dark:text-brand-300">
                    <Send className="h-7 w-7" />
                  </div>
                </div>
                <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Awaiting first signal</h2>
                <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Send any HTTP request to your endpoint and it appears here within seconds. Requests are kept for 7 days (up to{" "}
                  {MAX_REQUESTS}).
                </p>
                <div className="glass mt-8 w-full overflow-hidden rounded-xl text-left">
                  <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-2 dark:border-white/[0.06]">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-400/70" />
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
                      <span className="label-xs ml-2">terminal</span>
                    </div>
                    <CopyButton text={sampleCurl} label="Copy" />
                  </div>
                  <pre className="scrollbar-thin overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-700 dark:text-brand-100/90">
                    <span className="text-accent-500 select-none">$ </span>
                    {sampleCurl}
                  </pre>
                </div>
              </div>
            )
          )}
        </main>
      </div>

      {showForwarding && (
        <ForwardingSettings
          hookId={hookId}
          sample={selected ?? requests[0] ?? null}
          onClose={() => setShowForwarding(false)}
          onSaved={setForwarding}
        />
      )}

      {showSettings && (
        <ResponseSettings
          hookId={hookId}
          sample={selected ?? requests[0] ?? null}
          onClose={() => {
            setShowSettings(false);
            setHasDraft(hasResponseDraft(hookId));
          }}
        />
      )}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white/60 p-3 dark:border-white/[0.06] dark:bg-white/[0.02]">
      <div className="label-xs flex items-center gap-1.5">
        <span className="text-brand-600 dark:text-brand-400">{icon}</span>
        {label}
      </div>
      <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900 dark:text-white">{value}</div>
    </div>
  );
}
