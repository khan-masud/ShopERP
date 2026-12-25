import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().optional(),
  // Extra browser origins that may send changes, separated by commas.
  ALLOWED_ORIGINS: z.string().optional(),
  // Reverse proxies in front of the app that append to X-Forwarded-For.
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(1).max(10).default(1),
  BACKUP_ENCRYPTION_KEY: z.string().min(32).optional(),
  STORAGE_DIR: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  DB_HOST: z.string().default("localhost"),
  DB_PORT: z.coerce.number().default(3306),
  DB_USER: z.string().default("root"),
  DB_PASSWORD: z.string().default(""),
  DB_NAME: z.string().default("shoperp"),
  DB_SSL: z.enum(["true", "false"]).default("false"),
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.enum(["true", "false"]).default("false"),
  DB_POOL_LIMIT: z.coerce.number().int().min(1).max(100).default(5),
  DB_POOL_QUEUE_LIMIT: z.coerce.number().int().min(1).max(5000).default(200),
  DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  DB_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  DB_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(10).max(5000).default(120),
  JWT_ACCESS_SECRET: z.string().default("change-this-access-secret-please"),
  JWT_REFRESH_SECRET: z.string().default("change-this-refresh-secret-please"),
  ACCESS_TOKEN_TTL: z.string().default("30m"),
  REFRESH_TOKEN_TTL: z.string().default("7d"),
});

// A blank line such as "APP_URL=" in an .env file means "not set".
const definedEnv = Object.fromEntries(
  Object.entries(process.env).filter(([, value]) => value !== undefined && value.trim() !== ""),
);

const parsed = envSchema.safeParse(definedEnv);

if (!parsed.success) {
  throw new Error(`Invalid environment config: ${parsed.error.message}`);
}

const envData = parsed.data;

const WEAK_SECRET_DEFAULTS = new Set([
  "change-this-access-secret-please",
  "change-this-refresh-secret-please",
]);

function isStrongSecret(secret: string) {
  return secret.length >= 32 && !WEAK_SECRET_DEFAULTS.has(secret);
}

export function assertStrongJwtSecrets() {
  if (envData.NODE_ENV !== "production") {
    return;
  }

  if (!isStrongSecret(envData.JWT_ACCESS_SECRET)) {
    throw new Error(
      "JWT_ACCESS_SECRET must be at least 32 characters and not use the default value in production",
    );
  }

  if (!isStrongSecret(envData.JWT_REFRESH_SECRET)) {
    throw new Error(
      "JWT_REFRESH_SECRET must be at least 32 characters and not use the default value in production",
    );
  }
}

export const appEnv = envData;

export const isProduction = appEnv.NODE_ENV === "production";

function toOrigin(value: string) {
  try {
    return new URL(value.trim()).origin;
  } catch {
    throw new Error(`Invalid environment config: "${value}" is not a valid origin`);
  }
}

export const configuredOrigins = [
  ...(envData.APP_URL ? [envData.APP_URL] : []),
  ...(envData.ALLOWED_ORIGINS?.split(",").filter((item) => item.trim()) ?? []),
].map(toOrigin);

// Browsers drop Secure cookies on plain http (except localhost), so a shop that
// serves the app over http on its own network must be able to sign in.
export const useSecureCookies =
  isProduction && !configuredOrigins.some((origin) => origin.startsWith("http://"));
