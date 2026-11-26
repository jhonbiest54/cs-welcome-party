import { NextResponse } from "next/server";

export function GET() {
  const manifest = {
    name: "AWKUM CS Gate Scanner",
    short_name: "CS Scanner",
    description:
      "Dedicated Gate Check-In Scanner for AWKUM CS Welcome & Farewell Party 2026.",
    start_url: "/scanner",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a0f1c",
    theme_color: "#ea580c",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };

  return NextResponse.json(manifest, {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
