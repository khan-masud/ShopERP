import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import {
  backupDownload,
  encryptBackupPayload,
  exportFilename,
  generateBackupPayload,
  withoutSecrets,
} from "@/lib/server/backup-service";
import { readJson } from "@/lib/server/request";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { handleApiError } from "@/lib/server/response";

const exportSchema = z.object({
  /** Readable JSON without password hashes, for use in other tools. */
  raw: z.boolean().default(false),
  password: z.string().min(8, "Use at least 8 characters for the backup password").max(200).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAdminFromRequest(request);
    const { raw, password } = await readJson(request, exportSchema);
    const payload = await generateBackupPayload(user);
    const filename = exportFilename(raw);
    const content = raw
      ? JSON.stringify(withoutSecrets(payload), null, 2)
      : JSON.stringify(await encryptBackupPayload(payload, password));

    await logAudit(
      {
        action: "Backup Downloaded",
        tableName: "all_tables",
        detail: `${raw ? "Readable" : password ? "Password protected" : "Encrypted"} backup downloaded (${payload.metadata.totalRecords} records)`,
        userId: user.id,
        userEmail: user.email,
      },
      request,
    );

    return backupDownload(content, filename);
  } catch (error) {
    return handleApiError(error);
  }
}
