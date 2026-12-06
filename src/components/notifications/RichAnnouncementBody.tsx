"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, Phone } from "lucide-react";
import { decodeHtmlEntitiesClean } from "@/lib/format/html-entities";

const WA_GROUP_RE =
  /https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+(?:\?[^\s)]*)?/gi;

/**
 * Extracts unique WhatsApp group invite URLs from raw announcement text.
 */
export function extractWhatsappGroupLinks(raw: string): string[] {
  const matches = raw.match(WA_GROUP_RE) ?? [];
  return Array.from(new Set(matches));
}

/**
 * Removes raw WhatsApp group invite URLs (or markdown links pointing to one)
 * so the clean "Join Group" card renders below instead of exposing raw invite URLs.
 */
function stripWhatsappGroupUrls(raw: string): string {
  return raw
    .replace(
      /\[[^\]]*\]\(https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+(?:\?[^\s)]*)?\)/gi,
      ""
    )
    .replace(WA_GROUP_RE, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function renderInlineFormatting(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe =
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(https?:\/\/[^\s<>"')]+)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }

    const mdLabel = match[1];
    const mdHref = match[2];
    const boldToken = match[3];
    const italicToken = match[4];
    const rawUrl = match[5];

    if (mdLabel && mdHref) {
      nodes.push(
        <a
          key={`${keyPrefix}-ml-${partIdx++}`}
          href={mdHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="font-semibold text-orange-700 underline decoration-orange-300 hover:text-orange-600 break-words inline-flex items-center gap-0.5"
        >
          {mdLabel}
          <ExternalLink className="h-3 w-3 inline shrink-0" />
        </a>
      );
    } else if (boldToken) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${partIdx++}`}
          className="font-bold text-slate-900"
        >
          {renderInlineFormatting(
            boldToken.slice(2, -2),
            `${keyPrefix}-bi-${partIdx}`
          )}
        </strong>
      );
    } else if (italicToken) {
      nodes.push(
        <em key={`${keyPrefix}-i-${partIdx++}`} className="italic">
          {italicToken.slice(1, -1)}
        </em>
      );
    } else if (rawUrl) {
      const cleanUrl = rawUrl.replace(/[.,!?;:]+$/, "");
      const trailingPunct = rawUrl.slice(cleanUrl.length);
      nodes.push(
        <a
          key={`${keyPrefix}-u-${partIdx++}`}
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="font-semibold text-orange-700 underline decoration-orange-300 hover:text-orange-600 break-all"
        >
          {cleanUrl}
        </a>
      );
      if (trailingPunct) nodes.push(trailingPunct);
    }

    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

function WhatsappGroupEmbedCard({
  url,
  idx,
  total,
}: {
  url: string;
  idx: number;
  total: number;
}) {
  const [groupTitle, setGroupTitle] = useState("CS Party Fee Collection — CRs");

  useEffect(() => {
    let active = true;
    fetch(`/api/notifications/wa-preview?mode=meta&url=${encodeURIComponent(url)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { title?: string } | null) => {
        if (active && data?.title) {
          setGroupTitle(decodeHtmlEntitiesClean(data.title));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/90 p-2.5 sm:p-3 flex items-center justify-between gap-2.5 sm:gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div className="relative h-10 w-10 sm:h-11 sm:w-11 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/notifications/wa-preview?mode=avatar&url=${encodeURIComponent(url)}`}
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.dataset.fallback) {
                img.dataset.fallback = "1";
                img.src = "/images/brand/cr-whatsapp-group.jpg";
              }
            }}
            alt={groupTitle}
            className="h-full w-full rounded-full object-cover border border-emerald-200 bg-white shadow-2xs"
          />
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-[#25D366] text-white ring-2 ring-white inline-flex items-center justify-center shadow-xs"
          >
            <Phone className="h-2.5 w-2.5 fill-white stroke-white" />
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold text-emerald-950 truncate">
            {groupTitle}
            {total > 1 ? ` #${idx + 1}` : ""}
          </p>
          <p className="text-[11px] text-emerald-800 truncate">
            Tap to join group updates
          </p>
        </div>
      </div>

      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] px-3 sm:px-3.5 text-[11px] sm:text-xs font-bold text-white whitespace-nowrap shadow-xs transition-colors shrink-0"
      >
        <Phone className="h-3.5 w-3.5 fill-white stroke-white shrink-0" />
        Join Group
      </a>
    </div>
  );
}

export function RichAnnouncementBody({
  message,
  fullMessage,
  compact = false,
}: {
  message: string;
  fullMessage?: string;
  compact?: boolean;
}) {
  const sourceForLinks = fullMessage ?? message;
  const whatsappLinks = extractWhatsappGroupLinks(sourceForLinks);
  const cleanedText = stripWhatsappGroupUrls(message);
  const lines = cleanedText ? cleanedText.split(/\r?\n/) : [];

  return (
    <div className="space-y-3 min-w-0 max-w-full">
      {lines.length > 0 && (
        <div
          className={`${
            compact ? "text-xs sm:text-[13px]" : "text-xs sm:text-sm"
          } text-slate-700 leading-relaxed space-y-2 break-words min-w-0`}
        >
          {lines.map((line, idx) => {
            const trimmed = line.trim();
            if (!trimmed) {
              return <div key={`sp-${idx}`} className="h-2" />;
            }
            if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
              const heading = trimmed.replace(/^#{1,3}\s+/, "");
              return (
                <p
                  key={`hd-${idx}`}
                  className="font-extrabold text-slate-900 pt-1.5 pb-0.5 break-words"
                >
                  {renderInlineFormatting(heading, `hd-${idx}`)}
                </p>
              );
            }
            if (/^[-*•]\s+/.test(trimmed)) {
              const itemText = trimmed.replace(/^[-*•]\s+/, "");
              return (
                <div key={`li-${idx}`} className="flex items-start gap-2 pl-1 min-w-0">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-orange-500 shrink-0" />
                  <span className="min-w-0 flex-1 break-words">
                    {renderInlineFormatting(itemText, `li-${idx}`)}
                  </span>
                </div>
              );
            }
            return (
              <p key={`p-${idx}`} className="break-words">
                {renderInlineFormatting(line, `p-${idx}`)}
              </p>
            );
          })}
        </div>
      )}

      {whatsappLinks.length > 0 && (
        <div className="space-y-2 pt-0.5 min-w-0 max-w-full">
          {whatsappLinks.map((waUrl, idx) => (
            <WhatsappGroupEmbedCard
              key={waUrl}
              url={waUrl}
              idx={idx}
              total={whatsappLinks.length}
            />
          ))}
        </div>
      )}
    </div>
  );
}
