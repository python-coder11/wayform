import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Wayform",
    short_name: "Wayform",
    description: "Plan personalized outdoor routes.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f7f0",
    theme_color: "#17291f",
    icons: [
      { src: "/wayform-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/wayform-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/wayform-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
