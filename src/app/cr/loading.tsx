import { Skeleton } from "@/components/ui";

export default function CrLoading() {
  return (
    <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid p-4">
      <div className="mx-auto max-w-2xl space-y-5 pt-4 animate-pulse">
        <div className="grid grid-cols-3 gap-2.5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-2xl border border-[#e7dfd4] bg-white p-4 space-y-2"
            >
              <Skeleton className="h-3 w-16 rounded" />
              <Skeleton className="h-7 w-20 rounded-lg" />
            </div>
          ))}
        </div>
        <Skeleton className="h-12 w-full rounded-2xl" />
        <div className="rounded-3xl border border-[#e7dfd4] bg-white p-6 space-y-4">
          <Skeleton className="h-6 w-48 rounded-lg" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
