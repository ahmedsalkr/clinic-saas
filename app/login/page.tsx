"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCachedProfile,
  getCurrentProfile,
  type AppProfile,
} from "@/lib/auth";
import {
  getLegacyDataSummary,
  hasLegacyDataToMigrate,
  hasLegacyMigrationCompleted,
  isLegacyMigrationPending,
  queueLegacyDataMigration,
} from "@/lib/clinic-sync";
import { navigateTo } from "@/lib/navigation";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import { useNavigationLoading } from "@/lib/navigation-context";
import { useOnlineStatus } from "@/lib/use-online-status";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { isSubscriptionUsable } from "@/lib/subscription";
import { useLanguage, useTranslations } from "@/components/LanguageProvider";
import SupportContact from "@/components/SupportContact";

interface LoginResponse {
  error?: string;
  code?: string;
  accessToken?: string;
  refreshToken?: string;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function requestLegacyDataMigration(
  role: AppProfile["role"],
  t: ReturnType<typeof useTranslations>,
) {
  if (
    role !== "admin" ||
    hasLegacyMigrationCompleted() ||
    isLegacyMigrationPending()
  ) {
    return;
  }

  const summary = getLegacyDataSummary();
  const total = Object.values(summary).reduce((sum, count) => sum + count, 0);
  if (total === 0 && !hasLegacyDataToMigrate()) return;

  const confirmed = window.confirm(
    `${t("login.migrationTitle")}\n` +
      `${t("login.patients")}: ${summary.patients}\n` +
      `${t("login.doctors")}: ${summary.doctors}\n` +
      `${t("login.expenses")}: ${summary.expenses}\n\n` +
      t("login.migrationWarning"),
  );
  if (confirmed) queueLegacyDataMigration();
}

export default function LoginPage() {
  const t = useTranslations();
  const { language } = useLanguage();
  const { isNavigating, navigate } = useSafeNavigation();
  const isOnline = useOnlineStatus();
  const { beginLoading } = useNavigationLoading();
  const [clinicCode, setClinicCode] = useState("");
  const [usernameOrEmail, setUsernameOrEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubscriptionExpiredError, setIsSubscriptionExpiredError] =
    useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isForgotCodeOpen, setIsForgotCodeOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [isRecoveringCode, setIsRecoveringCode] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  const router = useRouter();

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    let active = true;
    getCurrentProfile()
      .then((profile) => {
        if (active && profile) {
          if (
            !isSubscriptionUsable(
              profile.subscriptionStatus,
              profile.subscriptionPeriodEnd,
            )
          ) {
            router.replace("/subscription-expired");
            return;
          }
          navigateTo("/", () => router.replace("/"));
        }
      })
      .catch((profileError: unknown) => {
        if (active) setError(errorMessage(profileError, t("common.unknownError")));
      });

    return () => {
      active = false;
    };
  }, [router, t]);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setIsSubscriptionExpiredError(false);

    if (!isSupabaseConfigured()) {
      setError(t("login.incompleteSettings"));
      return;
    }
    if (!navigator.onLine) {
      setError(t("login.onlineRequired"));
      return;
    }

    const stopLoading = beginLoading();
    setIsSubmitting(true);
    try {
      const identity = usernameOrEmail.trim();
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clinicCode, identity, password }),
      });
      const result = (await response.json()) as LoginResponse;
      if (!response.ok || !result.accessToken || !result.refreshToken) {
        if (result.code === "subscription_expired") {
          setIsSubscriptionExpiredError(true);
          throw new Error(t("login.subscriptionExpired"));
        }
        throw new Error(result.error || t("login.invalidCredentials"));
      }
      const supabase = getSupabaseClient();
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
      });
      if (sessionError) throw sessionError;

      const profile = await getCurrentProfile(true);
      if (!profile) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error(t("login.profileLoadError"));
      }

      cacheProfile(profile);
      localStorage.setItem(
        "loginTime",
        new Date().toLocaleTimeString(language === "ar" ? "ar-EG" : "en-US"),
      );
      requestLegacyDataMigration(profile.role, t);
      router.refresh();
      navigate("/");
    } catch (loginError) {
      setError(errorMessage(loginError, t("common.unknownError")));
    } finally {
      setIsSubmitting(false);
      stopLoading();
    }
  };

  const continueOffline = () => {
    const profile = getCachedProfile();
    if (navigator.onLine) {
      setError(t("login.useOnlineLogin"));
      return;
    }
    if (!profile) {
      setError(t("login.signInOnce"));
      return;
    }
    if (
      !isSubscriptionUsable(
        profile.subscriptionStatus,
        profile.subscriptionPeriodEnd,
      )
    ) {
      setError(t("login.subscriptionExpired"));
      setIsSubscriptionExpiredError(true);
      return;
    }
    navigate("/");
  };

  const handleForgotCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setRecoveryError("");
    if (!navigator.onLine) {
      setRecoveryError(t("connection.readOnly"));
      return;
    }
    setIsRecoveringCode(true);
    try {
      const response = await fetch("/api/auth/forgot-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: recoveryEmail }),
      });
      if (!response.ok) {
        throw new Error(t("login.recoveryError"));
      }

      setIsForgotCodeOpen(false);
      setRecoveryEmail("");
      window.alert(t("login.recoverySent"));
    } catch (recoveryRequestError) {
      setRecoveryError(
        errorMessage(recoveryRequestError, t("common.unknownError")),
      );
    } finally {
      setIsRecoveringCode(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-100 p-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow-xl">
        <h1 className="mb-2 text-center text-2xl font-bold text-blue-700">
          {t("login.title")}
        </h1>
        <p className="mb-6 text-center text-sm text-gray-600">
          {t("login.description")}
        </p>
        <form onSubmit={handleLogin} className="space-y-4">
          <label className="block">
            <span className="mb-1 block font-semibold text-gray-700">
              {t("login.clinicCode")}
            </span>
            <input
              required
              value={clinicCode}
              onChange={(event) => setClinicCode(event.target.value.toUpperCase())}
              className="w-full rounded-lg border p-2"
              placeholder={t("login.clinicCodePlaceholder")}
              autoComplete="organization"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-gray-700">
              {t("login.usernameOrEmail")}
            </span>
            <input
              required
              value={usernameOrEmail}
              onChange={(event) => setUsernameOrEmail(event.target.value)}
              className="w-full rounded-lg border p-2"
              autoComplete="username"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-gray-700">
              {t("login.password")}
            </span>
            <input
              required
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-lg border p-2"
              autoComplete="current-password"
            />
          </label>
          <button
            type="submit"
            disabled={!isOnline || isSubmitting}
            className="w-full rounded-lg bg-blue-700 py-3 font-bold text-white disabled:opacity-50"
          >
            {isSubmitting ? t("login.checking") : t("login.submit")}
          </button>
        </form>
        <button
          type="button"
          disabled={!isOnline}
          onClick={() => {
            setRecoveryError("");
            setIsForgotCodeOpen(true);
          }}
          className="mt-3 w-full text-center text-sm font-semibold text-blue-700 underline"
        >
          {t("login.forgotClinicCode")}
        </button>
        <button
          type="button"
          onClick={continueOffline}
          className="mt-3 w-full rounded-lg border border-blue-700 py-2 font-bold text-blue-700"
        >
          {t("login.continueOffline")}
        </button>
        {error && (
          <>
            <p role="alert" className="mt-4 text-sm text-red-700">
              {error}
            </p>
            {isSubscriptionExpiredError && (
              <div className="mt-3 text-center">
                <SupportContact />
              </div>
            )}
          </>
        )}
        <p className="mt-5 text-center text-sm text-gray-600">
          {t("login.createClinicPrompt")}{" "}
          <button
            type="button"
            disabled={isNavigating}
            onClick={() => navigate("/register")}
            className="font-semibold text-blue-700 underline"
          >
            {t("login.createClinic")}
          </button>
        </p>
      </div>
      {isForgotCodeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="forgot-code-title"
            className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl"
          >
            <h2
              id="forgot-code-title"
              className="mb-2 text-xl font-bold text-gray-800"
            >
              {t("login.recoverTitle")}
            </h2>
            <p className="mb-5 text-sm text-gray-600">
              {t("login.recoverDescription")}
            </p>
            <form onSubmit={handleForgotCode} className="space-y-4">
              <label className="block">
                <span className="mb-1 block font-semibold text-gray-700">
                  {t("login.email")}
                </span>
                <input
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  value={recoveryEmail}
                  onChange={(event) => setRecoveryEmail(event.target.value)}
                  className="w-full rounded-lg border p-2"
                />
              </label>
              {recoveryError && (
                <p role="alert" className="text-sm text-red-700">
                  {recoveryError}
                </p>
              )}
              <button
                type="submit"
                disabled={!isOnline || isRecoveringCode}
                className="w-full rounded-lg bg-blue-700 py-2 font-bold text-white disabled:opacity-50"
              >
                {isRecoveringCode ? t("login.sending") : t("login.sendCode")}
              </button>
              <button
                type="button"
                disabled={isRecoveringCode}
                onClick={() => setIsForgotCodeOpen(false)}
                className="w-full rounded-lg border py-2 font-semibold text-gray-700 disabled:opacity-50"
              >
                {t("common.cancel")}
              </button>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
