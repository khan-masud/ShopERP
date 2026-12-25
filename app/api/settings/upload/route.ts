import { randomUUID } from "crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { ApiError } from "@/lib/server/errors";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { detectImageExtension, saveSiteAsset } from "@/lib/server/site-assets";

const kindSchema = z.enum(["logo", "favicon"]);
const maxUploadSize = 2 * 1024 * 1024;

const allowedExtensions = {
  logo: [".png", ".jpg", ".webp"],
  favicon: [".png", ".ico"],
};

export async function POST(request: NextRequest) {
  try {
    const user = await requireAdminFromRequest(request);
    const formData = await request.formData().catch(() => {
      throw new ApiError(400, "Invalid upload");
    });

    const kind = kindSchema.safeParse(formData.get("kind")).data;
    if (!kind) {
      throw new ApiError(422, "Invalid asset kind");
    }

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new ApiError(422, "Image file is required");
    }

    if (file.size > maxUploadSize) {
      throw new ApiError(422, "File is too large. Max 2MB allowed");
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const extension = detectImageExtension(bytes);
    if (!extension || !allowedExtensions[kind].includes(extension)) {
      throw new ApiError(
        422,
        kind === "logo" ? "Use a PNG, JPG or WebP picture" : "Use a PNG or ICO picture",
      );
    }

    const url = await saveSiteAsset(`${kind}-${Date.now()}-${randomUUID().slice(0, 8)}${extension}`, bytes);

    await logAudit(
      {
        action: "Site Asset Uploaded",
        tableName: "site_settings",
        recordId: "1",
        detail: `${kind} uploaded by ${user.email}: ${url}`,
        userId: user.id,
        userEmail: user.email,
      },
      request,
    );

    return jsonOk({ kind, url });
  } catch (error) {
    return handleApiError(error);
  }
}
