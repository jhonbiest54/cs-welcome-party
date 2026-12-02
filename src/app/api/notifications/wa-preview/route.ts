import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { decodeHtmlEntitiesClean } from "@/lib/format/html-entities";

const FALLBACK_PUBLIC_REL = path.join(
  process.cwd(),
  "public",
  "images",
  "brand",
  "cr-whatsapp-group.jpg"
);

function parseAllowedInviteUrl(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === "chat.whatsapp.com" &&
      /^\/[A-Za-z0-9_-]{8,}$/.test(parsed.pathname)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function extractMeta(html: string, prop: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`,
    "i"
  );
  const m = html.match(re);
  if (m?.[1]) return m[1];
  const rev = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`,
    "i"
  );
  return html.match(rev)?.[1] ?? null;
}

async function fetchInviteMetadata(inviteUrl: URL): Promise<{
  title: string | null;
  imageUrl: string | null;
}> {
  try {
    const res = await fetch(inviteUrl.toString(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        Accept: "text/html",
      },
      signal: AbortSignal.timeout(2500),
      cache: "force-cache",
    });
    if (!res.ok) return { title: null, imageUrl: null };
    const html = await res.text();
    const rawTitle = extractMeta(html, "og:title");
    const rawImage = extractMeta(html, "og:image");
    const title = rawTitle ? decodeHtmlEntitiesClean(rawTitle) : null;
    // Ignore WhatsApp's generic placeholder logo so our custom CS Party group photo shines when no custom group icon exists
    const isGenericLogo =
      !rawImage ||
      /whatsapp\.com\/img|static\.whatsapp\.net\/rsrc|whatsapp_logo/i.test(
        rawImage
      );
    let safeImg: string | null = null;
    if (!isGenericLogo && rawImage) {
      try {
        const imgParsed = new URL(decodeHtmlEntitiesClean(rawImage));
        if (
          imgParsed.protocol === "https:" &&
          /(?:^|\.)whatsapp\.(?:net|com)$/i.test(imgParsed.hostname)
        ) {
          safeImg = imgParsed.toString();
        }
      } catch {
        safeImg = null;
      }
    }
    return { title, imageUrl: safeImg };
  } catch {
    return { title: null, imageUrl: null };
  }
}

export async function GET(request: NextRequest) {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr", "admin", "super_admin"],
    requireAdminAal2: false,
  });
  if (!session.ok) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const inviteUrl = parseAllowedInviteUrl(searchParams.get("url"));
  const mode = searchParams.get("mode") || "meta";

  if (mode === "avatar") {
    if (inviteUrl) {
      const meta = await fetchInviteMetadata(inviteUrl);
      if (meta.imageUrl) {
        try {
          const imgRes = await fetch(meta.imageUrl, {
            signal: AbortSignal.timeout(2500),
            cache: "force-cache",
          });
          const ct = imgRes.headers.get("content-type") ?? "";
          if (imgRes.ok && ct.startsWith("image/")) {
            const buf = await imgRes.arrayBuffer();
            return new NextResponse(buf, {
              status: 200,
              headers: {
                "Content-Type": ct,
                "Cache-Control": "public, max-age=3600",
              },
            });
          }
        } catch {
          // Fall back cleanly to saved CS Party Fee Collection group emblem
        }
      }
    }

    try {
      const fallbackBuf = await fs.readFile(FALLBACK_PUBLIC_REL);
      return new NextResponse(fallbackBuf, {
        status: 200,
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "public, max-age=86400",
        },
      });
    } catch {
      return new NextResponse(null, { status: 404 });
    }
  }

  if (!inviteUrl) {
    return NextResponse.json({
      title: "CS Party Fee Collection — CRs",
    });
  }

  const meta = await fetchInviteMetadata(inviteUrl);
  const cleanTitle =
    meta.title && !/^WhatsApp Group Invite$/i.test(meta.title)
      ? meta.title
      : "CS Party Fee Collection — CRs";

  return NextResponse.json(
    { title: cleanTitle },
    {
      headers: {
        "Cache-Control": "public, max-age=3600",
      },
    }
  );
}
