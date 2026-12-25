import type { RowDataPacket } from "mysql2/promise";
import { cache } from "react";
import type { Language } from "@/lib/i18n/language";
import type { VatMode } from "@/lib/pricing";
import { isValidTimeZone } from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";

export type SiteDateFormat = "DD-MM-YYYY" | "MM-DD-YYYY" | "YYYY-MM-DD";

interface SiteSettingsRow extends RowDataPacket {
  site_name: string;
  short_name: string;
  tagline: string | null;
  timezone: string;
  currency_symbol: string;
  date_format: SiteDateFormat;
  phone_number: string | null;
  address: string | null;
  logo_url: string | null;
  favicon_url: string | null;
  receipt_footer: string | null;
  primary_color: string;
  accent_color: string;
  low_stock_threshold: number;
  vat_percent: string;
  vat_mode: VatMode;
  staff_max_discount_percent: string;
  is_pos_rounding_enabled: number;
  is_shift_required: number;
  language: Language;
  maintenance_mode: number;
  updated_at: Date | null;
}

export type SiteSettingsProfile = {
  site_name: string;
  short_name: string;
  tagline: string;
  timezone: string;
  currency_symbol: string;
  date_format: SiteDateFormat;
  phone_number: string | null;
  address: string | null;
  logo_url: string | null;
  favicon_url: string | null;
  receipt_footer: string | null;
  primary_color: string;
  accent_color: string;
  low_stock_threshold: number;
  vat_percent: number;
  vat_mode: VatMode;
  staff_max_discount_percent: number;
  is_pos_rounding_enabled: boolean;
  /** People have to open a shift before they can take money. */
  is_shift_required: boolean;
  /** For people who did not choose a language themselves. */
  language: Language;
  maintenance_mode: boolean;
  updated_at: Date | null;
}

export type SiteBranding = {
  site_name: string;
  short_name: string;
  tagline: string;
};

const fallbackSettings: SiteSettingsProfile = {
  site_name: "ShopERP",
  short_name: "ShopERP",
  tagline: "Super Shop Control Panel",
  timezone: "Asia/Dhaka",
  currency_symbol: "৳",
  date_format: "DD-MM-YYYY",
  phone_number: null,
  address: null,
  logo_url: null,
  favicon_url: null,
  receipt_footer: null,
  primary_color: "#0f172a",
  accent_color: "#2563eb",
  low_stock_threshold: 10,
  vat_percent: 0,
  vat_mode: "inclusive",
  staff_max_discount_percent: 100,
  is_pos_rounding_enabled: false,
  is_shift_required: false,
  language: "en",
  maintenance_mode: false,
  updated_at: null,
};

function normalizeText(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function getSiteSettingsProfile(): Promise<SiteSettingsProfile> {
  const rows = await dbQuery<SiteSettingsRow[]>(
    `SELECT
       site_name,
       short_name,
       tagline,
       timezone,
       currency_symbol,
       date_format,
       support_phone AS phone_number,
       address,
       logo_url,
       favicon_url,
       receipt_footer,
       primary_color,
       accent_color,
       low_stock_threshold,
       vat_percent,
       vat_mode,
       staff_max_discount_percent,
       is_pos_rounding_enabled,
       is_shift_required,
       language,
       maintenance_mode,
       updated_at
     FROM site_settings
     WHERE id = 1
     LIMIT 1`,
  );

  const row = rows[0];

  if (!row) {
    return fallbackSettings;
  }

  return {
    site_name: normalizeText(row.site_name) ?? fallbackSettings.site_name,
    short_name: normalizeText(row.short_name) ?? fallbackSettings.short_name,
    tagline: normalizeText(row.tagline) ?? fallbackSettings.tagline,
    timezone: isValidTimeZone(row.timezone) ? row.timezone : fallbackSettings.timezone,
    currency_symbol: normalizeText(row.currency_symbol) ?? fallbackSettings.currency_symbol,
    date_format: row.date_format ?? fallbackSettings.date_format,
    phone_number: normalizeText(row.phone_number),
    address: normalizeText(row.address),
    logo_url: normalizeText(row.logo_url),
    favicon_url: normalizeText(row.favicon_url),
    receipt_footer: normalizeText(row.receipt_footer),
    primary_color: normalizeText(row.primary_color) ?? fallbackSettings.primary_color,
    accent_color: normalizeText(row.accent_color) ?? fallbackSettings.accent_color,
    low_stock_threshold: Number(row.low_stock_threshold),
    vat_percent: Number(row.vat_percent),
    vat_mode: row.vat_mode,
    staff_max_discount_percent: Number(row.staff_max_discount_percent),
    is_pos_rounding_enabled: row.is_pos_rounding_enabled === 1,
    is_shift_required: row.is_shift_required === 1,
    language: row.language,
    maintenance_mode: row.maintenance_mode === 1,
    updated_at: row.updated_at ?? null,
  };
}

/**
 * Settings for page titles, icons and colours. Those must not take a page down, so
 * this falls back to the defaults when the database cannot be reached, for example
 * while the app is being built.
 */
export const getSiteSettingsForDisplay = cache(async (): Promise<SiteSettingsProfile> => {
  try {
    const settings = await getSiteSettingsProfile();
    // Client components also render on the server and read the settings from here.
    globalThis.__SHOPERP_SITE_SETTINGS = settings;
    return settings;
  } catch (error) {
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      console.error("Site settings are not available, so defaults are shown.", error);
    }

    return fallbackSettings;
  }
});

export async function getShopTimeZone() {
  return (await getSiteSettingsProfile()).timezone;
}

export async function getSiteBranding(): Promise<SiteBranding> {
  const settings = await getSiteSettingsForDisplay();

  return {
    site_name: settings.site_name,
    short_name: settings.short_name,
    tagline: settings.tagline,
  };
}
