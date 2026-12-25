import type { VatMode } from "@/lib/pricing";

export type SiteDateFormat = "DD-MM-YYYY" | "MM-DD-YYYY" | "YYYY-MM-DD";

export type RuntimeSiteSettings = {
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
  vat_percent: number;
  vat_mode: VatMode;
  is_pos_rounding_enabled: boolean;
};

const defaultRuntimeSiteSettings: RuntimeSiteSettings = {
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
  vat_percent: 0,
  vat_mode: "inclusive",
  is_pos_rounding_enabled: false,
};

function normalizeRuntimeSiteSettings(value: unknown): RuntimeSiteSettings {
  if (!value || typeof value !== "object") {
    return defaultRuntimeSiteSettings;
  }

  const candidate = value as Partial<RuntimeSiteSettings>;

  return {
    site_name: (candidate.site_name || defaultRuntimeSiteSettings.site_name).trim(),
    short_name: (candidate.short_name || defaultRuntimeSiteSettings.short_name).trim(),
    tagline: (candidate.tagline || defaultRuntimeSiteSettings.tagline).trim(),
    timezone: (candidate.timezone || defaultRuntimeSiteSettings.timezone).trim(),
    currency_symbol: (candidate.currency_symbol || defaultRuntimeSiteSettings.currency_symbol).trim(),
    date_format:
      candidate.date_format === "MM-DD-YYYY" || candidate.date_format === "YYYY-MM-DD"
        ? candidate.date_format
        : "DD-MM-YYYY",
    phone_number: candidate.phone_number?.trim() || null,
    address: candidate.address?.trim() || null,
    logo_url: candidate.logo_url?.trim() || null,
    favicon_url: candidate.favicon_url?.trim() || null,
    receipt_footer: candidate.receipt_footer?.trim() || null,
    vat_percent: Number(candidate.vat_percent) || 0,
    vat_mode: candidate.vat_mode === "exclusive" ? "exclusive" : "inclusive",
    is_pos_rounding_enabled: Boolean(candidate.is_pos_rounding_enabled),
  };
}

function readRuntimeSettingsFromDataset() {
  if (typeof document === "undefined") {
    return null;
  }

  const dataset = document.body?.dataset;
  if (!dataset) {
    return null;
  }

  const siteName = dataset.shoperpSiteName?.trim();
  if (!siteName) {
    return null;
  }

  return {
    site_name: siteName,
    short_name: dataset.shoperpShortName,
    tagline: dataset.shoperpTagline,
    timezone: dataset.shoperpTimezone,
    currency_symbol: dataset.shoperpCurrencySymbol,
    date_format: dataset.shoperpDateFormat as SiteDateFormat | undefined,
    phone_number: dataset.shoperpPhoneNumber ?? null,
    address: dataset.shoperpAddress ?? null,
    logo_url: dataset.shoperpLogoUrl ?? null,
    favicon_url: dataset.shoperpFaviconUrl ?? null,
    receipt_footer: dataset.shoperpReceiptFooter ?? null,
    vat_percent: Number(dataset.shoperpVatPercent),
    vat_mode: dataset.shoperpVatMode as VatMode | undefined,
    is_pos_rounding_enabled: dataset.shoperpPosRounding === "true",
  } satisfies Partial<RuntimeSiteSettings>;
}

export function getRuntimeSiteSettings(): RuntimeSiteSettings {
  const fromDataset = readRuntimeSettingsFromDataset();
  if (fromDataset) {
    return normalizeRuntimeSiteSettings(fromDataset);
  }

  return normalizeRuntimeSiteSettings(globalThis.__SHOPERP_SITE_SETTINGS);
}

function toDate(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
}

function formatByPattern(day: string, month: string, year: string, format: SiteDateFormat) {
  if (format === "MM-DD-YYYY") {
    return `${month}-${day}-${year}`;
  }

  if (format === "YYYY-MM-DD") {
    return `${year}-${month}-${day}`;
  }

  return `${day}-${month}-${year}`;
}

function getDateParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const bag = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    day: bag.day ?? "00",
    month: bag.month ?? "00",
    year: bag.year ?? "0000",
    hour: bag.hour ?? "00",
    minute: bag.minute ?? "00",
  };
}

type FormatSettings = Pick<RuntimeSiteSettings, "timezone" | "currency_symbol" | "date_format">;

/**
 * In the browser the settings come from the page. Code that runs on the server must
 * pass them in, because there is no page to read them from.
 */
export function formatTaka(
  value: number | string,
  settings: FormatSettings = getRuntimeSiteSettings(),
) {
  const numeric = typeof value === "string" ? Number(value) : value;

  return `${settings.currency_symbol}${new Intl.NumberFormat("en-BD", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(numeric) ? numeric : 0)}`;
}

export function formatDate(
  value: string | Date,
  settings: FormatSettings = getRuntimeSiteSettings(),
) {
  // A plain calendar date is the same everywhere, so it must not be moved to a time zone.
  const plainDate = typeof value === "string" ? value.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (plainDate) {
    return formatByPattern(plainDate[3], plainDate[2], plainDate[1], settings.date_format);
  }

  const date = toDate(value);
  if (!date) {
    return "-";
  }

  const parts = getDateParts(date, settings.timezone);
  return formatByPattern(parts.day, parts.month, parts.year, settings.date_format);
}

export function formatDateTime(
  value: string | Date,
  settings: FormatSettings = getRuntimeSiteSettings(),
) {
  const date = toDate(value);
  if (!date) {
    return "-";
  }

  const parts = getDateParts(date, settings.timezone);
  const dateText = formatByPattern(parts.day, parts.month, parts.year, settings.date_format);

  return `${dateText} ${parts.hour}:${parts.minute}`;
}

/** The calendar date in the shop, as YYYY-MM-DD, whatever the device's clock is set to. */
export function shopDateKey(date: Date = new Date(), timezone = getRuntimeSiteSettings().timezone) {
  const parts = getDateParts(date, timezone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

declare global {
  var __SHOPERP_SITE_SETTINGS: Partial<RuntimeSiteSettings> | undefined;
}
