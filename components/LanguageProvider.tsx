"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import arabicMessages from "@/messages/ar.json";
import englishMessages from "@/messages/en.json";

export type Language = "ar" | "en";
export type TranslationKey = keyof typeof arabicMessages;
type TranslationValues = Record<string, string | number>;

interface LanguageContextValue {
  language: Language;
  direction: "rtl" | "ltr";
  setLanguage: (language: Language) => void;
  t: (key: TranslationKey, values?: TranslationValues) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

let languageSnapshot: Language | null = null;

function isLanguage(value: string | null): value is Language {
  return value === "ar" || value === "en";
}

function updateDocumentLanguage(language: Language) {
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
}

const languageListeners = new Set<() => void>();

function getLanguageSnapshot(): Language {
  if (typeof window === "undefined") return "ar";
  if (languageSnapshot !== null) return languageSnapshot;
  const savedLanguage = localStorage.getItem("language");
  languageSnapshot = isLanguage(savedLanguage) ? savedLanguage : "ar";
  return languageSnapshot;
}

function subscribeToLanguage(listener: () => void) {
  languageListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === "language") {
      languageSnapshot = isLanguage(event.newValue) ? event.newValue : "ar";
      updateDocumentLanguage(languageSnapshot);
      for (const notify of languageListeners) notify();
    }
  };
  window.addEventListener("storage", handleStorage);

  return () => {
    languageListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function setStoredLanguage(language: Language) {
  localStorage.setItem("language", language);
  languageSnapshot = language;
  updateDocumentLanguage(language);
  for (const listener of languageListeners) listener();
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const language = useSyncExternalStore(
    subscribeToLanguage,
    getLanguageSnapshot,
    (): Language => "ar",
  );
  useEffect(() => updateDocumentLanguage(language), [language]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      direction: language === "ar" ? "rtl" : "ltr",
      setLanguage: setStoredLanguage,
      t: (key, values) => {
        const message =
          language === "ar" ? arabicMessages[key] : englishMessages[key];
        if (!values) return message;

        return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
          const value = values[name];
          return value === undefined ? placeholder : String(value);
        });
      },
    }),
    [language],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider.");
  }
  return context;
}

export function useTranslations() {
  return useLanguage().t;
}
