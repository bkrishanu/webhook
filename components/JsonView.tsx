"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { copyText } from "@/lib/client";

function Primitive({ value }: { value: unknown }) {
  if (value === null) return <span className="text-slate-400 dark:text-slate-500">null</span>;
  if (typeof value === "string")
    return <span className="text-emerald-700 dark:text-emerald-300">&quot;{value}&quot;</span>;
  if (typeof value === "number") return <span className="text-accent-600 dark:text-accent-300">{value}</span>;
  if (typeof value === "boolean") return <span className="text-amber-600 dark:text-amber-300">{String(value)}</span>;
  return <span>{String(value)}</span>;
}

const SIMPLE_KEY = /^[A-Za-z_$][\w$-]*$/;

function childPath(parent: string, key: string, isIndex: boolean): string {
  if (isIndex) return `${parent}[${key}]`;
  return SIMPLE_KEY.test(key) ? `${parent}.${key}` : `${parent}["${key}"]`;
}

function Key({ name, path, onCopied }: { name: string; path?: string; onCopied: (p: string) => void }) {
  const content = (
    <>
      <span className="text-brand-700 dark:text-brand-300">&quot;{name}&quot;</span>
      <span className="text-slate-400">: </span>
    </>
  );
  if (!path) return content;
  const token = `{{${path}}}`;
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(token)) onCopied(token);
      }}
      className="rounded-sm text-left hover:bg-brand-400/15"
      title={`Click to copy ${token} for use in your response template`}
    >
      {content}
    </button>
  );
}

function Node({
  name,
  value,
  depth,
  last,
  path,
  onCopied,
}: {
  name?: string;
  value: unknown;
  depth: number;
  last: boolean;
  path?: string;
  onCopied: (p: string) => void;
}) {
  const [open, setOpen] = useState(depth < 3);
  const isArr = Array.isArray(value);
  const isObj = value !== null && typeof value === "object";
  const comma = last ? "" : ",";
  const key = name !== undefined ? <Key name={name} path={path} onCopied={onCopied} /> : null;

  if (!isObj) {
    return (
      <div style={{ paddingLeft: depth ? 16 : 0 }}>
        {key}
        <Primitive value={value} />
        <span className="text-slate-400">{comma}</span>
      </div>
    );
  }

  const entries = isArr ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as object);
  const [o, c] = isArr ? ["[", "]"] : ["{", "}"];

  return (
    <div style={{ paddingLeft: depth ? 16 : 0 }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="-ml-4 inline-flex w-4 items-center text-slate-400 hover:text-brand-500"
        aria-label={open ? "Collapse" : "Expand"}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
      </button>
      {key}
      <span className="text-slate-500">{o}</span>
      {open ? (
        <>
          {entries.map(([k, v], i) => (
            <Node
              key={k}
              name={isArr ? undefined : k}
              value={v}
              depth={depth + 1}
              last={i === entries.length - 1}
              path={path !== undefined ? childPath(path, k, isArr) : undefined}
              onCopied={onCopied}
            />
          ))}
          <span className="text-slate-500">{c}</span>
        </>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="text-slate-400 hover:text-brand-500">
          {" "}
          … {entries.length} {isArr ? "items" : "keys"} {c}
        </button>
      )}
      <span className="text-slate-400">{comma}</span>
    </div>
  );
}

/** `basePath` (e.g. "body") makes keys clickable to copy a {{placeholder}}. */
export function JsonView({ data, basePath }: { data: unknown; basePath?: string }) {
  const [copied, setCopied] = useState("");
  const onCopied = (token: string) => {
    setCopied(token);
    setTimeout(() => setCopied((c) => (c === token ? "" : c)), 1800);
  };
  return (
    <div className="relative pl-4 font-mono text-[13px] leading-relaxed">
      {copied && (
        <div className="sticky top-0 z-10 float-right -mt-1 animate-fade-in rounded-md border border-brand-400/40 bg-white px-2 py-1 font-mono text-[11px] text-brand-700 shadow-lg dark:bg-ink-850 dark:text-brand-200">
          Copied {copied}
        </div>
      )}
      <Node value={data} depth={0} last path={basePath} onCopied={onCopied} />
    </div>
  );
}
