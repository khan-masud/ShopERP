import type { ConnectionOptions } from "mysql2/promise";

type DbEnv = Record<string, string | number | undefined>;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Connection settings shared by the app and the command line scripts. */
export function buildDbConfig(env: DbEnv): ConnectionOptions {
  const text = (name: string) => String(env[name] ?? "").trim();
  const url = text("DATABASE_URL") ? new URL(text("DATABASE_URL")) : null;
  const host = url?.hostname ?? (text("DB_HOST") || "localhost");
  const useTls = text("DB_SSL") === "true";

  return {
    host,
    port: Number(url?.port || text("DB_PORT") || 3306),
    user: url ? decodeURIComponent(url.username) : text("DB_USER") || "root",
    password: url ? decodeURIComponent(url.password) : String(env.DB_PASSWORD ?? ""),
    database: url ? decodeURIComponent(url.pathname.slice(1)) : text("DB_NAME") || "shoperp",
    charset: "utf8mb4",
    timezone: "Z",
    // Calendar dates have no time zone, so keep them as YYYY-MM-DD text.
    dateStrings: ["DATE"],
    ...(useTls ? { ssl: { rejectUnauthorized: true } } : {}),
    // MySQL 8 sends its public key for the first sign-in. That is safe on the same
    // machine. Over a network, use DB_SSL=true or accept the risk explicitly.
    allowPublicKeyRetrieval:
      LOOPBACK_HOSTS.has(host) || text("DB_ALLOW_PUBLIC_KEY_RETRIEVAL") === "true",
  };
}
