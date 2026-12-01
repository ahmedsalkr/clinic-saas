"use client";

import { useTranslations } from "@/components/LanguageProvider";
import { useNavigationLoading } from "@/lib/navigation-context";

export default function LoadingOverlay() {
  const { isLoading } = useNavigationLoading();
  const t = useTranslations();

  if (!isLoading) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] print:hidden"
    >
      <div className="flex min-w-56 flex-col items-center gap-4 rounded-2xl bg-white px-8 py-7 text-center shadow-2xl">
        <svg
          aria-hidden="true"
          className="h-12 w-12 animate-spin text-blue-600"
          viewBox="0 0 24 24"
          fill="none"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            d="M12 2a10 10 0 0 1 10 10"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>
        <p className="animate-pulse text-base font-semibold text-gray-800">
          {t("common.loadingPleaseWait")}
        </p>
      </div>
    </div>
  );
}
