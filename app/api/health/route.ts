import { dbQuery } from "@/lib/server/db";
import { jsonError, jsonOk } from "@/lib/server/response";

export const dynamic = "force-dynamic";

/** For uptime checks and container health checks. */
export async function GET() {
  try {
    await dbQuery("SELECT 1");
    return jsonOk({ status: "ok" });
  } catch {
    return jsonError("Database is not available", 503);
  }
}
