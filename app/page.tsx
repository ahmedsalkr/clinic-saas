"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  clearCachedProfile,
  getCurrentProfile,
} from "@/lib/auth";
import {
  getStationId,
  mergeRealtimeClinicRecord,
  readLocalRecords,
  saveLocalRecords,
} from "@/lib/clinic-sync";
import { navigateTo } from "@/lib/navigation";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import { useNavigationLoading } from "@/lib/navigation-context";
import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import { syncClinicNow } from "@/app/offline-sync";
import {
  fetchClinicServices,
  getClinicServiceDisplayName,
  readCachedClinicServices,
  type ClinicService,
  type ClinicServiceType,
} from "@/lib/clinic-services";
import {
  useLanguage,
  useTranslations,
  type TranslationKey,
} from "@/components/LanguageProvider";
import {
  labTests,
  medicalSupplies,
} from "@/lib/medical-data";
import { getLocalDateString } from "@/lib/utils";

interface Patient {
  id: string;
  name: string;
  phone: string;
  age: string;
  service: string;
  price: string;
  queueNumber: number | string;
  date: string;
  time: string;
  doctorName?: string;
  procedureDetails?: string;
  room?: string;
  category?: string;
  quantity?: number;
  unitPrice?: number;
  totalPrice?: number;
  items?: SelectedItem[];
  addedBy?: string;
  paymentMethod?: string;
}

interface SelectedItem {
  id: string;
  name: string;
  unitPrice: number;
  quantity: number;
  type: ClinicServiceType;
}

interface Doctor {
  id: string;
  name: string;
  specialty: string;
  phone: string;
  price: number;
  room: string;
  is_emergency?: boolean;
}

function translateProcedureOption(
  option: string,
  t: (key: TranslationKey) => string,
) {
  const keys: Record<string, TranslationKey> = {
    "خياطة جرح ٥ غرز": "dashboard.procedureSutures",
    "إزالة دمل": "dashboard.procedureAbscess",
    "تنظيف جرح": "dashboard.procedureCleanWound",
    "تغيير ضمادة": "dashboard.procedureDressing",
    "صورة دم كاملة CBC": "dashboard.procedureCbc",
    "سكر صائم": "dashboard.procedureFastingGlucose",
    "وظائف كبد": "dashboard.procedureLiverTests",
    "غيار جروح": "dashboard.procedureWoundCare",
    "صرف مستلزمات طبية": "dashboard.procedureSupplies",
  };
  const key = keys[option];
  return key ? t(key) : option;
}

function translateServiceLabel(
  service: string,
  language: "ar" | "en",
  t: (key: TranslationKey) => string,
) {
  if (language === "ar") return service;
  if (service === "طوارئ") return t("dashboard.emergency");
  if (service === "معمل") return t("dashboard.lab");
  if (service === "مستلزمات") return t("dashboard.supplies");
  if (service === "تم الاسترجاع") return t("dashboard.refunded");
  if (service.startsWith("كشف ")) {
    return `${t("dashboard.consultation")} ${service.slice(4)}`;
  }
  const catalogItem = [...labTests, ...medicalSupplies].find(
    (item) => item.ar === service,
  );
  return catalogItem?.en ?? service;
}

function translatePaymentMethod(
  method: string,
  t: (key: TranslationKey) => string,
) {
  const keys: Record<string, TranslationKey> = {
    كاش: "dashboard.cash",
    فيزا: "admin.paymentCard",
    انستاباي: "admin.paymentInstapay",
    "محفظة إلكترونية": "admin.paymentWallet",
    "تحويل بنكي": "dashboard.bankTransfer",
  };
  const key = keys[method];
  return key ? t(key) : method;
}

function calculateServiceTotal(quantity: number, unitPrice: number) {
  return Math.round(quantity * unitPrice * 100) / 100;
}

