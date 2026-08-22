"use client";

import Image from "next/image";
import { useMemo, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  Building2,
  Check,
  Globe,
  Image as ImageIcon,
  Phone,
  RotateCcw,
  Save,
  Trash2,
  UploadCloud,
} from "lucide-react";
import toast from "react-hot-toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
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
      toast.success("Shop settings updated successfully");
      await queryClient.invalidateQueries({ queryKey: ["site-settings"] });
      router.refresh();
    },
    onError: (error: Error) => toast.error(error.message),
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
      toast.success(`${kind === "logo" ? "Logo" : "Favicon"} uploaded`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      if (kind === "logo") setIsUploadingLogo(false);
      else setIsUploadingFavicon(false);
    }
  }

  return (
    <div className="space-y-6">
      {isLoading ? (
        <Card className="p-8 text-center text-xs text-slate-400">Loading settings...</Card>
      ) : isError ? (
        <Card className="p-8 text-center text-xs text-rose-600">
          Failed to load settings. Administrator permissions required.
        </Card>
      ) : (
        <>
          {/* Shop Profile & Identity */}
          <Card className="p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Building2 size={16} className="text-slate-500" />
                  Store Identity
                </h3>
                <p className="text-xs text-slate-500">
                  Primary branding displayed across printed receipts and header navigation
                </p>
              </div>
              {currentSettings.updated_at ? (
                <Badge variant="slate">
                  Updated {formatDateTime(currentSettings.updated_at)}
                </Badge>
              ) : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Full Store Name *</label>
                <input
                  type="text"
                  value={currentSettings.site_name}
                  onChange={(e) => setField("site_name", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Short Name / Code</label>
                <input
                  type="text"
                  value={currentSettings.short_name}
                  onChange={(e) => setField("short_name", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Tagline / Subtitle</label>
                <input
                  type="text"
                  value={currentSettings.tagline}
                  onChange={(e) => setField("tagline", e.target.value)}
                  placeholder="e.g. Modern Retail Superstore"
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
                Branding Assets
              </h3>
              <p className="text-xs text-slate-500">
                Upload clean PNG, SVG or WEBP logos for header & thermal receipts
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {/* Logo Upload Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Brand Logo</span>
                  {currentSettings.logo_url ? (
                    <button
                      type="button"
                      onClick={() => setField("logo_url", null)}
                      className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  ) : null}
                </div>

                {currentSettings.logo_url ? (
                  <div className="h-16 w-full rounded-lg border border-slate-200 bg-white flex items-center justify-center p-2">
                    <Image
                      src={currentSettings.logo_url}
                      alt="Logo"
                      width={160}
                      height={48}
                      className="max-h-full max-w-full object-contain"
                      unoptimized
                    />
                  </div>
                ) : (
                  <div className="h-16 w-full rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-xs text-slate-400">
                    No logo uploaded
                  </div>
                )}

                <label className="block">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => handleAssetUpload("logo", e)}
                    disabled={isUploadingLogo}
                    className="block w-full cursor-pointer text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-slate-900 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-800"
                  />
                </label>
              </div>

              {/* Favicon Upload Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Browser Favicon</span>
                  {currentSettings.favicon_url ? (
                    <button
                      type="button"
                      onClick={() => setField("favicon_url", null)}
                      className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  ) : null}
                </div>

                {currentSettings.favicon_url ? (
                  <div className="h-16 w-full rounded-lg border border-slate-200 bg-white flex items-center justify-center p-2">
                    <Image
                      src={currentSettings.favicon_url}
                      alt="Favicon"
                      width={32}
                      height={32}
                      className="h-8 w-8 object-contain"
                      unoptimized
                    />
                  </div>
                ) : (
                  <div className="h-16 w-full rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-xs text-slate-400">
                    No favicon uploaded
                  </div>
                )}

                <label className="block">
                  <input
                    type="file"
                    accept="image/png,image/svg+xml,image/x-icon,.ico"
                    onChange={(e) => handleAssetUpload("favicon", e)}
                    disabled={isUploadingFavicon}
                    className="block w-full cursor-pointer text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-slate-900 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-800"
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
                Regional & Contact Details
              </h3>
              <p className="text-xs text-slate-500">
                Currency symbols, timezone offsets, and invoice contact lines
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Currency Symbol</label>
                <input
                  type="text"
                  value={currentSettings.currency_symbol}
                  onChange={(e) => setField("currency_symbol", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 font-bold focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Date Format</label>
                <select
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
                <label className="block text-xs font-medium text-slate-700">Timezone</label>
                <input
                  type="text"
                  value={currentSettings.timezone}
                  onChange={(e) => setField("timezone", e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Official Phone Number</label>
                <input
                  type="text"
                  value={toInputValue(currentSettings.phone_number)}
                  onChange={(e) => setField("phone_number", e.target.value || null)}
                  placeholder="+8801XXXXXXXXX"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Store Physical Address</label>
                <input
                  type="text"
                  value={toInputValue(currentSettings.address)}
                  onChange={(e) => setField("address", e.target.value || null)}
                  placeholder="e.g. House 12, Road 4, Banani, Dhaka"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>
          </Card>

          {/* Action Bar */}
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDraft(defaultSettings)}
              disabled={saveMutation.isPending}
              className="text-xs text-slate-500"
            >
              Reset to Defaults
            </Button>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDraft(savedSettings)}
                disabled={!hasChanges || saveMutation.isPending}
              >
                Discard Changes
              </Button>
              <Button
                onClick={() => saveMutation.mutate()}
                disabled={!hasChanges || saveMutation.isPending}
                isLoading={saveMutation.isPending}
                size="sm"
                className="bg-slate-900 hover:bg-slate-800 text-white font-semibold shadow-xs"
              >
                <Save size={14} />
                Save Settings
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

