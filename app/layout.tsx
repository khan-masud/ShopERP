import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_Bengali } from "next/font/google";
import { AppProviders } from "@/components/providers/AppProviders";
import { getLanguage } from "@/lib/server/language";
import { getSiteSettingsForDisplay } from "@/lib/server/site-settings";
import "./globals.css";

/** Every page shows the shop's own name and settings, and scripts carry a nonce per request. */
export const dynamic = "force-dynamic";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const bengali = Noto_Sans_Bengali({
  variable: "--font-bengali",
  subsets: ["bengali"],
  // The browser fetches it when a page has Bangla letters.
  preload: false,
});

function iconTypeByPath(pathname: string) {
  const lower = pathname.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".webp")) return "image/webp";
  if (/\.jpe?g$/.test(lower)) return "image/jpeg";
  return "image/x-icon";
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettingsForDisplay();
  const iconPath = settings.favicon_url || "/favicon.ico";
  const iconVersion = settings.updated_at ? new Date(settings.updated_at).getTime() : 1;
  const iconWithVersion = `${iconPath}${iconPath.includes("?") ? "&" : "?"}v=${iconVersion}`;
  const iconType = iconTypeByPath(iconPath);

  return {
    title: {
      default: settings.site_name,
      template: `%s | ${settings.site_name}`,
    },
    description: settings.tagline || "Point of sale, stock and customer dues for shops.",
    icons: {
      icon: {
        url: iconWithVersion,
        type: iconType,
      },
      shortcut: {
        url: iconWithVersion,
        type: iconType,
      },
      apple: settings.logo_url || iconPath,
    },
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [settings, language] = await Promise.all([getSiteSettingsForDisplay(), getLanguage()]);

  return (
    <html
      lang={language}
      className={`${geistSans.variable} ${geistMono.variable} ${bengali.variable} h-full antialiased`}
      style={
        {
          "--shop-primary": settings.primary_color,
          "--shop-accent": settings.accent_color,
        } as React.CSSProperties
      }
      suppressHydrationWarning
    >
      <body
        className="min-h-full flex flex-col bg-slate-100 text-slate-900"
        data-shoperp-site-name={settings.site_name}
        data-shoperp-short-name={settings.short_name}
        data-shoperp-tagline={settings.tagline}
        data-shoperp-timezone={settings.timezone}
        data-shoperp-currency-symbol={settings.currency_symbol}
        data-shoperp-date-format={settings.date_format}
        data-shoperp-phone-number={settings.phone_number ?? undefined}
        data-shoperp-address={settings.address ?? undefined}
        data-shoperp-logo-url={settings.logo_url ?? undefined}
        data-shoperp-favicon-url={settings.favicon_url ?? undefined}
        data-shoperp-receipt-footer={settings.receipt_footer ?? undefined}
        data-shoperp-vat-percent={settings.vat_percent}
        data-shoperp-vat-mode={settings.vat_mode}
        data-shoperp-pos-rounding={settings.is_pos_rounding_enabled}
      >
        <div className="flex min-h-full flex-col">
          <AppProviders language={language}>{children}</AppProviders>
        </div>
      </body>
    </html>
  );
}
