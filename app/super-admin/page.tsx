"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useLanguage, useTranslations } from "@/components/LanguageProvider";
import { getSupabaseClient } from "@/lib/supabase";

interface ClinicSubscription {
  id: string;
  name: string;
  email: string;
  phone: string;
  createdAt: string;
  status: "active" | "expired";
  currentPeriodEnd: string | null;
}

interface ClinicsResponse {
  error?: string;
  clinics?: ClinicSubscription[];
}

interface UpdateResponse {
  error?: string;
  clinicId?: string;
  currentPeriodEnd?: string;
  status?: "active" | "expired";
}

export default function SuperAdminPage() {
  const t = useTranslations();
  const { direction, language } = useLanguage();
  const [clinics, setClinics] = useState<ClinicSubscription[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [savingClinicId, setSavingClinicId] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [authorizedKey, setAuthorizedKey] = useState("");

  const loadClinics = useCallback(async (ownerKey: string) => {
    if (!ownerKey) return;
    setErrorMessage("");
    setIsLoading(true);
    try {
      const { data, error } = await getSupabaseClient().auth.getSession();
      if (error) throw error;
      const token = data.session?.access_token;
      if (!token) throw new Error(t("superAdmin.loginRequired"));

      const response = await fetch("/api/super-admin/clinics", {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-saas-owner-key": ownerKey,
        },
      });
      const result = (await response.json()) as ClinicsResponse;
      if (!response.ok || !result.clinics) {
        throw new Error(result.error || t("superAdmin.loadError"));
      }
      setClinics(result.clinics);
    } catch (error) {
      console.error("Unable to load platform clinic subscriptions.", error);
      setErrorMessage(
        error instanceof Error ? error.message : t("superAdmin.loadError"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  const updateSubscription = async (
    clinicId: string,
    currentPeriodEnd: string | null,
  ) => {
    setErrorMessage("");
    setNotice("");
    setSavingClinicId(clinicId);
    try {
      const { data, error } = await getSupabaseClient().auth.getSession();
      if (error) throw error;
      const token = data.session?.access_token;
      if (!token) throw new Error(t("superAdmin.loginRequired"));

      const response = await fetch("/api/super-admin/clinics", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-saas-owner-key": authorizedKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ clinicId, currentPeriodEnd }),
      });
      const result = (await response.json()) as UpdateResponse;
      const updatedStatus = result.status;
      if (
        !response.ok ||
        !result.clinicId ||
        (updatedStatus !== "active" && updatedStatus !== "expired")
      ) {
        throw new Error(result.error || t("superAdmin.saveError"));
      }

      setClinics((items) =>
        items.map((clinic) =>
          clinic.id === clinicId
            ? {
                ...clinic,
                status: updatedStatus,
                currentPeriodEnd: result.currentPeriodEnd ?? null,
              }
            : clinic,
        ),
      );
      setNotice(t("superAdmin.saved"));
    } catch (error) {
      console.error("Unable to update a clinic subscription.", error);
      setErrorMessage(
        error instanceof Error ? error.message : t("superAdmin.saveError"),
      );
    } finally {
      setSavingClinicId("");
    }
  };

  return (
    <main dir={direction} className="min-h-screen bg-gray-100 p-4 sm:p-8">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
          <div>
            <h1 className="text-2xl font-bold">{t("superAdmin.title")}</h1>
            <p className="mt-1 text-sm text-gray-600">
              {t("superAdmin.description")}
            </p>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void loadClinics(authorizedKey)}
              disabled={isLoading || !authorizedKey}
              className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {t("superAdmin.reload")}
            </button>
            <Link href="/" className="self-center font-semibold text-blue-700 hover:underline">
              {t("superAdmin.home")}
            </Link>
          </div>
        </header>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            setAuthorizedKey(accessKey);
            void loadClinics(accessKey);
          }}
          className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-5 shadow-sm"
        >
          <label className="min-w-[260px] flex-1">
            <span className="mb-1 block font-semibold">
              {t("superAdmin.accessKey")}
            </span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={accessKey}
              onChange={(event) => setAccessKey(event.target.value)}
              className="w-full rounded-lg border p-2"
            />
          </label>
          <button
            type="submit"
            disabled={isLoading}
            className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {t("superAdmin.unlock")}
          </button>
        </form>

        {errorMessage && (
          <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-800">
            {errorMessage}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-lg bg-green-100 p-3 text-green-800">
            {notice}
          </p>
        )}

        <section className="overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
          <table className="w-full min-w-[1050px] text-start">
            <thead>
              <tr className="bg-gray-100">
                <th className="p-3">{t("superAdmin.clinic")}</th>
                <th className="p-3">{t("superAdmin.email")}</th>
                <th className="p-3">{t("superAdmin.phone")}</th>
                <th className="p-3">{t("superAdmin.registrationDate")}</th>
                <th className="p-3">{t("superAdmin.status")}</th>
                <th className="p-3">{t("superAdmin.endDate")}</th>
                <th className="p-3">{t("superAdmin.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {clinics.map((clinic) => (
                <tr key={clinic.id} className="border-t align-middle">
                  <td className="p-3 font-semibold">{clinic.name}</td>
                  <td dir="ltr" className="p-3 text-start">{clinic.email || "—"}</td>
                  <td dir="ltr" className="p-3 text-start">{clinic.phone || "—"}</td>
                  <td className="p-3">
                    {new Date(clinic.createdAt).toLocaleDateString(
                      language === "ar" ? "ar-EG" : "en-US",
                    )}
                  </td>
                  <td className="p-3">
                    <span
                      className={`rounded-full px-3 py-1 text-sm font-semibold ${
                        clinic.status === "active"
                          ? "bg-green-100 text-green-800"
                          : "bg-red-100 text-red-800"
                      }`}
                    >
                      {clinic.status === "active"
                        ? t("superAdmin.active")
                        : t("superAdmin.expired")}
                    </span>
                  </td>
                  <td className="p-3">
                    <input
                      aria-label={`${t("superAdmin.endDate")} ${clinic.name}`}
                      type="date"
                      value={clinic.currentPeriodEnd?.slice(0, 10) ?? ""}
                      onChange={(event) => {
                        const currentPeriodEnd = event.target.value;
                        setClinics((items) =>
                          items.map((item) =>
                            item.id === clinic.id
                              ? { ...item, currentPeriodEnd }
                              : item,
                          ),
                        );
                      }}
                      className="rounded-lg border p-2"
                    />
                  </td>
                  <td className="p-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={savingClinicId === clinic.id || !clinic.currentPeriodEnd}
                        onClick={() =>
                          void updateSubscription(
                            clinic.id,
                            clinic.currentPeriodEnd?.slice(0, 10) ?? null,
                          )
                        }
                        className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {t("superAdmin.save")}
                      </button>
                      <button
                        type="button"
                        disabled={savingClinicId === clinic.id || clinic.status === "expired"}
                        onClick={() => {
                          if (window.confirm(t("superAdmin.cancelConfirm"))) {
                            void updateSubscription(clinic.id, null);
                          }
                        }}
                        className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {t("superAdmin.cancel")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && clinics.length === 0 && !errorMessage && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-gray-500">
                    {t("superAdmin.noClinics")}
                  </td>
                </tr>
              )}
              {isLoading && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-gray-500">
                    {t("common.loadingPleaseWait")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}
