"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCurrentProfile,
} from "@/lib/auth";
import { readLocalRecords, saveLocalRecords } from "@/lib/clinic-sync";
import {
  doctorWorkingDayOptions,
  normalizeDoctorWorkingDays,
  normalizeDoctorWorkingHours,
  type DoctorWorkingDay,
  type DoctorWorkingHours,
} from "@/lib/doctor-schedule";
import { navigateTo } from "@/lib/navigation";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import {
  useLanguage,
  useTranslations,
  type TranslationKey,
} from "@/components/LanguageProvider";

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

const specialtyTranslationKeys: Record<string, TranslationKey> = {
  "باطنة عامة": "doctors.generalInternal",
  "قلب وأوعية دموية": "doctors.cardiology",
  "جهاز هضمي وكبد": "doctors.gastroenterology",
  "صدر وحساسية": "doctors.pulmonology",
  كلى: "doctors.nephrology",
  "غدد صماء وسكر": "doctors.endocrinology",
  "روماتيزم ومناعة": "doctors.rheumatology",
  أورام: "doctors.oncology",
  "أمراض دم": "doctors.hematology",
  "جراحة عامة": "doctors.generalSurgery",
  عظام: "doctors.orthopedics",
  "جراحة مخ وأعصاب": "doctors.neurosurgery",
  "جراحة قلب وصدر": "doctors.cardiothoracicSurgery",
  "جراحة أوعية دموية": "doctors.vascularSurgery",
  "جراحة مسالك بولية": "doctors.urologySurgery",
  "جراحة تجميل": "doctors.plasticSurgery",
  أطفال: "doctors.pediatrics",
  "نساء وتوليد": "doctors.obstetricsGynecology",
  عيون: "doctors.ophthalmology",
  "أنف وأذن وحنجرة": "doctors.otorhinolaryngology",
  "جلدية وتناسلية": "doctors.dermatology",
  "مسالك بولية": "doctors.urology",
  أسنان: "doctors.dentistry",
  "نفسية وعصبية": "doctors.psychiatry",
  تخاطب: "doctors.speechTherapy",
  "علاج طبيعي": "doctors.physiotherapy",
  "تغذية علاجية": "doctors.clinicalNutrition",
};

