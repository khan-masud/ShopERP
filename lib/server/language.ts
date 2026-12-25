import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isLanguage, LANGUAGE_COOKIE_NAME } from "@/lib/i18n/language";
import { createTranslate } from "@/lib/i18n/translate";
import { getSiteSettingsForDisplay } from "@/lib/server/site-settings";

/** The language chosen on this device, or the language of the shop. */
export async function getLanguage() {
  const chosen = (await cookies()).get(LANGUAGE_COOKIE_NAME)?.value;
  return isLanguage(chosen) ? chosen : (await getSiteSettingsForDisplay()).language;
}

export async function getT() {
  return createTranslate(await getLanguage());
}

/** A page title in the language of the person who opens the page. */
export const titled = (title: string) => async (): Promise<Metadata> => ({
  title: (await getT())(title),
});
