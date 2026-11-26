import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AWKUM CS Welcome & Farewell 2026",
    short_name: "AWKUM CS Party",
    description:
      "Registration and cryptographic QR entry pass system for the Department of Computer Science, AWKUM.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f5",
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
}
