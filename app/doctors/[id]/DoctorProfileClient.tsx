"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCurrentProfile,
} from "@/lib/auth";
import { readLocalRecords } from "@/lib/clinic-sync";
import {
  formatDoctorWorkingDays,
  normalizeDoctorWorkingHours,
  type DoctorWorkingDay,
  type DoctorWorkingHours,
} from "@/lib/doctor-schedule";
import { navigateTo } from "@/lib/navigation";
import { useLanguage, useTranslations, type TranslationKey } from "@/components/LanguageProvider";
import { getLocalDateString } from "@/lib/utils";

type PatientStatus = "paid" | "refunded" | "swapped" | "pending";
type InvoiceCategory =
  | "consultation"
  | "emergency"
  | "lab"
  | "radiology"
  | "service"
  | "supply";

interface Doctor {
  id: string;
  name: string;
  specialty: string;
  phone: string;
  price: number;
  consultationPrice?: number;
  examinationPrice?: number;
  commissionPercentage?: number;
  minDailyGuarantee?: number;
  workingDays?: DoctorWorkingDay[];
  workingHours?: DoctorWorkingHours;
  room: string;
  is_emergency?: boolean;
}

interface InvoiceItem {
  category?: string;
  name?: string;
  doctorName?: string;
  quantity?: number;
  unitPrice?: number;
  totalPrice?: number;
}

interface Patient {
  id: string;
  name: string;
  phone: string;
  service: string;
  price: string | number;
  totalPrice?: string | number;
  quantity?: number;
  unitPrice?: number;
  category?: string;
  items?: InvoiceItem[];
  invoiceItems?: InvoiceItem[];
  doctorName?: string;
  status?: PatientStatus;
  date: string;
  time: string;
}

interface DoctorActivity {
  patient: Patient;
  items: Array<InvoiceItem & { normalizedCategory: InvoiceCategory }>;
  status: PatientStatus;
  total: number;
}

const categoryOrder: InvoiceCategory[] = [
  "consultation",
  "emergency",
  "service",
  "lab",
  "radiology",
];

const categoryLabels: Record<InvoiceCategory, TranslationKey> = {
  consultation: "dashboard.categoryConsultations",
  emergency: "dashboard.categoryEmergency",
  lab: "dashboard.lab",
  radiology: "dashboard.radiology",
  service: "dashboard.categoryServices",
  supply: "dashboard.categorySupplies",
};

const statusLabels: Record<PatientStatus, TranslationKey> = {
  paid: "doctors.statusPaid",
  refunded: "doctors.statusRefunded",
  swapped: "doctors.statusSwapped",
  pending: "doctors.statusPending",
};

function normalizeDate(value: string) {
  const normalized = value
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\u200e\u200f]/g, "")
    .trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;

  const parts = normalized.split(/[/-]/);
  if (parts.length !== 3) return normalized;
  const [first, second, third] = parts;
  if (!first || !second || !third) return normalized;
  if (first.length === 4) {
    return `${first}-${second.padStart(2, "0")}-${third.padStart(2, "0")}`;
  }
  return `${third}-${second.padStart(2, "0")}-${first.padStart(2, "0")}`;
}

function getPatientItems(patient: Patient) {
  if (Array.isArray(patient.items)) return patient.items;
  if (Array.isArray(patient.invoiceItems)) return patient.invoiceItems;
  return [];
}

function getPatientStatus(patient: Patient): PatientStatus {
  if (
    patient.status === "paid" ||
    patient.status === "refunded" ||
    patient.status === "swapped" ||
    patient.status === "pending"
  ) {
    return patient.status;
  }
  if (patient.service === "تم الاسترجاع") return "refunded";
  if (patient.doctorName?.trim() === "تم الاستبدال") return "swapped";
  return "paid";
}

function normalizeCategory(
  category: string | undefined,
  patient: Patient,
): InvoiceCategory {
  const value = (category || patient.category || "").toLowerCase();
  if (value.includes("consultation") || value.includes("كشف") || value.includes("كشوف")) {
    return "consultation";
  }
  if (value.includes("emergency") || value.includes("طوارئ")) return "emergency";
  if (value.includes("radiology") || value.includes("imaging") || value.includes("أشعة")) {
    return "radiology";
  }
  if (value.includes("lab") || value.includes("laboratory") || value.includes("معمل")) {
    return "lab";
  }
  if (value.includes("supply") || value.includes("مستلزمات")) return "supply";
  if (value.includes("service") || value.includes("خدمات") || value.includes("procedure")) {
    return "service";
  }
  return patient.service.startsWith("كشف ") ? "consultation" : "service";
}

