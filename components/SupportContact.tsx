"use client";

import { useTranslations } from "@/components/LanguageProvider";

export default function SupportContact() {
  const t = useTranslations();
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  const phone = (process.env.NEXT_PUBLIC_SUPPORT_PHONE ?? "").replace(/\D/g, "");
  const emailHref =
    email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? `mailto:${email}?subject=${encodeURIComponent(t("support.emailSubject"))}`
      : null;
  const whatsappHref =
    phone.length >= 8
      ? `https://wa.me/${phone}?text=${encodeURIComponent(t("support.whatsappMessage"))}`
      : null;

  if (!emailHref && !whatsappHref) {
    return (
      <p className="text-sm text-gray-600">
        {t("support.contactUnavailable")}
      </p>
    );
  }

  return (
    <div className="space-y-2 text-sm">
      <p className="text-gray-700">{t("support.contactPrompt")}</p>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2">
        {emailHref && (
          <a
            href={emailHref}
            className="font-semibold text-blue-700 underline underline-offset-2"
          >
            {t("support.contactPlatformAdmin")}
          </a>
        )}
        {whatsappHref && (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-green-700 underline underline-offset-2"
          >
            {emailHref
              ? t("support.contactWhatsApp")
              : t("support.contactPlatformAdmin")}
          </a>
        )}
      </div>
    </div>
  );
}
