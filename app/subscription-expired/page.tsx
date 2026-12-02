"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLanguage, useTranslations } from "@/components/LanguageProvider";
import { getSupabaseClient } from "@/lib/supabase";
import SupportContact from "@/components/SupportContact";

export default function SubscriptionExpiredPage() {
  const router = useRouter();
  const t = useTranslations();
  const { direction } = useLanguage();
  const [errorMessage, setErrorMessage] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);

  const signOut = async () => {
    setErrorMessage("");
    setIsSigningOut(true);
    try {
      const { error } = await getSupabaseClient().auth.signOut({
        scope: "local",
      });
      if (error) throw error;
      router.replace("/login");
    } catch (error) {
      console.error("Unable to sign out from the expired clinic.", error);
      setErrorMessage(
        error instanceof Error ? error.message : t("subscriptionExpired.signOutError"),
      );
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <main
      dir={direction}
      className="flex min-h-[70vh] items-center justify-center bg-gray-100 p-6"
    >
      <section className="w-full max-w-xl space-y-5 rounded-2xl bg-white p-8 text-center shadow">
        <h1 className="text-2xl font-bold text-red-700">
          {t("subscriptionExpired.title")}
        </h1>
        <p className="leading-8 text-gray-700">
          {t("subscriptionExpired.description")}
        </p>
        <SupportContact />
        {errorMessage && (
          <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-800">
            {errorMessage}
          </p>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={isSigningOut}
          className="rounded-lg bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50"
        >
          {isSigningOut
            ? t("subscriptionExpired.signingOut")
            : t("subscriptionExpired.signOut")}
        </button>
      </section>
    </main>
  );
}
