"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, Expand, X } from "lucide-react";

export interface GalleryPhoto {
  id: string;
  src: string;
  alt: string;
  title: string;
  subtitle: string;
}

export function GalleryLightbox({ photos }: { photos: GalleryPhoto[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const close = () => setActiveIndex(null);
  const prev = () =>
    setActiveIndex((i) =>
      i === null ? null : (i - 1 + photos.length) % photos.length
    );
  const next = () =>
    setActiveIndex((i) => (i === null ? null : (i + 1) % photos.length));

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {photos.map((photo, idx) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setActiveIndex(idx)}
            className="card-interactive group relative aspect-[4/3] w-full overflow-hidden rounded-3xl bg-white text-left cursor-pointer focus-visible:outline-orange-600"
          >
            <Image
              src={photo.src}
              alt={photo.alt}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />
            <span
              aria-hidden="true"
              className="absolute top-3 right-3 h-10 w-10 rounded-full border border-white/25 bg-slate-950/60 backdrop-blur-md flex items-center justify-center text-white opacity-90 group-hover:border-orange-400 group-hover:text-orange-300 transition-colors"
            >
              <Expand className="h-4 w-4" />
            </span>
            <div className="absolute bottom-3.5 left-4 right-4">
              <p className="text-sm font-bold text-white">{photo.title}</p>
              <p className="text-xs text-slate-300 mt-0.5">{photo.subtitle}</p>
            </div>
          </button>
        ))}
      </div>

      {activeIndex !== null && photos[activeIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={photos[activeIndex].title}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
            if (dx > 45) prev();
            else if (dx < -45) next();
            touchStartX.current = null;
          }}
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col justify-between p-4 sm:p-6"
        >
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono-code text-xs text-emerald-300">
              {activeIndex + 1} / {photos.length} · Swipe or use arrow keys
            </span>
            <button
              type="button"
              onClick={close}
              aria-label="Close gallery lightbox"
              className="h-11 w-11 rounded-xl border border-slate-700 bg-[#0b1220] text-white hover:border-emerald-400 flex items-center justify-center cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative flex-1 my-4 flex items-center justify-center">
            <div className="relative h-full max-h-[72dvh] w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-800 bg-[#060a13]">
              <Image
                key={photos[activeIndex].id}
                src={photos[activeIndex].src}
                alt={photos[activeIndex].alt}
                fill
                sizes="100vw"
                className="object-contain"
              />
            </div>
          </div>

          <div className="mx-auto w-full max-w-5xl flex items-center justify-between gap-4">
            <div>
              <p className="text-sm sm:text-base font-bold text-white">
                {photos[activeIndex].title}
              </p>
              <p className="text-xs text-slate-400">
                {photos[activeIndex].subtitle}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={prev}
                aria-label="Previous photo"
                className="h-11 w-11 rounded-xl border border-slate-700 bg-[#0b1220] text-white hover:border-emerald-400 flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next photo"
                className="h-11 w-11 rounded-xl border border-slate-700 bg-[#0b1220] text-white hover:border-emerald-400 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
