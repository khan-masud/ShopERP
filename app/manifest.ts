import type { MetadataRoute } from "next";
import { getSiteSettingsForDisplay } from "@/lib/server/site-settings";

export const dynamic = "force-dynamic";

function iconTypeByPath(pathname: string) {
  const lower = pathname.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".webp")) return "image/webp";
  if (/\.jpe?g$/.test(lower)) return "image/jpeg";
  return "image/x-icon";
}

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const settings = await getSiteSettingsForDisplay();
  const iconVersion = settings.updated_at ? new Date(settings.updated_at).getTime() : 1;
  const iconPath = settings.favicon_url || "/favicon.ico";
  const iconWithVersion = `${iconPath}${iconPath.includes("?") ? "&" : "?"}v=${iconVersion}`;

  return {
    name: settings.site_name,
    short_name: settings.short_name,
    description: settings.tagline || "Point of sale, stock and customer dues for shops.",
    start_url: "/pos",
    display: "standalone",
    background_color: "#f1f5f9",
    theme_color: settings.primary_color,
    icons: [
      {
        src: iconWithVersion,
        sizes: "48x48",
        type: iconTypeByPath(iconPath),
      },
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