function itemTotal(item: InvoiceItem) {
  const quantity =
    Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0
      ? Number(item.quantity)
      : 1;
  if (item.totalPrice !== undefined && Number.isFinite(Number(item.totalPrice))) {
    return Math.round(Number(item.totalPrice) * 100) / 100;
  }
  if (item.unitPrice !== undefined && Number.isFinite(Number(item.unitPrice))) {
    return Math.round(Number(item.unitPrice) * quantity * 100) / 100;
  }
  return null;
}

function getAttributedItems(patient: Patient, doctorName: string) {
  const items = getPatientItems(patient);
  const normalizedName = doctorName.trim();
  const recordMatchesDoctor = (patient.doctorName ?? "")
    .split(/[،,]/)
    .some((name) => name.trim() === normalizedName);
  const matchingItems = items.filter(
    (item) => item.doctorName?.trim() === normalizedName,
  );

  if (matchingItems.length > 0) {
    return [
      ...matchingItems,
      ...(recordMatchesDoctor
        ? items.filter((item) => !item.doctorName?.trim())
        : []),
    ];
  }
  return recordMatchesDoctor ? items : [];
}

function patientHasDoctorActivity(patient: Patient, doctorName: string) {
  const normalizedName = doctorName.trim();
  return (
    (patient.doctorName ?? "")
      .split(/[،,]/)
      .some((name) => name.trim() === normalizedName) ||
    getPatientItems(patient).some(
      (item) => item.doctorName?.trim() === normalizedName,
    )
  );
}

function buildDoctorActivity(
  patient: Patient,
  doctorName: string,
): DoctorActivity | null {
  const attributedItems = getAttributedItems(patient, doctorName);
  const recordMatchesDoctor = (patient.doctorName ?? "")
    .split(/[،,]/)
    .some((name) => name.trim() === doctorName.trim());
  if (attributedItems.length === 0 && !recordMatchesDoctor) return null;

  const sourceItems =
    attributedItems.length > 0
      ? attributedItems
      : [
          {
            name: patient.service,
            category:
              /supply|مستلزمات/i.test(
                `${patient.category ?? ""} ${patient.service}`,
              )
                ? "supply"
                : patient.category,
            quantity: patient.quantity,
            unitPrice: patient.unitPrice,
            totalPrice: Number(patient.totalPrice ?? patient.price),
          },
        ];
  const savedTotal = Number(patient.totalPrice ?? patient.price);
  const items = sourceItems
    .map((item) => {
      const quantity =
        Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0
          ? Number(item.quantity)
          : 1;
      const explicitTotal =
        item.totalPrice !== undefined &&
        Number.isFinite(Number(item.totalPrice))
          ? Number(item.totalPrice)
          : undefined;
      const rawUnitPrice =
        item.unitPrice !== undefined && Number.isFinite(Number(item.unitPrice))
          ? Number(item.unitPrice)
          : undefined;
      const totalPrice =
        explicitTotal ??
        (rawUnitPrice !== undefined
          ? Math.round(rawUnitPrice * quantity * 100) / 100
          : sourceItems.length === 1 && Number.isFinite(savedTotal)
            ? savedTotal
            : undefined);
      const unitPrice =
        rawUnitPrice ??
        (totalPrice !== undefined ? totalPrice / quantity : undefined);

      return {
        ...item,
        quantity,
        unitPrice,
        totalPrice,
        normalizedCategory: normalizeCategory(item.category, patient),
      };
    })
    .filter((item) => item.normalizedCategory !== "supply");
  if (items.length === 0) return null;
  const status = getPatientStatus(patient);
  const lineTotals = items.map(itemTotal);
  const total =
    status === "refunded" || status === "pending"
      ? 0
      : lineTotals.every((amount): amount is number => amount !== null)
        ? Math.round(
            lineTotals.reduce((sum, amount) => sum + amount, 0) * 100,
          ) / 100
        : sourceItems.length === 1 &&
            items.length === 1 &&
            Number.isFinite(savedTotal)
          ? savedTotal
          : lineTotals.reduce<number>(
              (sum, amount) => sum + (amount ?? 0),
              0,
            );

  return {
    patient,
    items,
    status,
    total,
  };
}

