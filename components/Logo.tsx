export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="hn-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
        <linearGradient id="hn-s" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#hn-g)" />
      <rect x="1" y="1" width="62" height="31" rx="15" fill="url(#hn-s)" />
      <path d="M26 14v22a8 8 0 0 0 16 0v-4" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <path d="M42 32l-5 5M42 32l5 5" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <circle cx="26" cy="14" r="4" fill="#cffafe" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative">
        <div className="absolute inset-0 rounded-xl bg-brand-400/40 blur-md dark:bg-brand-400/30" aria-hidden="true" />
        <LogoMark className="relative h-9 w-9" />
      </div>
      <div className="leading-tight">
        <div className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
          Hook<span className="text-gradient">Nest</span>
        </div>
        <div className="font-mono text-[10px] font-medium tracking-[0.2em] text-slate-500 uppercase">Webhook Inspector</div>
      </div>
    </div>
  );
}
