import type { NextRequest } from "next/server";
import { z } from "zod";
import { contrastWithWhite } from "@/lib/color";
import { LANGUAGES } from "@/lib/i18n/language";
import { logAudit } from "@/lib/server/audit";
import { isValidTimeZone } from "@/lib/server/business-time";
import { withTransaction } from "@/lib/server/db";
import { quantitySchema } from "@/lib/server/products";
import { readJson } from "@/lib/server/request";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { getSiteSettingsProfile } from "@/lib/server/site-settings";
import { handleApiError, jsonOk } from "@/lib/server/response";

/** A picture uploaded here, or one on another https site. */
const assetUrlSchema = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .refine(
    (value) => !value || /^\/(?!\/)/.test(value) || /^https:\/\//i.test(value),
    "Use an uploaded file or an https address",
  );

const colorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-f]{6}$/i, "Use a colour such as #2563eb")
  .refine((value) => contrastWithWhite(value) >= 3, "Choose a darker colour, so white text on it can be read");

const settingsSchema = z.object({
  site_name: z.string().trim().min(2).max(191),
  short_name: z.string().trim().min(2).max(100),
  tagline: z.string().trim().max(255).nullable(),
  currency_symbol: z.string().trim().min(1).max(10),
  timezone: z.string().trim().max(60).refine(isValidTimeZone, "Use a time zone such as Asia/Dhaka"),
  date_format: z.enum(["DD-MM-YYYY", "MM-DD-YYYY", "YYYY-MM-DD"]),
  logo_url: assetUrlSchema,
  favicon_url: assetUrlSchema,
  phone_number: z.string().trim().max(40).nullable(),
  address: z.string().trim().max(255).nullable(),
  receipt_footer: z.string().trim().max(500).nullable().optional(),
  primary_color: colorSchema.optional(),
  accent_color: colorSchema.optional(),
  low_stock_threshold: quantitySchema.optional(),
  vat_percent: z.number().min(0).max(100).optional(),
  vat_mode: z.enum(["inclusive", "exclusive"]).optional(),
  staff_max_discount_percent: z.number().min(0).max(100).optional(),
  is_pos_rounding_enabled: z.boolean().optional(),
  is_shift_required: z.boolean().optional(),
  language: z.enum(LANGUAGES).optional(),
  maintenance_mode: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAdminFromRequest(request);

    const settings = await getSiteSettingsProfile();
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAdminFromRequest(request);

    const payload = await readJson(request, settingsSchema);
    const current = await getSiteSettingsProfile();

    const values: Record<string, string | number | null> = {
      site_name: payload.site_name,
      short_name: payload.short_name,
      tagline: payload.tagline || null,
      timezone: payload.timezone,
      currency_symbol: payload.currency_symbol,
      date_format: payload.date_format,
      support_phone: payload.phone_number || null,
      address: payload.address || null,
      logo_url: payload.logo_url || null,
      favicon_url: payload.favicon_url || null,
      receipt_footer:
        payload.receipt_footer === undefined ? current.receipt_footer : payload.receipt_footer || null,
      primary_color: payload.primary_color ?? current.primary_color,
      accent_color: payload.accent_color ?? current.accent_color,
      low_stock_threshold: payload.low_stock_threshold ?? current.low_stock_threshold,
      vat_percent: payload.vat_percent ?? current.vat_percent,
      vat_mode: payload.vat_mode ?? current.vat_mode,
      staff_max_discount_percent:
        payload.staff_max_discount_percent ?? current.staff_max_discount_percent,
      is_pos_rounding_enabled: Number(
        payload.is_pos_rounding_enabled ?? current.is_pos_rounding_enabled,
      ),
      is_shift_required: Number(payload.is_shift_required ?? current.is_shift_required),
      language: payload.language ?? current.language,
      maintenance_mode: Number(payload.maintenance_mode ?? current.maintenance_mode),
    };
    const columns = Object.keys(values);

    await withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO site_settings (id, ${columns.join(", ")}, created_at, updated_at)
         VALUES (1, ${columns.map(() => "?").join(", ")}, NOW(), NOW())
         ON DUPLICATE KEY UPDATE
           ${columns.map((column) => `${column} = VALUES(${column})`).join(", ")},
           updated_at = NOW()`,
        Object.values(values),
      );

      await logAudit(
        {
          action: "Site Settings Updated",
          tableName: "site_settings",
          recordId: "1",
          detail: `Site settings updated by ${user.email}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    const settings = await getSiteSettingsProfile();

    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}
