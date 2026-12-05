"use client";

import { ArrowLeft, Clock, CornerDownLeft, FileText, Globe, HardDrive, ListTree, Monitor, Terminal, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { CapturedRequest } from "@/lib/types";
import { copyText, formatBytes, methodStyle, statusStyle, toCurl, tryParseJson } from "@/lib/client";
import { CopyButton } from "./CopyButton";
import { JsonView } from "./JsonView";

function Section({
  title,
  icon,
  count,
  actions,
  hint,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  actions?: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="glass animate-fade-in overflow-hidden rounded-2xl">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-white/[0.06]">
        <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-800 dark:text-slate-100">
          <span className="text-brand-600 dark:text-brand-400">{icon}</span>
          {title}
          {count !== undefined && <span className="font-mono text-[11px] font-normal text-slate-400">[{count}]</span>}
          {hint && <span className="hidden font-sans text-[11px] font-normal text-slate-400 md:inline dark:text-slate-500">{hint}</span>}
        </h3>
        {actions}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** Key/value rows. With `placeholder`, clicking a key copies e.g. {{headers.x-id}}. */
function KeyValueTable({ rows, placeholder }: { rows: [string, string][]; placeholder?: string }) {
  const [copied, setCopied] = useState("");
  if (rows.length === 0) return <p className="font-mono text-xs text-slate-400">— none —</p>;
  return (
    <table className="w-full table-fixed text-sm">
      <tbody>
        {rows.map(([k, v], i) => {
          const token = placeholder ? `{{${placeholder}.${k}}}` : "";
          return (
            <tr key={`${k}-${i}`} className="border-b border-slate-100 last:border-0 dark:border-white/[0.04]">
              <td className="w-1/3 py-1.5 pr-3 align-top font-mono text-xs font-medium break-words text-brand-700 dark:text-brand-300/90">
                {placeholder ? (
                  <button
                    type="button"
                    className="rounded-sm text-left break-all hover:bg-brand-400/15"
                    title={`Click to copy ${token} for your response template`}
                    onClick={async () => {
                      if (await copyText(token)) {
                        setCopied(token);
                        setTimeout(() => setCopied(""), 1500);
                      }
                    }}
                  >
                    {copied === token ? "copied ✓" : k}
                  </button>
                ) : (
                  k
                )}
              </td>
              <td className="py-1.5 font-mono text-xs break-all text-slate-700 dark:text-slate-300">{v}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Meta({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="glass flex items-start gap-2.5 rounded-xl p-3">
      <span className="mt-0.5 text-brand-600 dark:text-brand-400">{icon}</span>
      <div className="min-w-0">
        <div className="label-xs">{label}</div>
        <div className="mt-0.5 truncate text-sm text-slate-800 dark:text-slate-100" title={value}>
          {value}
        </div>
      </div>
    </div>
  );
}

const codeBox = "scrollbar-thin overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.05] dark:bg-ink-950/80";

function Segmented({ value, onChange }: { value: boolean; onChange: (raw: boolean) => void }) {
  return (
    <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs dark:border-white/[0.08]">
      {["Pretty", "Raw"].map((label) => (
        <button
          key={label}
          type="button"
          onClick={() => onChange(label === "Raw")}
          className={`rounded-md px-2 py-0.5 font-medium transition ${
            value === (label === "Raw") ? "bg-brand-400/15 text-brand-700 dark:text-brand-200" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function RequestDetail({
  req,
  onDelete,
  onBack,
}: {
  req: CapturedRequest;
  onDelete: () => void;
  onBack: () => void;
}) {
  const [raw, setRaw] = useState(false);
  const [rawRes, setRawRes] = useState(false);
  const json = useMemo(() => (req.bodyEncoding === "text" ? tryParseJson(req.body) : undefined), [req]);
  const resJson = useMemo(() => (req.response ? tryParseJson(req.response.body) : undefined), [req]);
  const formFields = useMemo<[string, string][]>(() => {
    if (!req.contentType.includes("application/x-www-form-urlencoded")) return [];
    return [...new URLSearchParams(req.body).entries()];
  }, [req]);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const queryRows: [string, string][] = Object.entries(req.query).flatMap(([k, v]) =>
    Array.isArray(v) ? v.map((x) => [k, x] as [string, string]) : [[k, v] as [string, string]],
  );
  const headerRows = Object.entries(req.headers).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-4">
      <div className="glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-white/[0.06]"
          aria-label="Back to list"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className={`rounded-md px-2 py-1 font-mono text-sm font-bold ${methodStyle(req.method)}`}>{req.method}</span>
        <code className="min-w-0 flex-1 truncate font-mono text-sm text-slate-800 dark:text-white">{req.url}</code>
        <div className="flex items-center gap-2">
          <CopyButton text={toCurl(req, origin)} label="Copy as cURL" />
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-rose-400/50 hover:bg-rose-500/10 hover:text-rose-600 dark:border-white/[0.08] dark:text-slate-300 dark:hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Meta icon={<Clock className="h-4 w-4" />} label="Received" value={new Date(req.receivedAt).toLocaleString()} />
        <Meta icon={<Globe className="h-4 w-4" />} label="IP address" value={req.ip} />
        <Meta icon={<HardDrive className="h-4 w-4" />} label="Size" value={formatBytes(req.size)} />
        <Meta icon={<Monitor className="h-4 w-4" />} label="User agent" value={req.userAgent || "—"} />
      </div>

      <Section
        title="Body"
        icon={<FileText className="h-4 w-4" />}
        hint={json !== undefined && !raw ? "Click a key to copy its {{placeholder}}" : undefined}
        actions={
          <div className="flex items-center gap-2">
            {json !== undefined && <Segmented value={raw} onChange={setRaw} />}
            {req.body && <CopyButton text={req.body} />}
          </div>
        }
      >
        {req.contentType && (
          <div className="mb-3 text-xs text-slate-500">
            Content-Type: <code className="font-mono text-slate-700 dark:text-slate-300">{req.contentType}</code>
          </div>
        )}
        {req.bodyTruncated && (
          <div className="mb-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            The body was larger than 100 KB, so only the first 100 KB was stored.
          </div>
        )}
        {!req.body ? (
          <p className="font-mono text-xs text-slate-400">— no body —</p>
        ) : req.bodyEncoding === "base64" ? (
          <div>
            <p className="mb-2 text-xs text-slate-500">Binary content, shown as base64:</p>
            <pre className={`${codeBox} max-h-96 font-mono text-xs break-all whitespace-pre-wrap`}>{req.body}</pre>
          </div>
        ) : json !== undefined && !raw ? (
          <div className={`${codeBox} max-h-[32rem]`}>
            <JsonView data={json} basePath="body" />
          </div>
        ) : (
          <pre className={`${codeBox} max-h-[32rem] font-mono text-xs break-all whitespace-pre-wrap`}>{req.body}</pre>
        )}
        {formFields.length > 0 && (
          <div className="mt-4">
            <div className="label-xs mb-2">Form fields</div>
            <KeyValueTable rows={formFields} placeholder="body" />
          </div>
        )}
      </Section>

      {req.response && (
        <Section
          title="Response sent"
          icon={<CornerDownLeft className="h-4 w-4" />}
          actions={
            <div className="flex items-center gap-2">
              <span className={`rounded-md border border-current/30 px-2 py-0.5 font-mono text-xs font-bold ${statusStyle(req.response.status)}`}>
                {req.response.status}
              </span>
              {resJson !== undefined && <Segmented value={rawRes} onChange={setRawRes} />}
              {req.response.body && <CopyButton text={req.response.body} />}
            </div>
          }
        >
          {req.response.contentType && (
            <div className="mb-3 text-xs text-slate-500">
              Content-Type: <code className="font-mono text-slate-700 dark:text-slate-300">{req.response.contentType}</code>
            </div>
          )}
          {!req.response.body ? (
            <p className="font-mono text-xs text-slate-400">— no body —</p>
          ) : resJson !== undefined && !rawRes ? (
            <div className={`${codeBox} max-h-80`}>
              <JsonView data={resJson} />
            </div>
          ) : (
            <pre className={`${codeBox} max-h-80 font-mono text-xs break-all whitespace-pre-wrap`}>{req.response.body}</pre>
          )}
          {req.response.bodyTruncated && <p className="mt-2 text-xs text-slate-500">Only the first 20,000 characters are shown.</p>}
          <details className="group mt-3">
            <summary className="label-xs cursor-pointer select-none hover:text-brand-600 dark:hover:text-brand-300">
              Response headers ({Object.keys(req.response.headers).length})
            </summary>
            <div className="mt-2">
              <KeyValueTable rows={Object.entries(req.response.headers)} />
            </div>
          </details>
        </Section>
      )}

      <Section
        title="Query parameters"
        icon={<ListTree className="h-4 w-4" />}
        count={queryRows.length}
        hint={queryRows.length ? "Click a name to copy its {{placeholder}}" : undefined}
      >
        <KeyValueTable rows={queryRows} placeholder="query" />
      </Section>

      <Section
        title="Headers"
        icon={<Terminal className="h-4 w-4" />}
        count={headerRows.length}
        hint="Click a name to copy its {{placeholder}}"
        actions={<CopyButton text={headerRows.map(([k, v]) => `${k}: ${v}`).join("\n")} />}
      >
        <KeyValueTable rows={headerRows} placeholder="headers" />
      </Section>
    </div>
  );
}