export default function Home() {
  const router = useRouter();
  const { isNavigating, navigate } = useSafeNavigation();
  const { beginLoading } = useNavigationLoading();
  const t = useTranslations();
  const { language, direction } = useLanguage();
  const [activeTab, setActiveTab] = useState<"register" | "list">("register");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [selectedRoom, setSelectedRoom] = useState("");
  const [todayDate, setTodayDate] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [userRole, setUserRole] = useState<"admin" | "employee" | null>(null);
  const [loginTime, setLoginTime] = useState("");
  const [clinicName, setClinicName] = useState("");
  const [clinicPhone, setClinicPhone] = useState("");
  const [clinicAddress, setClinicAddress] = useState("");
  const [clinicLogoUrl, setClinicLogoUrl] = useState<string | null>(null);
  const [profileLoadError, setProfileLoadError] = useState("");
  const [isSavingPatient, setIsSavingPatient] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const patientSubmitStarted = useRef(false);
  const signOutStarted = useRef(false);
  // حالات إدخال المريض
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [serviceType, setServiceType] = useState("كشف بطن");
  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
  const [customItemName, setCustomItemName] = useState("");
  const [customItemPrice, setCustomItemPrice] = useState("");
  const [customItemType, setCustomItemType] =
    useState<ClinicServiceType>("service");
  const [showCustomItemForm, setShowCustomItemForm] = useState(false);
  const [totalPrice, setTotalPrice] = useState("");
  const [selectedDoctorName, setSelectedDoctorName] = useState("");
  const [procedureDetails, setProcedureDetails] = useState("");

  // حالات القوائم
  const [printData, setPrintData] = useState<Patient | null>(null);
  const [patientsList, setPatientsList] = useState<Patient[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [clinicServices, setClinicServices] = useState<ClinicService[]>([]);
  const [serviceCatalogError, setServiceCatalogError] = useState("");

  // حالة لإظهار الاقتراحات
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("كاش");

  useEffect(() => {
    let active = true;
    let refreshClinicCatalog: (() => void) | null = null;
    const refreshTodayDate = () => setTodayDate(getLocalDateString());
    refreshTodayDate();
    window.addEventListener("focus", refreshTodayDate);
    let realtimeChannel: ReturnType<
      ReturnType<typeof getSupabaseClient>["channel"]
    > | null = null;
    const refreshLocalData = () => {
      setPatientsList(readLocalRecords<Patient>("patients").reverse());
      setDoctors(readLocalRecords<Doctor>("doctors"));
    };

    window.addEventListener("clinic-data-updated", refreshLocalData);
    getCurrentProfile()
      .then((profile) => {
        if (!active) return;
        if (!profile) {
          navigateTo("/login", () => router.replace("/login"));
          return;
        }
        cacheProfile(profile);
        setDisplayName(profile.fullName);
        setUserRole(profile.role);
        setClinicName(profile.clinicName);
        setClinicPhone(profile.clinicPhone);
        setClinicAddress(profile.clinicAddress);
        setClinicLogoUrl(profile.clinicLogoUrl);
        setLoginTime(localStorage.getItem("loginTime") || "");
        const cachedServices = readCachedClinicServices(profile.clinicId);
        setClinicServices(cachedServices);
        refreshLocalData();

        if (profile.clinicId && isSupabaseConfigured()) {
          refreshClinicCatalog = () => {
            void fetchClinicServices(profile.clinicId)
              .then((services) => {
                if (!active) return;
                setClinicServices(services);
                setServiceCatalogError("");
              })
              .catch((error: unknown) => {
                console.error("Unable to load the clinic service catalog.", error);
                if (active && cachedServices.length === 0) {
                  setServiceCatalogError(t("dashboard.serviceCatalogLoadError"));
                }
              });
          };
          window.addEventListener("online", refreshClinicCatalog);
          refreshClinicCatalog();
        }

        if (profile.clinicId && isSupabaseConfigured()) {
          const supabase = getSupabaseClient();
          realtimeChannel = supabase
            .channel(`clinic-records:${profile.clinicId}`)
            .on(
              "postgres_changes",
              {
                event: "*",
                schema: "public",
                table: "clinic_records",
                filter: `clinic_id=eq.${profile.clinicId}`,
              },
              (payload) => {
                if (payload.eventType === "DELETE") {
                  void syncClinicNow();
                  return;
                }
                try {
                  mergeRealtimeClinicRecord(payload.new);
                } catch (error) {
                  console.error("Unable to apply a realtime clinic record.", error);
                }
              },
            )
            .subscribe();
        }

        void syncClinicNow();
      })
      .catch((error: unknown) => {
        console.error("Unable to load the signed-in user.", error);
        if (active) setProfileLoadError(t("common.authCheckFailed"));
      });

    return () => {
      active = false;
      window.removeEventListener("focus", refreshTodayDate);
      window.removeEventListener("clinic-data-updated", refreshLocalData);
      if (refreshClinicCatalog) {
        window.removeEventListener("online", refreshClinicCatalog);
      }
      if (realtimeChannel) {
        void getSupabaseClient().removeChannel(realtimeChannel);
      }
    };
  }, [router, t]);

  const getQueueNumber = (category: string) => {
    const now = new Date();
    const hour = now.getHours();
    const today = now.toDateString();
    const shiftName = hour >= 6 && hour < 16 ? "morning" : "evening";

    // مفتاح فريد لكل قسم في كل شفت
    const currentShiftKey = `${today}-${shiftName}-${category}`;
    const stationId = getStationId();
    const counterKey = `currentQueue-${stationId}-${category}`;
    const shiftKey = `lastShiftKey-${stationId}-${category}`;

    const lastShiftKey = localStorage.getItem(shiftKey);
    let currentQueue = parseInt(
      localStorage.getItem(counterKey) || "0",
    );

    if (lastShiftKey !== currentShiftKey) {
      currentQueue = 0;
    }

    currentQueue += 1;

    localStorage.setItem(shiftKey, currentShiftKey);
    localStorage.setItem(counterKey, currentQueue.toString());
    return `${stationId}-${currentQueue.toString().padStart(3, "0")}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const catalogType: ClinicServiceType | null =
      serviceType === "خدمات"
        ? "service"
        : serviceType === "معمل"
          ? "lab"
          : serviceType === "مستلزمات"
            ? "supply"
            : null;
    const isCatalogService = catalogType !== null;
    const totalAmount = calculateServiceTotal(
      selectedItems.reduce(
        (sum, item) => sum + item.unitPrice * item.quantity,
        0,
      ),
      1,
    );
    if (
      !patientName ||
      (isCatalogService &&
        (selectedItems.length === 0 ||
          selectedItems.some(
            (item) =>
              !item.name.trim() ||
              !Number.isInteger(item.quantity) ||
              item.quantity < 1 ||
              !Number.isFinite(item.unitPrice) ||
              item.unitPrice < 0,
          ))) ||
      (!isCatalogService &&
        (!totalPrice.trim() ||
          !Number.isFinite(Number(totalPrice)) ||
          Number(totalPrice) < 0))
    ) {
      alert(
        isCatalogService
          ? t("dashboard.patientServiceAndPriceRequired")
          : t("dashboard.patientNameAndPriceRequired"),
      );
      return;
    }
    if (patientSubmitStarted.current) return;

    patientSubmitStarted.current = true;
    const stopLoading = beginLoading();
    setIsSavingPatient(true);

    try {
      const now = new Date();

      const queueNumber = getQueueNumber(serviceType);

      const newPatient: Patient = {
        id: crypto.randomUUID(),
        name: patientName,
        phone: patientPhone,
        age: patientAge,
        service: isCatalogService
          ? selectedItems.map((item) => item.name).join("، ")
          : serviceType,
        price: String(isCatalogService ? totalAmount : Number(totalPrice)),
        queueNumber,
        date: getLocalDateString(now),
        time: now.toLocaleTimeString(language === "ar" ? "ar-EG" : "en-US", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        doctorName: selectedDoctorName,
        procedureDetails: procedureDetails.trim(),
        room: selectedRoom,
        category: serviceType,
        quantity:
          isCatalogService && selectedItems.length === 1
            ? selectedItems[0]!.quantity
            : 1,
        unitPrice: isCatalogService
          ? selectedItems.length === 1
            ? selectedItems[0]!.unitPrice
            : undefined
          : Number(totalPrice),
        totalPrice: isCatalogService ? totalAmount : Number(totalPrice),
        items: isCatalogService ? selectedItems.map((item) => ({ ...item })) : undefined,
        addedBy: localStorage.getItem("userName") || t("dashboard.unknown"),
        paymentMethod: paymentMethod,
      };

      const savedPatients = readLocalRecords("patients");
      saveLocalRecords("patients", [...savedPatients, newPatient]);

      void syncClinicNow();
      setTodayDate(newPatient.date);
      setPatientsList((currentPatients) => [newPatient, ...currentPatients]);
      setPrintData(newPatient);

      setPatientName("");
      setPatientPhone("");
      setPatientAge("");
      setSelectedItems([]);
      setCustomItemName("");
      setCustomItemPrice("");
      setShowCustomItemForm(false);
      setTotalPrice("");
      setSelectedDoctorName("");
      setProcedureDetails("");
      setSelectedRoom("");
      setPaymentMethod("كاش");

      // Allow the print view to render before opening the print dialog.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 500));
      window.print();
    } catch (error) {
      console.error("Unable to save and print the patient record.", error);
      alert(t("dashboard.savePatientError"));
    } finally {
      patientSubmitStarted.current = false;
      setIsSavingPatient(false);
      stopLoading();
    }
  };

  // دالة استرجاع المبلغ (إلغاء الكشف)
const handleRefund = (patientToRefund: Patient) => {
  const refundConfirmation = t("dashboard.refundConfirm")
    .replace("{price}", patientToRefund.price)
    .replace("{name}", patientToRefund.name);
  if (confirm(refundConfirmation)) {
    // تحديث حالة المريض إلى "مسترجع"
    const updatedPatients = patientsList.map((p) =>
      p.id === patientToRefund.id
        ? { ...p, service: "تم الاسترجاع", price: "0", addedBy: p.addedBy }
        : p
    );

    setPatientsList(updatedPatients);
    // إعادة حفظ القائمة في المتصفح
    saveLocalRecords("patients", [...updatedPatients].reverse());
    alert(t("dashboard.refundSuccess"));
  }
};

// دالة استبدال الكشف
const handleSwap = (patientToSwap: Patient) => {
  const newService = prompt(t("dashboard.newServicePrompt"), patientToSwap.service);
  if (newService && newService !== patientToSwap.service) {
    const newPrice = prompt(t("dashboard.newPricePrompt"), "150");
    if (newPrice) {
      const updatedPatients = patientsList.map((p) =>
        p.id === patientToSwap.id
          ? { ...p, service: newService, price: newPrice, doctorName: "تم الاستبدال", room: "", addedBy: p.addedBy }
          : p
      );

      setPatientsList(updatedPatients);
      saveLocalRecords("patients", [...updatedPatients].reverse());
      alert(t("dashboard.replaceSuccess"));
    }
  }
};

  // دالة اختيار مريض سابق
  const selectPreviousPatient = (p: Patient) => {
    setPatientName(p.name);
    setPatientPhone(p.phone);
    setPatientAge(p.age);
    setShowSuggestions(false); // إخفاء القائمة بعد الاختيار
  };

  // دالة البحث التلقائي (تبحث في الاسم أو الهاتف)
  const getSuggestions = () => {
    const searchStr = patientName || patientPhone; // يبحث في الاسم أو الهاتف
    if (searchStr.length < 2) return []; // لا يبحث إلا بعد كتابة حرفين على الأقل

    // تصفية المرضى الفريدين (حتى لا يتكرر نفس الاسم)
    const uniquePatients = Array.from(new Set(patientsList.map((p) => p.phone)))
      .map((phone) => patientsList.find((p) => p.phone === phone))
      .filter(
        (p) => p && (p.name.includes(searchStr) || p.phone.includes(searchStr)),
      );

    return uniquePatients.slice(0, 5); // أول 5 نتائج
  };

  const suggestions = getSuggestions();

  // تصفية سجل المرضى في التبويب الثاني
  const filteredPatients = patientsList.filter(
    (p) => p.name.includes(searchTerm) || p.phone.includes(searchTerm),
  );

  const todayRevenue = patientsList
    .filter((p) => p.date === todayDate)
    .reduce((sum, p) => sum + Number(p.price), 0);
  const serviceCatalogType: ClinicServiceType | null =
    serviceType === "خدمات"
      ? "service"
      : serviceType === "معمل"
        ? "lab"
        : serviceType === "مستلزمات"
          ? "supply"
          : null;
  const serviceCatalog = serviceCatalogType ? clinicServices : null;
  const catalogGroups: {
    type: ClinicServiceType;
    label: string;
  }[] = [
    { type: "service", label: "الخدمات" },
    { type: "lab", label: "التحاليل" },
    { type: "supply", label: "المستلزمات" },
  ];
  const totalAmount = calculateServiceTotal(
    selectedItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    ),
    1,
  );
  const procedureQuickOptions =
    serviceType === "طوارئ"
      ? ["خياطة جرح ٥ غرز", "إزالة دمل", "تنظيف جرح", "تغيير ضمادة"]
      : serviceType === "معمل"
        ? ["صورة دم كاملة CBC", "سكر صائم", "وظائف كبد"]
        : serviceType === "مستلزمات"
          ? ["غيار جروح", "صرف مستلزمات طبية", "تغيير ضمادة"]
          : [];

  if (profileLoadError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6">
        <div className="rounded-xl bg-white p-6 text-center shadow">
          <p role="alert" className="mb-4 text-red-700">
            {profileLoadError}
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

  return (
    <>
      <div
        dir={direction}
        className="print:hidden min-h-screen bg-gray-100 flex flex-col items-center py-10 px-4"
      >
        {/* شريط المستخدم العلوي */}
        <div className="w-full max-w-5xl flex flex-wrap justify-between items-center mb-4 gap-3 text-gray-600 bg-white p-3 rounded-lg shadow-sm">
          <div>
            <div className="mb-1 flex items-center gap-3">
              {clinicLogoUrl && (
                <span
                  role="img"
                  aria-label={`${t("dashboard.clinicLogo")} ${clinicName}`}
                  className="h-10 w-10 rounded bg-contain bg-center bg-no-repeat"
                  style={{ backgroundImage: `url("${clinicLogoUrl}")` }}
                />
              )}
              <div>
                <strong className="text-gray-800">{clinicName}</strong>
                {clinicPhone && (
                  <div className="text-xs text-gray-500">{clinicPhone}</div>
                )}
                {clinicAddress && (
                  <div className="text-xs text-gray-500">{clinicAddress}</div>
                )}
              </div>
            </div>
            {t("dashboard.welcome", { name: displayName })}{" "}
            {t("dashboard.signInTime", { time: loginTime })}
</div>
          <div className="flex flex-wrap gap-3">
            {/* زر المصروفات (يظهر للجميع) */}
            <button
              disabled={isNavigating}
              onClick={() => navigate("/admin")}
              className="text-red-600 hover:underline font-bold"
            >
              {userRole === "admin"
                ? t("nav.adminDashboard")
                : t("nav.recordExpenses")}
            </button>
            {/* أزرار المدير فقط */}
            {userRole === "admin" && (
                <>
                  <button
                    disabled={isNavigating}
                    onClick={() => navigate("/users")}
                    className="text-orange-600 hover:underline font-bold"
                  >
                    {t("nav.manageUsers")}
                  </button>
                  <button
                    disabled={isNavigating}
                    onClick={() => navigate("/settings")}
                    className="text-teal-700 hover:underline font-bold"
                  >
                    {t("nav.clinicDetails")}
                  </button>
                </>
              )}

            {/* زر إدارة الأطباء (يمكن للمدير والموظف رؤيته إذا أردت، أو حذفه من هنا) */}
            <button
              disabled={isNavigating}
              onClick={() => navigate("/doctors")}
              className="text-purple-600 hover:underline font-bold"
            >
              {t("nav.manageDoctors")}
            </button>

            {/* زر تسجيل الخروج (للجميع) */}
            <button
              disabled={isNavigating || isSigningOut}
              onClick={async () => {
                if (signOutStarted.current) return;
                signOutStarted.current = true;
                setIsSigningOut(true);
                const stopLoading = beginLoading();
                try {
                  const { error } = await getSupabaseClient().auth.signOut({
                    scope: "local",
                  });
                  if (error) {
                    alert(`${t("dashboard.logoutError")} ${error.message}`);
                    return;
                  }
                  clearCachedProfile();
                  navigate("/login");
                } catch (error) {
                  const detail =
                    error instanceof Error
                      ? error.message
                      : t("common.unknownError");
                  console.error("Unable to sign out.", error);
                  alert(`${t("dashboard.logoutError")} ${detail}`);
                } finally {
                  stopLoading();
                  signOutStarted.current = false;
                  setIsSigningOut(false);
                }
              }}
              className="text-red-500 hover:underline"
            >
              {t("dashboard.signOut")}
            </button>
          </div>
        </div>

        {/* شريط التبويبات */}
        <div className="flex bg-white rounded-lg shadow-md mb-6 overflow-hidden w-full max-w-2xl">
          <button
            onClick={() => setActiveTab("register")}
            className={`flex-1 py-3 font-bold text-center transition ${activeTab === "register" ? "bg-blue-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}
          >
            {t("dashboard.registerPatient")}
          </button>
          <button
            onClick={() => setActiveTab("list")}
            className={`flex-1 py-3 font-bold text-center transition ${activeTab === "list" ? "bg-blue-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}
          >
            {t("dashboard.patientRecords")}
          </button>
        </div>

        {/* تبويب تسجيل الحالة */}
        {activeTab === "register" && (
          <div className="bg-white p-4 sm:p-8 rounded-xl shadow-xl w-full max-w-md relative">
            <h1 className="text-2xl font-bold text-center text-blue-600 mb-6">
              {t("dashboard.registerPatient")}
            </h1>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* اسم الحالة مع البحث التلقائي */}
              <div className="relative">
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("dashboard.patientName")}
                </label>
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => {
                    setPatientName(e.target.value);
                    setShowSuggestions(true);
                    setHighlightedIndex(0);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() =>
                    setTimeout(() => setShowSuggestions(false), 200)
                  }
                  onKeyDown={(e) => {
                    if (!showSuggestions || suggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedIndex((prev) =>
                        prev < suggestions.length - 1 ? prev + 1 : prev,
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      selectPreviousPatient(suggestions[highlightedIndex]!);
                    }
                  }}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-blue-500"
                  placeholder={t("dashboard.searchNamePlaceholder")}
                />
              </div>

              {/* رقم التليفون مع البحث التلقائي */}
              <div className="relative">
                <label className="block text-gray-700 font-semibold mb-1">
                  {t("dashboard.phoneNumber")}
                </label>
                <input
                  type="text"
                  value={patientPhone}
                  onChange={(e) => {
                    setPatientPhone(e.target.value);
                    setShowSuggestions(true);
                    setHighlightedIndex(0);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() =>
                    setTimeout(() => setShowSuggestions(false), 200)
                  }
                  onKeyDown={(e) => {
                    if (!showSuggestions || suggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedIndex((prev) =>
                        prev < suggestions.length - 1 ? prev + 1 : prev,
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      selectPreviousPatient(suggestions[highlightedIndex]!);
                    }
                  }}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-blue-500"
                  placeholder={t("dashboard.searchPhonePlaceholder")}
                />
              </div>

              {/* قائمة الاقتراحات (تظهر أسفل الحقلين) */}
              {/* قائمة الاقتراحات */}
              {showSuggestions &&
                suggestions.length > 0 &&
                (patientName.length >= 2 || patientPhone.length >= 2) && (
                  <div
                    className="absolute z-10 w-[calc(100%-4rem)] bg-white border border-gray-200 rounded-lg shadow-lg mt-1 max-h-40 overflow-y-auto"
                    style={{ top: "150px" }}
                  >
                    <div className="bg-blue-50 text-blue-800 text-xs font-bold p-2 border-b">
                      {t("dashboard.previousPatients")}
                    </div>
                    {suggestions.map((p, idx) => (
                      <div
                        key={idx}
                        onClick={() => selectPreviousPatient(p!)}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        className={`p-2 border-b cursor-pointer text-sm flex justify-between ${highlightedIndex === idx ? "bg-blue-600 text-white" : "hover:bg-blue-100"}`}
                      >
                        <span>{p?.name}</span>
                        <span
                          className={
                            highlightedIndex === idx
                              ? "text-gray-200 text-xs"
                              : "text-gray-500 text-xs"
                          }
                        >
                          {p?.phone}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                            {/* حقل السن */}
              <div className="w-24">
                <label className="block text-gray-700 font-semibold mb-1">{t("dashboard.age")}</label>
                <input
                  type="number"
                  value={patientAge}
                  onChange={(e) => setPatientAge(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg p-2"
                  placeholder={t("dashboard.age")}
                />
              </div>

              {/* نوع الخدمة */}
              <div>
                <label className="block text-gray-700 font-semibold mb-1">{t("dashboard.serviceType")}</label>
                <select
                  value={serviceType}
                  onChange={(e) => {
                    const nextServiceType = e.target.value;
                    setServiceType(nextServiceType);
                    if (!["خدمات", "معمل", "مستلزمات"].includes(nextServiceType)) {
                      setSelectedItems([]);
                    }
                    setTotalPrice("");
                    setSelectedDoctorName("");
                    setProcedureDetails("");
                    setSelectedRoom("");
                  }}
                  className="w-full border border-gray-300 rounded-lg px-3 py-3 text-base mb-3"
                >
                  <option value="طوارئ">{t("dashboard.emergency")}</option>
                  <option value="خدمات">{t("dashboard.services")}</option>
                  <option value="معمل">{t("dashboard.lab")}</option>
                  <option value="مستلزمات">{t("dashboard.supplies")}</option>
                  <optgroup label={t("dashboard.clinicExams")}>
                    {Array.from(new Set(doctors.map((d) => d.specialty))).map(
                      (spec, idx) => (
                        <option key={idx} value={`كشف ${spec}`}>
                          {t("dashboard.consultation")} {spec}
                        </option>
                      ),
                    )}
                  </optgroup>
                </select>

                {serviceCatalog && (
                  <div className="mb-3 w-full space-y-4" dir="rtl">
                    <p className="block font-semibold text-gray-700">
                      اختر صنفًا أو أكثر من الدليل
                    </p>
                    {catalogGroups.map((group) => {
                      const groupItems = [
                        ...serviceCatalog
                          .filter((item) => item.type === group.type)
                          .map((item) => ({
                            id: item.id,
                            type: item.type,
                            default_price: item.default_price,
                            displayName: getClinicServiceDisplayName(item, language),
                          })),
                        ...selectedItems
                          .filter(
                            (item) =>
                              item.type === group.type &&
                              !serviceCatalog.some(
                                (catalogItem) => catalogItem.id === item.id,
                              ),
                          )
                          .map((item) => ({
                            id: item.id,
                            type: item.type,
                            default_price: item.unitPrice,
                            displayName: item.name,
                          })),
                      ];
                      if (groupItems.length === 0) return null;
                      return (
                        <fieldset key={group.type} className="rounded-lg border border-gray-200 p-3">
                          <legend className="px-1 font-semibold text-gray-700">
                            {group.label}
                          </legend>
                          <div className="space-y-2">
                            {groupItems.map((item) => {
                              const selectedItem = selectedItems.find(
                                (selected) => selected.id === item.id,
                              );
                              const name = item.displayName;
                              return (
                                <div
                                  key={item.id}
                                  className="flex flex-wrap items-center gap-3 rounded-md bg-gray-50 p-2"
                                >
                                  <label className="flex min-w-0 flex-1 items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(selectedItem)}
                                      onChange={(event) => {
                                        if (event.target.checked) {
                                          setSelectedItems((current) => [
                                            ...current,
                                            {
                                              id: item.id,
                                              name,
                                              unitPrice: item.default_price,
                                              quantity: 1,
                                              type: item.type,
                                            },
                                          ]);
                                        } else {
                                          setSelectedItems((current) =>
                                            current.filter(
                                              (selected) => selected.id !== item.id,
                                            ),
                                          );
                                        }
                                      }}
                                      className="h-4 w-4 accent-blue-600"
                                    />
                                    <span className="break-words">{name}</span>
                                  </label>
                                  <span className="text-sm text-gray-600">
                                    {item.default_price} {t("common.currency")}
                                  </span>
                                  {selectedItem && (
                                    <label className="flex items-center gap-2 text-sm">
                                      <span>الكمية</span>
                                      <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={selectedItem.quantity}
                                        onChange={(event) => {
                                          const quantity = Number(event.target.value);
                                          setSelectedItems((current) =>
                                            current.map((selected) =>
                                              selected.id === item.id
                                                ? { ...selected, quantity }
                                                : selected,
                                            ),
                                          );
                                        }}
                                        className="w-20 rounded border border-gray-300 p-1"
                                        aria-label={`كمية ${name}`}
                                      />
                                    </label>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </fieldset>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        if (!showCustomItemForm) {
                          setCustomItemType(serviceCatalogType ?? "service");
                        }
                        setShowCustomItemForm((visible) => !visible);
                      }}
                      className="w-full rounded-lg border border-blue-300 px-3 py-2 font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      {showCustomItemForm ? "إلغاء إضافة صنف" : "إضافة صنف مخصص"}
                    </button>
                    {showCustomItemForm && (
                      <div className="grid gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 sm:grid-cols-3">
                        <label className="text-sm font-semibold">
                          اسم الصنف
                          <input
                            value={customItemName}
                            onChange={(event) => setCustomItemName(event.target.value)}
                            maxLength={120}
                            className="mt-1 w-full rounded border border-gray-300 bg-white p-2 font-normal"
                          />
                        </label>
                        <label className="text-sm font-semibold">
                          التصنيف
                          <select
                            value={customItemType}
                            onChange={(event) => {
                              const value = event.target.value;
                              if (
                                value === "service" ||
                                value === "lab" ||
                                value === "supply"
                              ) {
                                setCustomItemType(value);
                              }
                            }}
                            className="mt-1 w-full rounded border border-gray-300 bg-white p-2 font-normal"
                          >
                            {catalogGroups.map((group) => (
                              <option key={group.type} value={group.type}>
                                {group.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-sm font-semibold">
                          سعر الوحدة
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={customItemPrice}
                            onChange={(event) => setCustomItemPrice(event.target.value)}
                            className="mt-1 w-full rounded border border-gray-300 bg-white p-2 font-normal"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const price = Number(customItemPrice);
                            if (
                              !customItemName.trim() ||
                              !customItemPrice.trim() ||
                              !Number.isFinite(price) ||
                              price < 0
                            ) {
                              alert("أدخل اسم الصنف وسعرًا صحيحًا.");
                              return;
                            }
                            setSelectedItems((current) => [
                              ...current,
                              {
                                id: crypto.randomUUID(),
                                name: customItemName.trim(),
                                unitPrice: price,
                                quantity: 1,
                                type: customItemType,
                              },
                            ]);
                            setCustomItemName("");
                            setCustomItemPrice("");
                            setShowCustomItemForm(false);
                          }}
                          className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 sm:col-span-3"
                        >
                          أضف الصنف إلى الفاتورة
                        </button>
                      </div>
                    )}
                    {serviceCatalogError && (
                      <p role="alert" className="mt-2 text-sm text-red-700">
                        {serviceCatalogError}
                      </p>
                    )}
                    <div className="flex items-center justify-between rounded-lg bg-green-50 p-3 font-bold text-green-800">
                      <span>الإجمالي</span>
                      <output aria-live="polite">
                        {totalAmount} {t("common.currency")}
                      </output>
                    </div>
                  </div>
                )}

                {/* طبيب الإحالة أو الطبيب المسؤول */}
                {(serviceType.includes("كشف") ||
                  ["طوارئ", "خدمات", "معمل", "مستلزمات"].includes(serviceType)) && (
              <div className="mt-2">
                  <label
                    htmlFor="ordering-doctor"
                    className="block text-gray-700 font-semibold mb-1"
                  >
                    {["خدمات", "معمل", "مستلزمات"].includes(serviceType)
                      ? t("dashboard.referringDoctor")
                      : t("dashboard.doctorOptional")}
                  </label>
                <select
                      id="ordering-doctor"
                      value={
                        doctors.find(
                          (doctor) => doctor.name === selectedDoctorName,
                        )?.id ?? ""
                      }
                      onChange={(e) => {
                        const selectedDoc = doctors.find(
                          (doctor) => doctor.id === e.target.value,
                        );
                        const isCatalogService =
                          serviceType === "خدمات" ||
                          serviceType === "معمل" ||
                          serviceType === "مستلزمات";
                        if (selectedDoc) {
                          if (!isCatalogService) {
                            setTotalPrice(selectedDoc.price.toString());
                          }
                          setSelectedDoctorName(selectedDoc.name);
                          setSelectedRoom(selectedDoc.room || "");
                        } else {
                          setSelectedDoctorName("");
                          setSelectedRoom("");
                        }
                      }}
                      className="w-full border border-gray-300 rounded-lg p-2 bg-blue-50"
                    >
                      <option value="">{t("dashboard.noDoctor")}</option>
                    {serviceType === "طوارئ" ? (
                      <optgroup label={t("doctors.emergencySection")}>
                        {doctors
                          .filter((doctor) => doctor.is_emergency === true)
                          .map((doctor) => (
                            <option key={doctor.id} value={doctor.id}>
                              {doctor.name} ({doctor.specialty}) - {doctor.price}{" "}
                              {t("common.currency")}
                            </option>
                          ))}
                      </optgroup>
                    ) : (
                      doctors
                        .filter((doctor) => {
                          if (["خدمات", "معمل", "مستلزمات"].includes(serviceType)) {
                            return true;
                          }
                          return (
                            doctor.specialty.trim() ===
                            serviceType.replace("كشف ", "").trim()
                          );
                        })
                        .map((doctor) => (
                          <option key={doctor.id} value={doctor.id}>
                            {doctor.name} ({doctor.specialty}) - {doctor.price}{" "}
                            {t("common.currency")}
                          </option>
                        ))
                    )}
                    </select>
                  </div>
                )}
              </div>

              {["طوارئ", "خدمات", "معمل", "مستلزمات"].includes(serviceType) && (
                <div>
                  <label
                    htmlFor="procedure-details"
                    className="block text-gray-700 font-semibold mb-1"
                  >
                    {t("dashboard.procedureDetails")}
                  </label>
                  <textarea
                    id="procedure-details"
                    value={procedureDetails}
                    onChange={(e) => setProcedureDetails(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2"
                    rows={3}
                    dir={language === "ar" ? "rtl" : "ltr"}
                    placeholder={t("dashboard.procedurePlaceholder")}
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    {procedureQuickOptions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() =>
                          setProcedureDetails(translateProcedureOption(option, t))
                        }
                        className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm text-blue-700 hover:bg-blue-100"
                      >
                        {translateProcedureOption(option, t)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!serviceCatalog && (
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">{t("dashboard.price")}</label>
                  <input
                    type="number"
                    value={totalPrice}
                    onChange={(e) => setTotalPrice(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2"
                    placeholder={t("dashboard.enterPrice")}
                  />
                </div>
              )}
              {/* وسيلة الدفع */}

              <div>
  <label className="block text-gray-700 font-semibold mb-1">{t("dashboard.paymentMethod")}</label>
  <select
  value={paymentMethod}
  onChange={(e) => setPaymentMethod(e.target.value)}
  className="w-full border border-gray-300 rounded-lg p-2 bg-white text-gray-800 focus:ring-2 focus:ring-blue-500"
>
  <option value="كاش">{t("dashboard.cash")}</option>
  <option value="فيزا">{t("dashboard.card")}</option>
  <option value="انستاباي">{t("dashboard.instapay")}</option>
  <option value="محفظة إلكترونية">{t("dashboard.wallet")}</option>
  <option value="تحويل بنكي">{t("dashboard.bankTransfer")}</option>
</select>
</div>

              {/* زر الحفظ */}
              <button
                type="submit"
                disabled={isSavingPatient || isNavigating}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg transition"
              >
                {t("dashboard.saveAndPrint")}
              </button>
            </form>
          </div>
        )}

        {/* تبويب سجل المرضى */}
        {activeTab === "list" && (
          <div className="bg-white p-6 rounded-xl shadow-xl w-full max-w-4xl">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-gray-800">{t("dashboard.patientRecords")}</h2>

              {/* عرض الإيرادات للمدير فقط */}
              {userRole === "admin" && todayDate && (
                  <div className="bg-green-100 text-green-800 px-4 py-2 rounded-lg font-bold">
                    {t("dashboard.todayRevenue")} {todayRevenue} {t("common.currency")}
                  </div>
                )}
            </div>

            <input
              type="text"
              placeholder={t("dashboard.searchPatients")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full border border-gray-300 rounded-lg p-3 mb-4 focus:ring-2 focus:ring-blue-500"
            />

            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="bg-gray-100 text-gray-700">
                    <th className="p-3 border-b">{t("dashboard.queueNumber")}</th>
                    <th className="p-3 border-b">{t("dashboard.name")}</th>
                    <th className="p-3 border-b">{t("dashboard.service")}</th>
                    <th className="p-3 border-b">{t("dashboard.price")}</th>
                    <th className="p-3 border-b">{t("dashboard.date")}</th>
                    <th className="p-3 border-b">{t("dashboard.time")}</th>
                    <th className="p-3 border-b">{t("dashboard.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPatients.map((p, idx) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="p-3 border-b font-bold text-blue-600">
                        #{p.queueNumber}
                      </td>
                      <td className="p-3 border-b">{p.name}</td>
                      <td className="p-3 border-b">
                        <div>{translateServiceLabel(p.service, language, t)}</div>
                        {p.doctorName && (
                          <div className="text-xs text-gray-500">
                            {t("dashboard.doctorLabel")} {p.doctorName}
                          </div>
                        )}
                        {p.procedureDetails && (
                          <div className="text-xs text-gray-500">
                            {t("dashboard.detailsLabel")} {p.procedureDetails}
                          </div>
                        )}
                        {p.quantity && p.quantity > 1 && (
                          <div className="text-xs text-gray-500">
                            {t("dashboard.quantity")}: {p.quantity}
                          </div>
                        )}
                      </td>
                      <td className="p-3 border-b">{p.price} {t("common.currency")}</td>
                      <td className="p-3 border-b text-sm text-gray-600 dark:text-gray-300">{p.date}</td>
                      <td className="p-3 border-b text-sm text-gray-600 dark:text-gray-300">{p.time}</td>
                      <td className="p-3 border-b text-sm">
                        <div className="flex gap-2">
                          <button onClick={() => handleRefund(p)} className="bg-red-100 text-red-600 px-2 py-1 rounded text-xs hover:bg-red-200">{t("dashboard.refund")}</button>
                          <button onClick={() => handleSwap(p)} className="bg-blue-100 text-blue-600 px-2 py-1 rounded text-xs hover:bg-blue-200">{t("dashboard.replace")}</button>
                        </div>
                        </td>
                    </tr>
                  ))}
                  {filteredPatients.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center p-6 text-gray-500">
                        {t("dashboard.noResults")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* منطقة الطباعة */}
      <div className="hidden print:block print-area" dir={direction}>
        {printData && (
          <div
            style={{
              border: "1px solid black",
              padding: "10px",
              width: "100%",
              height: "100%",
              boxSizing: "border-box",
            }}
          >
            {clinicLogoUrl && (
              <div
                role="img"
                aria-label={`${t("dashboard.clinicLogo")} ${clinicName}`}
                style={{
                  width: "48px",
                  height: "48px",
                  margin: "0 auto 5px",
                  backgroundImage: `url("${clinicLogoUrl}")`,
                  backgroundPosition: "center",
                  backgroundRepeat: "no-repeat",
                  backgroundSize: "contain",
                }}
              />
            )}
            <h2
              style={{
                textAlign: "center",
                margin: "0 0 5px 0",
                fontSize: "16px",
                fontWeight: "bold",
              }}
            >
              {clinicName || t("dashboard.printClinic")}
            </h2>
            {clinicPhone && (
              <p style={{ textAlign: "center", margin: "0 0 5px 0", fontSize: "11px" }}>
                {clinicPhone}
              </p>
            )}
            {clinicAddress && (
              <p style={{ textAlign: "center", margin: "0 0 5px 0", fontSize: "10px" }}>
                {clinicAddress}
              </p>
            )}
            <hr style={{ border: "0.5px solid black", margin: "5px 0" }} />

            <div style={{ fontSize: "12px", lineHeight: "1.6" }}>
              {/* رقم الدور مع اسم القسم */}
              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.queueNumber")}:</strong> {printData.queueNumber}{" "}
              </p>
              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.service")}:</strong>{" "}
                {printData.items?.length
                  ? "فاتورة متعددة الأصناف"
                  : translateServiceLabel(printData.service, language, t)}
              </p>
              {printData.items && printData.items.length > 0 && (
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    margin: "4px 0",
                  }}
                >
                  <thead>
                    <tr>
                      <th style={{ textAlign: "right", borderBottom: "1px solid black" }}>
                        الصنف
                      </th>
                      <th style={{ textAlign: "center", borderBottom: "1px solid black" }}>
                        الكمية
                      </th>
                      <th style={{ textAlign: "left", borderBottom: "1px solid black" }}>
                        الإجمالي
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {printData.items.map((item) => (
                      <tr key={item.id}>
                        <td style={{ padding: "2px 0" }}>{item.name}</td>
                        <td style={{ textAlign: "center" }}>
                          {item.quantity} × {item.unitPrice}
                        </td>
                        <td style={{ textAlign: "left" }}>
                          {calculateServiceTotal(item.quantity, item.unitPrice)}{" "}
                          {t("common.currency")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {printData.procedureDetails && (
                <p style={{ margin: "3px 0" }}>
                  <strong>{t("dashboard.procedureDetails")}:</strong>{" "}
                  {printData.procedureDetails}
                </p>
              )}
              {printData.quantity && printData.quantity > 1 && (
                <p style={{ margin: "3px 0" }}>
                  <strong>{t("dashboard.quantity")}:</strong> {printData.quantity}
                  {printData.unitPrice !== undefined && (
                    <> × {printData.unitPrice} {t("common.currency")}</>
                  )}
                </p>
              )}
              {/* ({printData.category}) */}
              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.date")}:</strong> {printData.date}
              </p>
              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.time")}:</strong> {printData.time}
              </p>
              <hr style={{ border: "0.5px dashed black", margin: "5px 0" }} />
              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.name")}:</strong> {printData.name}
              </p>
              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.age")}:</strong> {printData.age}
              </p>
              {printData.doctorName && (
                <>
                  <p style={{ margin: "3px 0" }}>
                    <strong>{t("dashboard.printDoctor")}:</strong> {printData.doctorName}
                  </p>
                  {printData.room && (
                    <p style={{ margin: "3px 0" }}>
                      <strong>{t("dashboard.roomNumber")}</strong> {printData.room}
                    </p>
                  )}
                </>
              )}

              <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.price")}:</strong> {printData.price} {t("common.currency")}
              </p>

              {printData.paymentMethod && (
                <p style={{ margin: "3px 0" }}>
                <strong>{t("dashboard.printPaymentMethod")}</strong> {translatePaymentMethod(printData.paymentMethod, t)}
                </p>
                )}
            </div>

            <hr style={{ border: "0.5px solid black", margin: "5px 0" }} />
            <p
              style={{
                textAlign: "center",
                margin: "5px 0 0 0",
                fontSize: "10px",
              }}
            >
              {t("dashboard.recoveryWish")}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
