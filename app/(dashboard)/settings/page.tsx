"use client";

import Image from "next/image";
import { useMemo, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  Building2,
  Globe,
  Image as ImageIcon,
  Save,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { VatMode } from "@/lib/pricing";
import type { Language } from "@/lib/i18n/language";
import { formatDateTime } from "@/lib/utils";

type DateFormat = "DD-MM-YYYY" | "MM-DD-YYYY" | "YYYY-MM-DD";
type AssetKind = "logo" | "favicon";

type SiteSettings = {
  site_name: string;
  short_name: string;
  tagline: string;
  timezone: string;
  currency_symbol: string;
  date_format: DateFormat;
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
  is_shift_required: boolean;
  language: Language;
  maintenance_mode: boolean;
  updated_at: string | null;
};

type SettingsResponse = {
  settings: SiteSettings;
};

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

const defaultSettings: SiteSettings = {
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

async function fetchSettings() {
  const res = await fetch("/api/settings", { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<SettingsResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to load shop settings");
  }
  return payload.data;
}

async function uploadAsset(kind: AssetKind, file: File) {
  const formData = new FormData();
  formData.append("kind", kind);
  formData.append("file", file);

  const res = await fetch("/api/settings/upload", {
    method: "POST",
    body: formData,
  });

  const payload = (await res.json()) as ApiSuccess<{ kind: AssetKind; url: string }> | ApiErrorPayload;
  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to upload file");
  }
  return payload.data.url;
}

function toInputValue(value: string | null) {
  return value ?? "";
}

export default function ShopSettingsPage() {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["site-settings"],
    queryFn: fetchSettings,
  });

  const [draft, setDraft] = useState<SiteSettings | null>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingFavicon, setIsUploadingFavicon] = useState(false);

  const savedSettings = data?.settings ?? defaultSettings;
  const currentSettings = draft ?? savedSettings;

  const hasChanges = useMemo(() => {
    return JSON.stringify(currentSettings) !== JSON.stringify(savedSettings);
  }, [currentSettings, savedSettings]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(currentSettings),
      });

      const payload = (await res.json()) as ApiSuccess<SettingsResponse> | ApiErrorPayload;
      if (!res.ok || !payload.success) {
        throw new Error((payload as ApiErrorPayload).message ?? "Failed to update shop settings");
      }
      return payload.data;
    },
    onSuccess: async (updatedData) => {
      queryClient.setQueryData(["site-settings"], updatedData);
      setDraft(updatedData.settings);
      toast.success(t("Shop settings updated successfully"));
      await queryClient.invalidateQueries({ queryKey: ["site-settings"] });
      router.refresh();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function setField<K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) {
    setDraft((prev) => ({
      ...(prev ?? savedSettings),
      [key]: value,
    }));
  }

  async function handleAssetUpload(kind: AssetKind, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (kind === "logo") setIsUploadingLogo(true);
    else setIsUploadingFavicon(true);

    try {
      const uploadedUrl = await uploadAsset(kind, file);
      if (kind === "logo") setField("logo_url", uploadedUrl);
      else setField("favicon_url", uploadedUrl);
      toast.success(t("{value} uploaded", { value: kind === "logo" ? t("Logo") : t("Favicon") }));
    } catch (error) {
      toast.error(error instanceof Error ? t(error.message) : t("Upload failed"));
    } finally {
      if (kind === "logo") setIsUploadingLogo(false);
      else setIsUploadingFavicon(false);
    }
  }

  return (
    <div className="space-y-6">
      {isLoading ? (
        <Card className="p-8 text-center text-xs text-slate-400">{t("Loading settings...")}</Card>
      ) : isError ? (
        <Card className="p-8 text-center text-xs text-rose-600">
          {t("Failed to load settings. Administrator permissions required.")}
        </Card>
      ) : (
        <>
          {/* Shop Profile & Identity */}
          <Card className="p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Building2 size={16} className="text-slate-500" />
                  {t("Store Identity")}
                </h3>
                <p className="text-xs text-slate-500">
                  {t("Primary branding displayed across printed receipts and header navigation")}
                </p>
              </div>
              {currentSettings.updated_at ? (
                <Badge variant="slate">
                  {t("Updated {date}", { date: formatDateTime(currentSettings.updated_at) })}
                </Badge>
              ) : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="settings-full-store-name" className="block text-xs font-medium text-slate-700">{t("Full Store Name *")}</label>
                <input
                  id="settings-full-store-name"
                  type="text"
                  value={currentSettings.site_name}
                  onChange={(e) => setField("site_name", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="settings-short-name-code" className="block text-xs font-medium text-slate-700">{t("Short Name / Code")}</label>
                <input
                  id="settings-short-name-code"
                  type="text"
                  value={currentSettings.short_name}
                  onChange={(e) => setField("short_name", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="settings-tagline-subtitle" className="block text-xs font-medium text-slate-700">{t("Tagline / Subtitle")}</label>
                <input
                  id="settings-tagline-subtitle"
                  type="text"
                  value={currentSettings.tagline}
                  onChange={(e) => setField("tagline", e.target.value)}
                  placeholder={t("e.g. Modern Retail Superstore")}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </Card>

          {/* Logo & Favicon Media */}
          <Card className="p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <ImageIcon size={16} className="text-slate-500" />
                {t("Branding Assets")}
              </h3>
              <p className="text-xs text-slate-500">
                {t("PNG, JPG or WEBP pictures for the header and receipts")}
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {/* Logo Upload Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">{t("Brand Logo")}</span>
                  {currentSettings.logo_url ? (
                    <button
                      type="button"
                      onClick={() => setField("logo_url", null)}
                      className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 size={12} /> {t("Remove")}
                    </button>
                  ) : null}
                </div>

                {currentSettings.logo_url ? (
                  <div className="h-16 w-full rounded-lg border border-slate-200 bg-white flex items-center justify-center p-2">
                    <Image
                      src={currentSettings.logo_url}
                      alt={t("Logo")}
                      width={160}
                      height={48}
                      className="max-h-full max-w-full object-contain"
                      unoptimized
                    />
                  </div>
                ) : (
                  <div className="h-16 w-full rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-xs text-slate-400">
                    {t("No logo uploaded")}
                  </div>
                )}

                <label className="block">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleAssetUpload("logo", e)}
                    disabled={isUploadingLogo}
                    className="block w-full cursor-pointer text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-primary file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-primary-hover"
                  />
                </label>
              </div>

              {/* Favicon Upload Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">{t("Browser Favicon")}</span>
                  {currentSettings.favicon_url ? (
                    <button
                      type="button"
                      onClick={() => setField("favicon_url", null)}
                      className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 size={12} /> {t("Remove")}
                    </button>
                  ) : null}
                </div>

                {currentSettings.favicon_url ? (
                  <div className="h-16 w-full rounded-lg border border-slate-200 bg-white flex items-center justify-center p-2">
                    <Image
                      src={currentSettings.favicon_url}
                      alt={t("Favicon")}
                      width={32}
                      height={32}
                      className="h-8 w-8 object-contain"
                      unoptimized
                    />
                  </div>
                ) : (
                  <div className="h-16 w-full rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-xs text-slate-400">
                    {t("No favicon uploaded")}
                  </div>
                )}

                <label className="block">
                  <input
                    type="file"
                    accept="image/png,image/x-icon,.ico"
                    onChange={(e) => handleAssetUpload("favicon", e)}
                    disabled={isUploadingFavicon}
                    className="block w-full cursor-pointer text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-primary file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-primary-hover"
                  />
                </label>
              </div>
            </div>
          </Card>

          {/* Regional & Financial Formatting */}
          <Card className="p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Globe size={16} className="text-slate-500" />
                {t("Regional & Contact Details")}
              </h3>
              <p className="text-xs text-slate-500">
                {t("Currency symbols, timezone offsets, and invoice contact lines")}
              </p>
            </div>

            <datalist id="settings-timezones">
              {Intl.supportedValuesOf("timeZone").map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>

            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label htmlFor="settings-currency-symbol" className="block text-xs font-medium text-slate-700">{t("Currency Symbol")}</label>
                <input
                  id="settings-currency-symbol"
                  type="text"
                  value={currentSettings.currency_symbol}
                  onChange={(e) => setField("currency_symbol", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 font-bold focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="settings-date-format" className="block text-xs font-medium text-slate-700">{t("Date Format")}</label>
                <select
                  id="settings-date-format"
                  value={currentSettings.date_format}
                  onChange={(e) => setField("date_format", e.target.value as DateFormat)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="DD-MM-YYYY">DD-MM-YYYY (21-08-2026)</option>
                  <option value="MM-DD-YYYY">MM-DD-YYYY (08-21-2026)</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD (2026-08-21)</option>
                </select>
              </div>

              <div>
                <label htmlFor="settings-language" className="block text-xs font-medium text-slate-700">{t("Language")}</label>
                <select
                  id="settings-language"
                  value={currentSettings.language}
                  onChange={(e) => setField("language", e.target.value as Language)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="en">English</option>
                  <option value="bn">বাংলা</option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500">{t("Each person can change it for themselves at the top of the page")}</p>
              </div>

              <div>
                <label htmlFor="settings-timezone" className="block text-xs font-medium text-slate-700">{t("Timezone")}</label>
                <input
                  id="settings-timezone"
                  type="text"
                  list="settings-timezones"
                  value={currentSettings.timezone}
                  onChange={(e) => setField("timezone", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="settings-official-phone-number" className="block text-xs font-medium text-slate-700">{t("Official Phone Number")}</label>
                <input
                  id="settings-official-phone-number"
                  type="text"
                  value={toInputValue(currentSettings.phone_number)}
                  onChange={(e) => setField("phone_number", e.target.value || null)}
                  placeholder="+8801XXXXXXXXX"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="settings-store-physical-address" className="block text-xs font-medium text-slate-700">{t("Store Physical Address")}</label>
                <input
                  id="settings-store-physical-address"
                  type="text"
                  value={toInputValue(currentSettings.address)}
                  onChange={(e) => setField("address", e.target.value || null)}
                  placeholder={t("e.g. House 12, Road 4, Banani, Dhaka")}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>
          </Card>

          {/* Selling rules */}
          <Card className="p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">{t("Selling, VAT and Receipts")}</h3>
              <p className="text-xs text-slate-500">{t("These apply to new sales. Earlier sales keep their VAT")}</p>
            </div>

            <div className="grid gap-4 md:grid-cols-4">
              <div>
                <label htmlFor="settings-vat" className="block text-xs font-medium text-slate-700">{t("VAT (%)")}</label>
                <input
                  id="settings-vat"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={currentSettings.vat_percent}
                  onChange={(e) => setField("vat_percent", Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="settings-vat-calculation" className="block text-xs font-medium text-slate-700">{t("VAT Calculation")}</label>
                <select
                  id="settings-vat-calculation"
                  value={currentSettings.vat_mode}
                  onChange={(e) => setField("vat_mode", e.target.value as VatMode)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  <option value="inclusive">{t("Prices already include VAT")}</option>
                  <option value="exclusive">{t("Add VAT to the bill")}</option>
                </select>
              </div>

              <div>
                <label htmlFor="settings-highest-staff-discount" className="block text-xs font-medium text-slate-700">{t("Highest Staff Discount (%)")}</label>
                <input
                  id="settings-highest-staff-discount"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={currentSettings.staff_max_discount_percent}
                  onChange={(e) => setField("staff_max_discount_percent", Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="settings-low-stock-level-for-new-products" className="block text-xs font-medium text-slate-700">{t("Low Stock Level for New Products")}</label>
                <input
                  id="settings-low-stock-level-for-new-products"
                  type="number"
                  min={0}
                  step={0.001}
                  value={currentSettings.low_stock_threshold}
                  onChange={(e) => setField("low_stock_threshold", Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="md:col-span-4">
                <label htmlFor="settings-text-at-the-bottom-of-the-receipt" className="block text-xs font-medium text-slate-700">{t("Text at the Bottom of the Receipt")}</label>
                <textarea
                  id="settings-text-at-the-bottom-of-the-receipt"
                  rows={2}
                  maxLength={500}
                  value={toInputValue(currentSettings.receipt_footer)}
                  onChange={(e) => setField("receipt_footer", e.target.value || null)}
                  placeholder={t("Thank you for your business.")}
                  className="mt-1 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 p-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="settings-button-and-menu-colour" className="block text-xs font-medium text-slate-700">{t("Button and Menu Colour")}</label>
                <input
                  id="settings-button-and-menu-colour"
                  type="color"
                  value={currentSettings.primary_color}
                  onChange={(e) => setField("primary_color", e.target.value)}
                  className="mt-1 h-9 w-full cursor-pointer rounded-lg border border-slate-200/90 bg-white p-1"
                />
              </div>

              <div>
                <label htmlFor="settings-highlight-colour" className="block text-xs font-medium text-slate-700">{t("Highlight Colour")}</label>
                <input
                  id="settings-highlight-colour"
                  type="color"
                  value={currentSettings.accent_color}
                  onChange={(e) => setField("accent_color", e.target.value)}
                  className="mt-1 h-9 w-full cursor-pointer rounded-lg border border-slate-200/90 bg-white p-1"
                />
              </div>

            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={currentSettings.is_pos_rounding_enabled}
                  onChange={(e) => setField("is_pos_rounding_enabled", e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>
                  <span className="font-medium text-slate-900">{t("Round bills to a whole amount")}</span>
                  <span className="block text-slate-500">{t("For example 99.60 becomes 100")}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={currentSettings.is_shift_required}
                  onChange={(e) => setField("is_shift_required", e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>
                  <span className="font-medium text-slate-900">{t("Selling needs an open shift")}</span>
                  <span className="block text-slate-500">{t("Each person counts the drawer before the first sale and when closing")}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={currentSettings.maintenance_mode}
                  onChange={(e) => setField("maintenance_mode", e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>
                  <span className="font-medium text-slate-900">{t("Maintenance mode")}</span>
                  <span className="block text-slate-500">{t("Staff cannot use the system until you turn this off")}</span>
                </span>
              </label>
            </div>
          </Card>

          {/* Action Bar */}
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDraft({ ...defaultSettings, updated_at: savedSettings.updated_at })}
              disabled={saveMutation.isPending}
              className="text-xs text-slate-500"
            >
              {t("Reset to Defaults")}
            </Button>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDraft(savedSettings)}
                disabled={!hasChanges || saveMutation.isPending}
              >
                {t("Discard Changes")}
              </Button>
              <Button
                onClick={() => saveMutation.mutate()}
                disabled={!hasChanges || saveMutation.isPending}
                isLoading={saveMutation.isPending}
                size="sm"
                className="bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs"
              >
                <Save size={14} />
                {t("Save Settings")}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

