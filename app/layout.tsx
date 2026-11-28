import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque/wght.css";
import "@fontsource-variable/instrument-sans";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Wayform — Make it your route",
  description: "Plan real running, walking, hiking and cycling routes around the way you want to move.",
  applicationName: "Wayform",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#17291f" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
