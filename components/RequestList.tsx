"use client";

import { Forward, Radio, Search, Trash2 } from "lucide-react";
import type { CapturedRequest, Delivery } from "@/lib/types";
import { formatBytes, methodStyle, statusStyle, timeAgo } from "@/lib/client";

const METHODS = ["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"];

/** Forwarding status of a request, based on the latest attempt per destination. */
function ForwardBadge({ list }: { list?: Delivery[] }) {
  if (!list?.length) return null;
  const latest = new Map<string, Delivery>();
  for (const d of list) latest.set(d.destinationId, d);
  const sent = [...latest.values()].filter((d) => d.outcome !== "skipped");
  if (sent.length === 0) return null;
  const failed = sent.filter((d) => d.outcome === "failed").length;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold ${
        failed ? "text-rose-600 dark:text-rose-300" : "text-emerald-600 dark:text-emerald-300"
      }`}
      title={failed ? `${failed} of ${sent.length} forwards failed` : `Forwarded to ${sent.length} destination${sent.length > 1 ? "s" : ""}`}
    >
      <Forward className="h-3 w-3" />
      {failed ? `${failed}✕` : sent.length}
    </span>
  );
}

export function RequestList({
  requests,
  total,
  selectedId,
  onSelect,
  search,
  onSearch,
  method,
  onMethod,
  onClearAll,
  now,
  deliveries,
}: {
  requests: CapturedRequest[];
  total: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  search: string;
  onSearch: (s: string) => void;
  method: string;
  onMethod: (m: string) => void;
  onClearAll: () => void;
  now: number;
  deliveries?: Record<string, Delivery[]>;
}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="space-y-3 border-b border-slate-200/80 p-3 dark:border-white/[0.06]">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
            <Radio className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            Request stream
            <span className="rounded-md border border-brand-400/30 bg-brand-400/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand-700 dark:text-brand-300">
              {total}
            </span>
          </h2>
          {total > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search body, headers, IP…"
            className="field pl-8"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {METHODS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onMethod(m)}
              className={`rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tracking-wider transition ${
                method === m
                  ? "border-brand-400/50 bg-brand-400/15 text-brand-700 shadow-[0_0_12px_-4px_rgb(34_211_238/0.8)] dark:text-brand-200"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:border-white/10 dark:hover:text-slate-200"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-2">
        {requests.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            {total === 0 ? (
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-400" /> Waiting for the first request…
              </span>
            ) : (
              "No requests match your filters."
            )}
          </div>
        ) : (
          <ul className="space-y-1">
            {requests.map((r) => {
              const active = selectedId === r.id;
              return (
                <li key={r.id} className="animate-fade-in">
                  <button
                    type="button"
                    onClick={() => onSelect(r.id)}
                    className={`relative w-full overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-brand-400/40 bg-gradient-to-r from-brand-400/15 to-accent-500/5 shadow-[0_0_24px_-12px_rgb(34_211_238/0.9)]"
                        : "border-transparent hover:border-slate-200 hover:bg-white/70 dark:hover:border-white/[0.06] dark:hover:bg-white/[0.03]"
                    }`}
                  >
                    {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-gradient-to-b from-brand-400 to-accent-500" />}
                    <div className="flex items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${methodStyle(r.method)}`}>{r.method}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700 dark:text-slate-200">{r.path}</span>
                      <ForwardBadge list={deliveries?.[r.id]} />
                      {r.response && (
                        <span className={`font-mono text-[10px] font-semibold ${statusStyle(r.response.status)}`}>{r.response.status}</span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      <span className="truncate">{r.ip}</span>
                      <span className="shrink-0">
                        {formatBytes(r.size)} · {timeAgo(r.receivedAt, now)}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