export default function DoctorsPage() {
  const router = useRouter();
  const { isNavigating, navigate } = useSafeNavigation();
  const t = useTranslations();
  const { direction } = useLanguage();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [profileError, setProfileError] = useState("");
  const [userRole, setUserRole] = useState<"admin" | "employee" | null>(null);
  const [room, setRoom] = useState("");
  const [editingDoctorId, setEditingDoctorId] = useState<string | null>(null);

  // حالات الإدخال
  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("باطنة عامة");
  const [phone, setPhone] = useState("");
  const [consultationPrice, setConsultationPrice] = useState("");
  const [examinationPrice, setExaminationPrice] = useState("");
  const [commissionPercentage, setCommissionPercentage] = useState("50");
  const [minDailyGuarantee, setMinDailyGuarantee] = useState("400");
  const [workingDays, setWorkingDays] = useState<DoctorWorkingDay[]>([]);
  const [workingHoursStart, setWorkingHoursStart] = useState("");
  const [workingHoursEnd, setWorkingHoursEnd] = useState("");
  const [isEmergency, setIsEmergency] = useState(false);

  // تحميل قائمة الأطباء عند فتح الصفحة
  useEffect(() => {
    let active = true;
    const refreshDoctors = () => {
      setDoctors(readLocalRecords<Doctor>("doctors"));
    };

    window.addEventListener("clinic-data-updated", refreshDoctors);
    getCurrentProfile()
      .then((profile) => {
        if (!active) return;
        if (!profile) {
          navigateTo("/login", () => router.replace("/login"));
          return;
        }
        cacheProfile(profile);
        setUserRole(profile.role);
        refreshDoctors();
      })
      .catch((error: unknown) => {
        console.error("Unable to load the signed-in user.", error);
        if (active) setProfileError(t("common.authCheckFailed"));
      });

    return () => {
      active = false;
      window.removeEventListener("clinic-data-updated", refreshDoctors);
    };
  }, [router, t]);

  const resetDoctorForm = () => {
    setName("");
    setSpecialty("باطنة عامة");
    setPhone("");
    setConsultationPrice("");
    setExaminationPrice("");
    setCommissionPercentage("50");
    setMinDailyGuarantee("400");
    setWorkingDays([]);
    setWorkingHoursStart("");
    setWorkingHoursEnd("");
    setRoom("");
    setIsEmergency(false);
    setEditingDoctorId(null);
  };

  const handleSaveDoctor = (e: React.FormEvent) => {
    e.preventDefault();
    if (userRole !== "admin") return;
    const parsedConsultationPrice = Number(consultationPrice);
    const parsedExaminationPrice = Number(examinationPrice);
    const parsedCommissionPercentage =
      commissionPercentage.trim() === "" ? 50 : Number(commissionPercentage);
    const parsedMinDailyGuarantee =
      minDailyGuarantee.trim() === "" ? 400 : Number(minDailyGuarantee);
    if (
      !name.trim() ||
      consultationPrice.trim() === "" ||
      examinationPrice.trim() === "" ||
      !Number.isFinite(parsedConsultationPrice) ||
      parsedConsultationPrice < 0 ||
      !Number.isFinite(parsedExaminationPrice) ||
      parsedExaminationPrice < 0
    ) {
      alert(t("doctors.required"));
      return;
    }
    if (
      !Number.isFinite(parsedCommissionPercentage) ||
      parsedCommissionPercentage < 0 ||
      parsedCommissionPercentage > 100 ||
      !Number.isFinite(parsedMinDailyGuarantee) ||
      parsedMinDailyGuarantee < 0
    ) {
      alert(t("doctors.compensationInvalid"));
      return;
    }
    if (Boolean(workingHoursStart) !== Boolean(workingHoursEnd)) {
      alert(t("doctors.workingHoursIncomplete"));
      return;
    }

    const savedDoctor: Doctor = {
      id: editingDoctorId ?? crypto.randomUUID(),
      name,
      specialty,
      phone,
      price: parsedExaminationPrice,
      consultationPrice: parsedConsultationPrice,
      examinationPrice: parsedExaminationPrice,
      commissionPercentage: parsedCommissionPercentage,
      minDailyGuarantee: parsedMinDailyGuarantee,
      workingDays: normalizeDoctorWorkingDays(workingDays),
      workingHours:
        workingHoursStart && workingHoursEnd
          ? { start: workingHoursStart, end: workingHoursEnd }
          : undefined,
      room,
      is_emergency: isEmergency,
    };

    const updated = editingDoctorId
      ? doctors.map((doctor) =>
          doctor.id === editingDoctorId ? savedDoctor : doctor,
        )
      : [...doctors, savedDoctor];
    setDoctors(updated);
    saveLocalRecords("doctors", updated);
    resetDoctorForm();
  };

  const editDoctor = (doctor: Doctor) => {
    if (userRole !== "admin") return;
    setEditingDoctorId(doctor.id);
    setName(doctor.name);
    setSpecialty(doctor.specialty);
    setPhone(doctor.phone);
    setConsultationPrice(
      String(doctor.consultationPrice ?? doctor.price),
    );
    setExaminationPrice(String(doctor.examinationPrice ?? doctor.price));
    setCommissionPercentage(
      String(doctor.commissionPercentage ?? 50),
    );
    setMinDailyGuarantee(String(doctor.minDailyGuarantee ?? 400));
    setWorkingDays(normalizeDoctorWorkingDays(doctor.workingDays));
    const workingHours = normalizeDoctorWorkingHours(doctor.workingHours);
    setWorkingHoursStart(workingHours.start);
    setWorkingHoursEnd(workingHours.end);
    setRoom(doctor.room);
    setIsEmergency(Boolean(doctor.is_emergency));
  };

  const deleteDoctor = (id: string) => {
    if (userRole !== "admin") return;
    if (confirm(t("doctors.deleteConfirm"))) {
      const updated = doctors.filter((d) => d.id !== id);
      setDoctors(updated);
      saveLocalRecords("doctors", updated);
      if (editingDoctorId === id) resetDoctorForm();
    }
  };

  if (profileError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6">
        <div className="rounded-xl bg-white p-6 text-center shadow">
          <p role="alert" className="mb-4 text-red-700">
            {profileError}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white"
          >
            {t("common.retry")}
          </button>
        </div>
      </main>
    );
  }

  if (userRole === "employee") {
    return (
      <main
        dir={direction}
        className="flex min-h-screen items-center justify-center bg-gray-100 p-6"
      >
        <div className="space-y-4 rounded-xl bg-white p-6 text-center shadow">
          <p role="alert" className="text-red-700">
            {t("doctors.adminOnly")}
          </p>
          <button
            type="button"
            disabled={isNavigating}
            onClick={() => navigate("/")}
            className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {t("doctors.backHome")}
          </button>
        </div>
      </main>
    );
  }

  if (userRole !== "admin") {
    return (
      <main
        dir={direction}
        className="flex min-h-screen items-center justify-center bg-gray-100 p-6"
      >
        <p role="status">{t("common.loadingPleaseWait")}</p>
      </main>
    );
  }

  return (
    <div dir={direction} className="min-h-screen bg-gray-100 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex justify-between items-center bg-white p-4 rounded-xl shadow-sm">
          <h1 className="text-2xl font-bold text-gray-800">
            {t("doctors.title")}
          </h1>
          <button
            type="button"
            disabled={isNavigating}
            onClick={() => navigate("/")}
            aria-label={t("doctors.backHome")}
            className="min-h-10 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 transition-transform hover:bg-blue-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-900/60"
          >
            {t("doctors.backHome")}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* نموذج الإضافة */}
          <div className="bg-white p-6 rounded-xl shadow-md h-fit">
            <h2 className="text-xl font-bold mb-4">
              {editingDoctorId ? t("doctors.editTitle") : t("doctors.addTitle")}
            </h2>
            <form onSubmit={handleSaveDoctor} className="space-y-4">
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.name")}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder={t("doctors.namePlaceholder")}
                />
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.specialty")}
                </label>
                <select
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  className="w-full border rounded-lg p-2"
                >
                  <optgroup label={t("doctors.internalSpecialties")}>
                    <option value="باطنة عامة">{t("doctors.generalInternal")}</option>
                    <option value="قلب وأوعية دموية">{t("doctors.cardiology")}</option>
                    <option value="جهاز هضمي وكبد">{t("doctors.gastroenterology")}</option>
                    <option value="صدر وحساسية">{t("doctors.pulmonology")}</option>
                    <option value="كلى">{t("doctors.nephrology")}</option>
                    <option value="غدد صماء وسكر">{t("doctors.endocrinology")}</option>
                    <option value="روماتيزم ومناعة">{t("doctors.rheumatology")}</option>
                    <option value="أورام">{t("doctors.oncology")}</option>
                    <option value="أمراض دم">{t("doctors.hematology")}</option>
                  </optgroup>
                  <optgroup label={t("doctors.surgicalSpecialties")}>
                    <option value="جراحة عامة">{t("doctors.generalSurgery")}</option>
                    <option value="عظام">{t("doctors.orthopedics")}</option>
                    <option value="جراحة مخ وأعصاب">{t("doctors.neurosurgery")}</option>
                    <option value="جراحة قلب وصدر">{t("doctors.cardiothoracicSurgery")}</option>
                    <option value="جراحة أوعية دموية">{t("doctors.vascularSurgery")}</option>
                    <option value="جراحة مسالك بولية">{t("doctors.urologySurgery")}</option>
                    <option value="جراحة تجميل">{t("doctors.plasticSurgery")}</option>
                  </optgroup>
                  <optgroup label={t("doctors.otherSpecialties")}>
                    <option value="أطفال">{t("doctors.pediatrics")}</option>
                    <option value="نساء وتوليد">{t("doctors.obstetricsGynecology")}</option>
                    <option value="عيون">{t("doctors.ophthalmology")}</option>
                    <option value="أنف وأذن وحنجرة">{t("doctors.otorhinolaryngology")}</option>
                    <option value="جلدية وتناسلية">{t("doctors.dermatology")}</option>
                    <option value="مسالك بولية">{t("doctors.urology")}</option>
                    <option value="أسنان">{t("doctors.dentistry")}</option>
                    <option value="نفسية وعصبية">{t("doctors.psychiatry")}</option>
                    <option value="تخاطب">{t("doctors.speechTherapy")}</option>
                    <option value="علاج طبيعي">{t("doctors.physiotherapy")}</option>
                    <option value="تغذية علاجية">{t("doctors.clinicalNutrition")}</option>
                  </optgroup>
                </select>
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.phone")}
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder={t("doctors.phonePlaceholder")}
                />
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.consultationPrice")}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={consultationPrice}
                  onChange={(e) => setConsultationPrice(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder={t("doctors.pricePlaceholder")}
                />
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.examinationPrice")}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={examinationPrice}
                  onChange={(e) => setExaminationPrice(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder={t("doctors.pricePlaceholder")}
                />
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.commissionPercentage")}
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={commissionPercentage}
                  onChange={(e) => setCommissionPercentage(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder="50"
                />
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.minDailyGuaranteeInput")}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={minDailyGuarantee}
                  onChange={(e) => setMinDailyGuarantee(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder="400"
                />
              </div>
              <fieldset className="rounded-lg border p-3 dark:border-gray-600">
                <legend className="px-1 font-semibold text-gray-700 dark:text-gray-200">
                  {t("doctors.workingDays")}
                </legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {doctorWorkingDayOptions.map(({ value, label }) => (
                    <label
                      key={value}
                      className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
                    >
                      <input
                        type="checkbox"
                        checked={workingDays.includes(value)}
                        onChange={(event) =>
                          setWorkingDays((currentDays) =>
                            event.target.checked
                              ? normalizeDoctorWorkingDays([
                                  ...currentDays,
                                  value,
                                ])
                              : currentDays.filter((day) => day !== value),
                          )
                        }
                        className="h-4 w-4"
                      />
                      {t(label)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="doctor-working-hours-start"
                    className="mb-1 block font-semibold text-gray-700 dark:text-gray-200"
                  >
                    {t("doctors.fromTime")}
                  </label>
                  <input
                    id="doctor-working-hours-start"
                    type="time"
                    value={workingHoursStart}
                    onChange={(event) =>
                      setWorkingHoursStart(event.target.value)
                    }
                    className="w-full rounded-lg border p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="doctor-working-hours-end"
                    className="mb-1 block font-semibold text-gray-700 dark:text-gray-200"
                  >
                    {t("doctors.toTime")}
                  </label>
                  <input
                    id="doctor-working-hours-end"
                    type="time"
                    value={workingHoursEnd}
                    onChange={(event) => setWorkingHoursEnd(event.target.value)}
                    className="w-full rounded-lg border p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("doctors.room")}
                </label>
                <input
                  type="text"
                  value={room}
                  onChange={(e) => setRoom(e.target.value)}
                  className="w-full border rounded-lg p-2"
                  placeholder={t("doctors.roomPlaceholder")}
                />
              </div>
              <label className="flex items-center gap-2 font-semibold text-gray-700">
                <input
                  type="checkbox"
                  checked={isEmergency}
                  onChange={(event) => setIsEmergency(event.target.checked)}
                  className="h-4 w-4"
                />
                {t("doctors.emergencyDoctor")}
              </label>
              <button
                type="submit"
                className="w-full bg-blue-600 text-white font-bold py-2 rounded-lg"
              >
                {editingDoctorId ? t("doctors.update") : t("doctors.save")}
              </button>
              {editingDoctorId && (
                <button
                  type="button"
                  onClick={resetDoctorForm}
                  className="w-full rounded-lg border py-2 font-semibold"
                >
                  {t("common.cancel")}
                </button>
              )}
            </form>
          </div>

          {/* جدول عرض الأطباء */}
          <div className="md:col-span-2 bg-white p-6 rounded-xl shadow-md">
            <h2 className="text-xl font-bold mb-4">{t("doctors.listTitle")}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-start">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="p-3 border-b">{t("doctors.nameColumn")}</th>
                    <th className="p-3 border-b">{t("doctors.specialtyColumn")}</th>
                    <th className="p-3 border-b">{t("doctors.roomColumn")}</th>
                    <th className="p-3 border-b">{t("doctors.consultationPrice")}</th>
                    <th className="p-3 border-b">{t("doctors.examinationPrice")}</th>
                    <th className="p-3 border-b">{t("doctors.emergencyColumn")}</th>
                    <th className="p-3 border-b">{t("doctors.actionsColumn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {doctors.map((doc) => (
                    <tr key={doc.id} className="hover:bg-gray-50 border-b">
                      <td className="p-3 font-semibold">{doc.name}</td>
                      <td className="p-3 text-gray-600">
                        {specialtyTranslationKeys[doc.specialty]
                          ? t(specialtyTranslationKeys[doc.specialty])
                          : doc.specialty}
                      </td>
                      <td className="p-3 text-gray-600">{doc.room}</td>
                      <td className="p-3 font-bold text-green-600">
                        {doc.consultationPrice ?? doc.price} ج.م
                      </td>
                      <td className="p-3 font-bold text-green-600">
                        {doc.examinationPrice ?? doc.price} ج.م
                      </td>
                      <td className="p-3">
                        {doc.is_emergency ? t("doctors.emergencyYes") : t("doctors.emergencyNo")}
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          disabled={isNavigating}
                          onClick={() =>
                            navigate(`/doctors/${encodeURIComponent(doc.id)}`)
                          }
                          className="me-3 text-green-700 hover:underline disabled:opacity-50"
                        >
                          {t("doctors.viewProfile")}
                        </button>
                        <button
                          type="button"
                          onClick={() => editDoctor(doc)}
                          className="me-3 text-blue-600 hover:underline"
                        >
                          {t("doctors.edit")}
                        </button>
                        <button
                          onClick={() => deleteDoctor(doc.id)}
                          className="text-red-500 hover:underline"
                        >
                          {t("doctors.delete")}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {doctors.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center p-4 text-gray-500">
                        {t("doctors.noDoctors")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
