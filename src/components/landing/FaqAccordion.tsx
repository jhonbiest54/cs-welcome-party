"use client";

import { SmoothFaqAccordion } from "@/components/ui/motion-kit";

export interface FaqItem {
  q: string;
  a: string;
}

export function FaqAccordion({ items }: { items: FaqItem[] }) {
  return (
    <SmoothFaqAccordion
      items={items.map((item, idx) => ({
        id: idx,
        question: item.q,
        answer: item.a,
      }))}
    />
  );
}
