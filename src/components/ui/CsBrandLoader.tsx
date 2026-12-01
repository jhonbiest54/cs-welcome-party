export function CsBrandLoader({
  label = "Loading AWKUM CS...",
  dark = false,
  fullScreen = false,
}: {
  label?: string;
  dark?: boolean;
  fullScreen?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-4 px-4 ${
        fullScreen ? "min-h-[100dvh]" : "min-h-[60dvh]"
      } ${
        dark
          ? "bg-[#0a0f1c] text-slate-200"
          : "bg-[#faf8f5] bg-pass-grid text-slate-800"
      }`}
    >
      <div className="relative h-20 w-20 flex items-center justify-center">
        {/* Outer concentric orange arc */}
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-[3px] border-transparent border-t-orange-600 border-r-orange-500/75 animate-[spin_1.15s_linear_infinite]"
        />
        {/* Second counter-rotating concentric arc */}
        <span
          aria-hidden="true"
          className="absolute inset-2 rounded-full border-[2.5px] border-transparent border-b-amber-500 border-l-orange-500 animate-[spin_1.6s_linear_infinite_reverse]"
        />
        {/* Third inner fast-spinning concentric arc */}
        <span
          aria-hidden="true"
          className="absolute inset-4 rounded-full border-2 border-transparent border-t-orange-400 border-l-amber-400/80 animate-[spin_0.9s_linear_infinite]"
        />
        {/* Subtle static track glow */}
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-orange-500/10"
        />
        {/* Radiant orange core */}
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 rotate-45 rounded-[3px] bg-gradient-to-br from-orange-500 to-amber-500 shadow-[0_0_18px_rgba(234,88,12,0.55)] animate-pulse"
        />
      </div>

      <div className="text-center space-y-1">
        <div className="inline-flex items-center justify-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-orange-600 animate-bounce [animation-delay:-0.2s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-bounce [animation-delay:-0.1s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-bounce" />
        </div>
        <p
          className={`text-xs font-semibold tracking-wide ${
            dark ? "text-slate-300" : "text-slate-600"
          }`}
        >
          {label}
        </p>
      </div>
    </div>
  );
}