export default function DoctorProfileClient({
  doctorId,
}: {
  doctorId: string;
}) {
  const router = useRouter();
  const t = useTranslations();
  const { direction, language } = useLanguage();
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState("");

  useEffect(() => {
    let active = true;
    let listening = false;
    const refreshRecords = () => {
      if (!active) return;
      try {
        const doctors = readLocalRecords<Doctor>("doctors");
        setDoctor(doctors.find((item) => item.id === doctorId) ?? null);
        setPatients(readLocalRecords<Patient>("patients").reverse());
        setProfileError("");
      } catch (error) {
        console.error("Unable to load doctor activity from clinic records.", error);
        setProfileError(t("doctors.profileLoadFailed"));
      }
    };

    getCurrentProfile()
      .then((profile) => {
        if (!active) return;
        if (!profile) {
          navigateTo("/login", () => router.replace("/login"));
          return;
        }
        cacheProfile(profile);
        refreshRecords();
        window.addEventListener("clinic-data-updated", refreshRecords);
        window.addEventListener("focus", refreshRecords);
        listening = true;
        setLoading(false);
      })
      .catch((error: unknown) => {
        console.error("Unable to load the signed-in user.", error);
        if (active) {
          setProfileError(t("doctors.profileLoadFailed"));
          setLoading(false);
        }
      });

    return () => {
      active = false;
      if (listening) {
        window.removeEventListener("clinic-data-updated", refreshRecords);
        window.removeEventListener("focus", refreshRecords);
      }
    };
  }, [doctorId, router, t]);

  const today = getLocalDateString();
  const isPresentToday = doctor
    ? patients.some(
        (patient) =>
          normalizeDate(patient.date) === today &&
          patientHasDoctorActivity(patient, doctor.name),
      )
    : false;
  const activities = useMemo(
    () =>
      doctor
        ? patients
            .filter((patient) => normalizeDate(patient.date) === today)
            .map((patient) => buildDoctorActivity(patient, doctor.name))
            .filter((activity): activity is DoctorActivity => activity !== null)
        : [],
    [doctor, patients, today],
  );
  const consultationCount = activities.reduce(
    (sum, activity) =>
      sum +
      activity.items
        .filter(
          (item) =>
            item.normalizedCategory === "consultation" ||
            item.normalizedCategory === "emergency",
        )
        .reduce(
          (quantity, item) =>
            quantity +
            (Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0
              ? Number(item.quantity)
              : 1),
          0,
        ),
    0,
  );
  const additionalServiceCount = activities.reduce(
    (sum, activity) =>
      sum +
      activity.items
        .filter(
          (item) =>
            item.normalizedCategory !== "consultation" &&
            item.normalizedCategory !== "emergency",
        )
        .reduce(
          (quantity, item) =>
            quantity +
            (Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0
              ? Number(item.quantity)
              : 1),
          0,
        ),
    0,
  );
  const todayRevenue =
    Math.round(
      activities.reduce((sum, activity) => sum + activity.total, 0) * 100,
    ) / 100;
  const commissionPercentage =
    typeof doctor?.commissionPercentage === "number" &&
    Number.isFinite(doctor.commissionPercentage)
      ? Math.min(100, Math.max(0, doctor.commissionPercentage))
      : 50;
  const minDailyGuarantee =
    typeof doctor?.minDailyGuarantee === "number" &&
    Number.isFinite(doctor.minDailyGuarantee)
      ? Math.max(0, doctor.minDailyGuarantee)
      : 400;
  const doctorShare = (todayRevenue * commissionPercentage) / 100;
  const dailyMinimumDifference = isPresentToday
    ? Math.max(0, minDailyGuarantee - doctorShare)
    : 0;
  const todayFinalDue = isPresentToday
    ? Math.max(doctorShare, minDailyGuarantee)
    : 0;
  const workingDaysLabel =
    formatDoctorWorkingDays(
      doctor?.workingDays,
      t,
      language === "ar" ? "، " : ", ",
    ) || t("doctors.scheduleNotSet");
  const workingHours = normalizeDoctorWorkingHours(doctor?.workingHours);
  const workingHoursLabel =
    workingHours.start && workingHours.end
      ? `${workingHours.start} - ${workingHours.end}`
      : t("doctors.scheduleNotSet");

  if (loading) {
    return (
      <main
        dir={direction}
        className="flex min-h-screen items-center justify-center bg-gray-100 p-6"
      >
        <p role="status">{t("common.loadingPleaseWait")}</p>
      </main>
    );
  }

  if (profileError) {
    return (
      <main
        dir={direction}
        className="flex min-h-screen items-center justify-center bg-gray-100 p-6"
      >
        <div className="rounded-xl bg-white p-6 text-center shadow">
          <p role="alert" className="mb-4 text-red-700">
            {profileError}
          </p>
          <Link href="/" className="font-semibold text-blue-700 underline">
            {t("doctors.backHome")}
          </Link>
        </div>
      </main>
    );
  }

  if (!doctor) {
    return (
      <main
        dir={direction}
        className="flex min-h-screen items-center justify-center bg-gray-100 p-6"
      >
        <div className="rounded-xl bg-white p-6 text-center shadow">
          <p className="mb-4 text-gray-700">{t("doctors.profileNotFound")}</p>
          <Link href="/" className="font-semibold text-blue-700 underline">
            {t("doctors.backHome")}
          </Link>
        </div>
      </main>
    );
  }

  const statusStyles: Record<PatientStatus, string> = {
    paid: "bg-green-100 text-green-800",
    refunded: "bg-red-100 text-red-800",
    swapped: "bg-amber-100 text-amber-800",
    pending: "bg-gray-100 text-gray-700",
  };

  return (
    <main dir={direction} className="min-h-screen bg-gray-100 p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {t("doctors.profileTitle")}: {doctor.name}
            </h1>
            <p className="mt-1 text-sm text-gray-600">{doctor.specialty}</p>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-100"
          >
            {t("doctors.backHome")}
          </Link>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.specialty")}</p>
            <p className="mt-1 font-bold text-gray-900">{doctor.specialty}</p>
          </div>
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.phone")}</p>
            <p className="mt-1 font-bold text-gray-900">{doctor.phone || "—"}</p>
          </div>
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.room")}</p>
            <p className="mt-1 font-bold text-gray-900">{doctor.room || "—"}</p>
          </div>
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.consultationPrice")}</p>
            <p className="mt-1 font-bold text-gray-900">
              {doctor.consultationPrice ?? doctor.price}{" "}
              {t("common.currency")}
            </p>
          </div>
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.examinationPrice")}</p>
            <p className="mt-1 font-bold text-gray-900">
              {doctor.examinationPrice ?? doctor.price}{" "}
              {t("common.currency")}
            </p>
          </div>
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.workingDays")}</p>
            <p className="mt-1 font-bold text-gray-900">{workingDaysLabel}</p>
            <p className="mt-2 text-sm text-gray-600">
              {t("doctors.workingHours")}
            </p>
            <p className="mt-1 font-bold text-gray-900">{workingHoursLabel}</p>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.totalConsultations")}</p>
            <p className="mt-2 text-2xl font-bold text-blue-700">
              {consultationCount}
            </p>
          </div>
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.additionalServices")}</p>
            <p className="mt-2 text-2xl font-bold text-indigo-700">
              {additionalServiceCount}
            </p>
          </div>
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-600">{t("doctors.todayRevenue")}</p>
            <p className="mt-2 text-2xl font-bold text-green-700">
              {todayRevenue.toLocaleString(
                language === "ar" ? "ar-EG" : "en-US",
                { maximumFractionDigits: 2 },
              )}{" "}
              {t("common.currency")}
            </p>
          </div>
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-600">
              {t("doctors.doctorShare")} ({commissionPercentage}%)
            </p>
            <p className="mt-2 text-2xl font-bold text-indigo-700">
              {doctorShare.toLocaleString(
                language === "ar" ? "ar-EG" : "en-US",
                { maximumFractionDigits: 2 },
              )}{" "}
              {t("common.currency")}
            </p>
          </div>
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-600">
              {t("doctors.minDailyGuarantee")}
            </p>
            <p className="mt-2 text-2xl font-bold text-amber-700">
              {minDailyGuarantee.toLocaleString(
                language === "ar" ? "ar-EG" : "en-US",
                { maximumFractionDigits: 2 },
              )}{" "}
              {t("common.currency")}
            </p>
            {!isPresentToday && (
              <p className="mt-1 text-xs text-gray-500">
                {t("doctors.guaranteeNoPresence")}
              </p>
            )}
          </div>
          <div className="rounded-xl bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-600">
              {t("doctors.finalDue")}
            </p>
            <p className="mt-2 text-2xl font-bold text-green-700">
              {todayFinalDue.toLocaleString(
                language === "ar" ? "ar-EG" : "en-US",
                { maximumFractionDigits: 2 },
              )}{" "}
              {t("common.currency")}
            </p>
          </div>
        </section>
        {dailyMinimumDifference > 0 && (
          <p
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 p-4 font-semibold text-amber-900"
          >
            {t("doctors.minimumGuaranteeWarning")
              .replace(
                "{name}",
                doctor.name,
              )
              .replace(
                "{minimum}",
                minDailyGuarantee.toLocaleString(
                  language === "ar" ? "ar-EG" : "en-US",
                  { maximumFractionDigits: 2 },
                ),
              )
              .replace(
                "{difference}",
                dailyMinimumDifference.toLocaleString(
                  language === "ar" ? "ar-EG" : "en-US",
                  { maximumFractionDigits: 2 },
                ),
              )}
          </p>
        )}

        <section className="overflow-hidden rounded-xl bg-white shadow-sm">
          <div className="border-b p-5">
            <h2 className="text-xl font-bold text-gray-900">
              {t("doctors.todayActivity")}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-start">
              <thead>
                <tr className="bg-gray-50 text-sm text-gray-700">
                  <th className="p-3">{t("doctors.patientColumn")}</th>
                  <th className="p-3">{t("doctors.servicesColumn")}</th>
                  <th className="p-3">{t("doctors.statusColumn")}</th>
                  <th className="p-3">{t("doctors.dateColumn")}</th>
                  <th className="p-3">{t("doctors.timeColumn")}</th>
                  <th className="p-3">{t("doctors.totalColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {activities.map((activity) => (
                  <tr key={activity.patient.id} className="border-t align-top">
                    <td className="p-3">
                      <div className="font-semibold text-gray-900">
                        {activity.patient.name}
                      </div>
                      <div className="text-sm text-gray-600">
                        {activity.patient.phone || "—"}
                      </div>
                    </td>
                    <td className="max-w-md p-3 text-sm">
                      {categoryOrder.map((category) => {
                        const categoryItems = activity.items.filter(
                          (item) => item.normalizedCategory === category,
                        );
                        if (categoryItems.length === 0) return null;
                        return (
                          <p key={category} className="mb-1 last:mb-0">
                            <strong>{t(categoryLabels[category])}: </strong>
                            <span className="block space-y-1 ps-2">
                              {categoryItems.map((item, index) => (
                                <span
                                  key={`${item.name || "service"}-${index}`}
                                  className="block"
                                >
                                  <span className="font-medium">
                                    {item.name || activity.patient.service}
                                  </span>
                                  <span className="block text-xs text-gray-600">
                                    {t("dashboard.quantity")}: {item.quantity}{" "}
                                    × {item.unitPrice ?? "—"}{" "}
                                    {t("common.currency")} ={" "}
                                    {item.totalPrice ?? "—"}{" "}
                                    {t("common.currency")}
                                  </span>
                                </span>
                              ))}
                              <span className="block text-xs font-semibold">
                                {t("doctors.categorySubtotal")}:{" "}
                                {Math.round(
                                  categoryItems.reduce(
                                    (subtotal, item) =>
                                      subtotal + (item.totalPrice ?? 0),
                                    0,
                                  ) * 100,
                                ) / 100}{" "}
                                {t("common.currency")}
                              </span>
                            </span>
                          </p>
                        );
                      })}
                    </td>
                    <td className="p-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[activity.status]}`}
                      >
                        {t(statusLabels[activity.status])}
                      </span>
                    </td>
                    <td className="whitespace-nowrap p-3 text-sm text-gray-600">
                      {activity.patient.date}
                    </td>
                    <td className="whitespace-nowrap p-3 text-sm text-gray-600">
                      {activity.patient.time}
                    </td>
                    <td className="whitespace-nowrap p-3 font-semibold">
                      {activity.total} {t("common.currency")}
                    </td>
                  </tr>
                ))}
                {activities.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-gray-500">
                      {t("doctors.noActivityToday")}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t bg-gray-50 font-bold text-gray-900">
                  <td colSpan={5} className="p-3 text-end">
                    {t("doctors.totalCollected")}
                  </td>
                  <td className="whitespace-nowrap p-3">
                    {todayRevenue.toLocaleString(
                      language === "ar" ? "ar-EG" : "en-US",
                      { maximumFractionDigits: 2 },
                    )}{" "}
                    {t("common.currency")}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
