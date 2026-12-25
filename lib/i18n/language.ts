export const LANGUAGES = ["en", "bn"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Each person can choose a language on their own device. It is not a secret. */
export const LANGUAGE_COOKIE_NAME = "shoperp_language";

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.includes(value as Language);
