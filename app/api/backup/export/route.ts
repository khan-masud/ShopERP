import type { NextRequest } from "next/server";
import { encryptBackupPayload, generateBackupPayload } from "@/lib/server/backup-service";
import { assertPermission } from "@/lib/server/permissions";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError } from "@/lib/server/response";

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "backup", "add");

    const searchParams = request.nextUrl.searchParams;
    const isRaw = searchParams.get("raw") === "true";
    const customPassword = searchParams.get("password") || undefined;

    const rawPayload = await generateBackupPayload(user);

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .replace("T", "_")
      .slice(0, 19);

    if (isRaw) {
      const jsonString = JSON.stringify(rawPayload, null, 2);
      const filename = `shoperp_full_backup_${timestamp}.json`;
      return new Response(jsonString, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    // Default: AES-256-GCM Encrypted ShopERP Archive
    const encryptedArchive = encryptBackupPayload(rawPayload, customPassword);
    const jsonString = JSON.stringify(encryptedArchive, null, 2);
    const filename = `shoperp_encrypted_backup_${timestamp}.shoperp`;

    return new Response(jsonString, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
