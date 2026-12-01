"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

export function LoadMoreControls({
  totalItems,
  visibleCount,
  step = 8,
  onLoadMore,
  onShowAll,
}: {
  totalItems: number;
  visibleCount: number;
  step?: number;
  onLoadMore: () => void;
  onShowAll?: () => void;
}) {
  if (totalItems === 0) return null;

  const shown = Math.min(visibleCount, totalItems);
  const remaining = Math.max(0, totalItems - shown);
  if (remaining === 0) {
    return (
      <p className="pt-2.5 border-t border-[#ede4d8] text-center text-[11px] font-medium text-slate-400 tabular-nums">
        Showing all {totalItems}
      </p>
    );
  }

  const nextBatch = Math.min(step, remaining);

  return (
    <div className="pt-3 border-t border-[#ede4d8] flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
      <p className="text-slate-500 font-medium tabular-nums">
        Showing <strong className="text-slate-800">{shown}</strong> of{" "}
        <strong className="text-slate-800">{totalItems}</strong>
      </p>
      <div className="flex items-center gap-2 w-full sm:w-auto">
        <button
          type="button"
          onClick={onLoadMore}
          className="min-h-[38px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3.5 font-bold text-white shadow-2xs transition-colors cursor-pointer"
        >
          <ChevronDown className="h-3.5 w-3.5" />
          Load {nextBatch} More
        </button>
        {onShowAll && remaining > nextBatch && (
          <button
            type="button"
            onClick={onShowAll}
            className="min-h-[38px] inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-300 px-3 font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            All ({totalItems})
          </button>
        )}
      </div>
    </div>
  );
}

export function PaginationControls({
  totalItems,
  page,
  pageSize = 20,
  onPageChange,
}: {
  totalItems: number;
  page: number;
  pageSize?: number;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pages: Array<number | "ellipsis"> = [];
  if (totalPages <= 5) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (safePage > 3) pages.push("ellipsis");
    const winStart = Math.max(2, safePage - 1);
    const winEnd = Math.min(totalPages - 1, safePage + 1);
    for (let i = winStart; i <= winEnd; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push("ellipsis");
    pages.push(totalPages);
  }

  return (
    <div className="pt-3 border-t border-[#ede4d8] flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
      <p className="text-slate-500 font-medium tabular-nums">
        Showing <strong className="text-slate-800">{start}–{end}</strong> of{" "}
        <strong className="text-slate-800">{totalItems}</strong>
      </p>
      <div className="flex items-center gap-1 flex-wrap justify-center">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Previous page"
          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white px-2 text-slate-700 hover:border-orange-300 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        {pages.map((p, idx) =>
          p === "ellipsis" ? (
            <span
              key={`el-${idx}`}
              className="px-1.5 text-slate-400 select-none"
            >
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              aria-current={p === safePage ? "page" : undefined}
              className={`min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg px-2.5 font-mono-code font-bold transition-colors cursor-pointer ${
                p === safePage
                  ? "bg-orange-600 text-white shadow-2xs"
                  : "border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Next page"
          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white px-2 text-slate-700 hover:border-orange-300 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
