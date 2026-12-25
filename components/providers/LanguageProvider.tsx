"use client";

import { createContext, useContext, useMemo } from "react";
import { type Language, LANGUAGE_COOKIE_NAME } from "@/lib/i18n/language";
import { createTranslate } from "@/lib/i18n/translate";

const LanguageContext = createContext<Language>("en");

export function LanguageProvider({
  language,
  children,
}: {
  language: Language;
  children: React.ReactNode;
}) {
  return <LanguageContext value={language}>{children}</LanguageContext>;
}

export const useLanguage = () => useContext(LanguageContext);

export function useT() {
  const language = useLanguage();
  return useMemo(() => createTranslate(language), [language]);
}

/** Keeps the choice on this device and shows the page again in that language. */
export function chooseLanguage(language: Language) {
  document.cookie = `${LANGUAGE_COOKIE_NAME}=${language}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}
