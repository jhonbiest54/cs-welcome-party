import { Check } from "lucide-react";

export interface StepItem {
  id: string;
  label: string;
}

export function Stepper({
  steps,
  currentIndex,
}: {
  steps: StepItem[];
  currentIndex: number;
}) {
  return (
    <nav aria-label="Progress" className="w-full">
      <ol className="flex items-center justify-between gap-2">
        {steps.map((step, idx) => {
          const done = idx < currentIndex;
          const active = idx === currentIndex;
          return (
            <li key={step.id} className="flex-1 flex items-center gap-2 min-w-0">
              <div
                className={`h-8 w-8 sm:h-9 sm:w-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border transition-colors ${
                  done
                    ? "border-orange-600 bg-orange-600 text-white"
                    : active
                    ? "border-orange-500 bg-orange-50 text-orange-700"
                    : "border-[#dfd7cb] bg-white text-slate-400"
                }`}
              >
                {done ? <Check className="h-4 w-4" /> : idx + 1}
              </div>
              <span
                className={`hidden sm:block text-xs font-semibold truncate ${
                  active || done ? "text-slate-900" : "text-slate-400"
                }`}
              >
                {step.label}
              </span>
              {idx < steps.length - 1 && (
                <div
                  className={`h-px flex-1 ${
                    done ? "bg-orange-400" : "bg-[#e7dfd4]"
                  }`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
