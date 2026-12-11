"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { localeNames, messages, type Locale, type MessageKey } from "@/lib/locale";

const COOKIE = "sahulat-locale";
const LocaleContext = createContext<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, values?: Record<string, string | number>) => string;
} | null>(null);

export function LocaleProvider({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "en" ? "ltr" : "rtl";
    document.cookie = `${COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }, [locale]);
  const t = (key: MessageKey, values?: Record<string, string | number>) => {
    const template: string = messages[locale][key] ?? messages.en[key];
    return values ? template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? "")) : template;
  };
  return <LocaleContext.Provider value={{ locale, setLocale, t }}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("LocaleProvider is missing");
  return context;
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useLocale();
  return <label className="language-switcher">
    <span className="sr-only">{t("language")}</span>
    <select aria-label={t("language")} value={locale} onChange={event => setLocale(event.target.value as Locale)}>
      {(Object.keys(localeNames) as Locale[]).map(code =>
        <option key={code} value={code}>{localeNames[code]}</option>)}
    </select>
  </label>;
}
