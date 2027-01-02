"use client";

import Link from "next/link";
import { Fragment, useState, useEffect, useRef } from "react";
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
  addCustomItemToCatalog,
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
import { masterRadiology, masterServices } from "@/lib/master-catalog";
import { formatQueueNumber, getLocalDateString } from "@/lib/utils";
import PersistentExcelControls from "@/components/PersistentExcelControls";
import {
  isPersistentExcelFileActive,
  updatePersistentExcelFile,
} from "@/lib/excel-persistent";

type InvoiceCategory =
  | "consultation"
  | "emergency"
  | ClinicServiceType;

interface InvoiceItem {
  id: string;
  category: InvoiceCategory;
  masterId: string | null;
  name: string;
  unitPrice: number;
  defaultUnitPrice?: number;
  consultationType?: "consultation" | "examination";
  quantity: number;
  isCustom: boolean;
  doctorName?: string;
  room?: string;
  totalPrice?: number;
}

interface PaymentBreakdown {
  cash: number;
  electronic: number;
  method: string;
}

interface PaymentTransaction {
  type: "payment" | "refund";
  amount: number;
  cash: number;
  electronic: number;
  method: string;
  date: string;
  time: string;
}

type PaymentMode = "cash" | "electronic" | "split";
type ConsultationType = "consultation" | "examination";
type DailyLogFinancialFilter = "all" | "debts" | "credits" | "discounts";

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
  items?: InvoiceItem[];
  invoiceItems?: InvoiceItem[];
  status?: "paid" | "refunded" | "swapped" | "pending";
  addedBy?: string;
  paymentMethod?: string;
  paymentBreakdown?: PaymentBreakdown;
  discountAmount?: number;
  paidAmount?: number;
  remainingBalance?: number;
  invoiceSerial?: string;
  paymentTransactions?: PaymentTransaction[];
  archivedAt?: string;
  archivedBy?: string;
  updated_at?: string | null;
}

interface Doctor {
  id: string;
  name: string;
  specialty: string;
  phone: string;
  price: number;
  consultationPrice?: number;
  examinationPrice?: number;
  room: string;
  is_emergency?: boolean;
}

function translateServiceLabel(
  service: string,
  language: "ar" | "en",
  t: (key: TranslationKey) => string,
) {
  if (service === "معمل وأشعة") return t("dashboard.lab");
  if (service === "أشعة") return t("dashboard.radiology");
  if (language === "ar") return service;
  if (service === "طوارئ") return t("dashboard.emergency");
  if (service === "معمل") return t("dashboard.lab");
  if (service === "مستلزمات") return t("dashboard.supplies");
  if (service === "تم الاسترجاع") return t("dashboard.refunded");
  if (service.startsWith("كشف ")) {
    return `${t("dashboard.consultation")} ${service.slice(4)}`;
  }
  const catalogItem = [...labTests, ...medicalSupplies, ...masterRadiology].find(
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

function getPaymentAmounts(
  total: number,
  discount: number,
  mode: PaymentMode,
  cashInput: string,
  electronicInput: string,
) {
  const due = Math.max(0, total - discount);
  return {
    cash:
      mode === "cash"
        ? cashInput.trim() === ""
          ? due
          : Number(cashInput)
        : mode === "split"
          ? cashInput.trim() === ""
            ? 0
            : Number(cashInput)
          : 0,
    electronic:
      mode === "electronic"
        ? electronicInput.trim() === ""
          ? due
          : Number(electronicInput)
        : mode === "split"
          ? electronicInput.trim() === ""
            ? 0
            : Number(electronicInput)
          : 0,
  };
}

function getPatientPaymentSummary(patient: Patient) {
  const parsedTotal = Number(patient.price);
  const total = Number.isFinite(parsedTotal) ? Math.max(0, parsedTotal) : 0;
  const discount =
    typeof patient.discountAmount === "number" &&
    Number.isFinite(patient.discountAmount)
      ? Math.max(0, patient.discountAmount)
      : 0;
  const paid =
    typeof patient.paidAmount === "number" && Number.isFinite(patient.paidAmount)
      ? Math.max(0, patient.paidAmount)
      : patient.status === "refunded"
        ? 0
        : Math.max(0, total - discount);
  const remaining =
    typeof patient.remainingBalance === "number" &&
    Number.isFinite(patient.remainingBalance)
      ? patient.remainingBalance
      : calculateServiceTotal(1, total - discount - paid);

  return { total, discount, paid, remaining };
}

function getPatientPaymentBreakdown(patient: Patient): PaymentBreakdown {
  if (patient.paymentBreakdown) return patient.paymentBreakdown;
  const { paid } = getPatientPaymentSummary(patient);
  const method = patient.paymentMethod ?? "كاش";
  return method === "كاش"
    ? { cash: paid, electronic: 0, method }
    : { cash: 0, electronic: paid, method };
}

function getPatientPaymentTransactions(patient: Patient): PaymentTransaction[] {
  if (patient.paymentTransactions) return patient.paymentTransactions;
  const { paid } = getPatientPaymentSummary(patient);
  if (paid <= 0) return [];
  const breakdown = getPatientPaymentBreakdown(patient);
  return [
    {
      type: "payment",
      amount: paid,
      ...breakdown,
      date: patient.date,
      time: patient.time,
    },
  ];
}

function getPatientRevenueOnDate(patient: Patient, date: string) {
  if (patient.paymentTransactions) {
    return patient.paymentTransactions
      .filter((transaction) => transaction.date === date)
      .reduce(
        (total, transaction) =>
          total + (transaction.type === "refund" ? -transaction.amount : transaction.amount),
        0,
      );
  }

  if (patient.date !== date || patient.status === "refunded") return 0;
  return getPatientPaymentSummary(patient).paid;
}

function getPatientInvoiceItems(patient: Patient) {
  return patient.items ?? patient.invoiceItems ?? [];
}

function normalizeDailyLogDate(value: string | null | undefined): string {
  const normalizedValue = value
    ?.trim()
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  if (!normalizedValue) return "";

  const isoDate = normalizedValue.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/,
  );
  let year: number;
  let month: number;
  let day: number;

  if (isoDate) {
    year = Number(isoDate[1]);
    month = Number(isoDate[2]);
    day = Number(isoDate[3]);
  } else {
    const parts = normalizedValue.split(/[/-]/);
    if (parts.length !== 3 || parts.some((part) => !part)) return "";
    const [first, second, third] = parts;
    if (first.length === 4) {
      year = Number(first);
      month = Number(second);
      day = Number(third);
    } else {
      year = Number(third);
      month = Number(second);
      day = Number(first);
    }
  }

  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    return "";
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getPatientDoctorNames(patient: Patient) {
  const itemDoctorNames = getPatientInvoiceItems(patient)
    .map((item) => item.doctorName?.trim())
    .filter((name): name is string => Boolean(name));
  const recordDoctorNames = (patient.doctorName ?? "")
    .split(/[،,]/)
    .map((name) => name.trim())
    .filter((name) => name && name !== "تم الاستبدال");

  return Array.from(new Set([...itemDoctorNames, ...recordDoctorNames]));
}

function getPatientItemsForDoctor(patient: Patient, doctorName: string) {
  const items = getPatientInvoiceItems(patient);
  const normalizedDoctorName = doctorName.trim();
  const matchingItems = items.filter(
    (item) => item.doctorName?.trim() === normalizedDoctorName,
  );
  const recordMatchesDoctor = getPatientDoctorNames(patient).includes(
    normalizedDoctorName,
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

const consultationMasterIds = new Set(
  masterServices
    .filter(
      (item) =>
        item.ar.startsWith("كشف ") ||
        item.id === "general_consultation" ||
        item.id === "follow_up",
    )
    .map((item) => item.id),
);

function getInvoiceCategoryLabel(
  category: InvoiceCategory,
  t: (key: TranslationKey) => string,
) {
  const keys: Record<InvoiceCategory, TranslationKey> = {
    consultation: "dashboard.categoryConsultations",
    emergency: "dashboard.categoryEmergency",
    lab: "dashboard.lab",
    radiology: "dashboard.radiology",
    service: "dashboard.categoryServices",
    supply: "dashboard.categorySupplies",
  };
  return t(keys[category]);
}

const invoiceCategoryStyles: Record<
  InvoiceCategory,
  { border: string; header: string; selectedCount: string }
> = {
  consultation: {
    border: "border-blue-500",
    header: "bg-blue-600/20 hover:bg-blue-600/30",
    selectedCount: "bg-blue-700 text-white",
  },
  emergency: {
    border: "border-red-500",
    header: "bg-red-600/20 hover:bg-red-600/30",
    selectedCount: "bg-red-700 text-white",
  },
  lab: {
    border: "border-green-500",
    header: "bg-green-600/20 hover:bg-green-600/30",
    selectedCount: "bg-green-700 text-white",
  },
  radiology: {
    border: "border-cyan-500",
    header: "bg-cyan-600/20 hover:bg-cyan-600/30",
    selectedCount: "bg-cyan-700 text-white",
  },
  service: {
    border: "border-purple-500",
    header: "bg-purple-600/20 hover:bg-purple-600/30",
    selectedCount: "bg-purple-700 text-white",
  },
  supply: {
    border: "border-orange-500",
    header: "bg-orange-600/20 hover:bg-orange-600/30",
    selectedCount: "bg-orange-700 text-white",
  },
};

export default function Home() {
  const router = useRouter();
  const { isNavigating, navigate } = useSafeNavigation();
  const { beginLoading } = useNavigationLoading();
  const t = useTranslations();
  const { language, direction } = useLanguage();
  const [activeTab, setActiveTab] = useState<"register" | "list">("register");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [todayDate, setTodayDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [userRole, setUserRole] = useState<"admin" | "employee" | null>(null);
  const [clinicWorkspaceId, setClinicWorkspaceId] = useState("");
  const [excelScopeKey, setExcelScopeKey] = useState("");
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
  const dailyLogDateFiltersInitialized = useRef(false);
  // حالات إدخال المريض
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>([]);
  const [pendingInvoiceItems, setPendingInvoiceItems] = useState<
    Record<InvoiceCategory, InvoiceItem[]>
  >({
    consultation: [],
    emergency: [],
    lab: [],
    radiology: [],
    service: [],
    supply: [],
  });
  const [showInvoiceAddConfirmation, setShowInvoiceAddConfirmation] =
    useState(false);
  const [openCategories, setOpenCategories] = useState<
    Record<InvoiceCategory, boolean>
  >({
    consultation: false,
    emergency: false,
    lab: false,
    radiology: false,
    service: false,
    supply: false,
  });
  const [catalogSearch, setCatalogSearch] = useState<
    Record<InvoiceCategory, string>
  >({
    consultation: "",
    emergency: "",
    lab: "",
    radiology: "",
    service: "",
    supply: "",
  });
  const [doctorSearchTerm, setDoctorSearchTerm] = useState<
    Record<"consultation" | "emergency", string>
  >({ consultation: "", emergency: "" });
  const [doctorSuggestionsOpen, setDoctorSuggestionsOpen] = useState<
    Record<"consultation" | "emergency", boolean>
  >({ consultation: false, emergency: false });
  const doctorPickerRefs = useRef<
    Record<"consultation" | "emergency", HTMLDivElement | null>
  >({ consultation: null, emergency: null });
  const [activeDoctorSuggestionIndex, setActiveDoctorSuggestionIndex] =
    useState<Record<"consultation" | "emergency", number>>({
      consultation: -1,
      emergency: -1,
    });
  const [selectedDoctorIds, setSelectedDoctorIds] = useState<
    Record<"consultation" | "emergency", string>
  >({ consultation: "", emergency: "" });
  const [consultationType, setConsultationType] =
    useState<ConsultationType>("examination");
  const [referringDoctorIds, setReferringDoctorIds] = useState<
    Record<ClinicServiceType, string>
  >({ lab: "", radiology: "", service: "", supply: "" });
  const [customItemValues, setCustomItemValues] = useState<
    Record<ClinicServiceType, { name: string; price: string }>
  >({
    lab: { name: "", price: "" },
    radiology: { name: "", price: "" },
    service: { name: "", price: "" },
    supply: { name: "", price: "" },
  });
  const [showCustomItemForm, setShowCustomItemForm] = useState<
    Record<ClinicServiceType, boolean>
  >({ lab: false, radiology: false, service: false, supply: false });
  const [procedureDetails, setProcedureDetails] = useState("");

  // حالات القوائم
  const [printData, setPrintData] = useState<Patient | null>(null);
  const [patientsList, setPatientsList] = useState<Patient[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [dailyLogFinancialFilter, setDailyLogFinancialFilter] =
    useState<DailyLogFinancialFilter>("all");
  const [doctorFilterId, setDoctorFilterId] = useState("");
  const [employeeFilterName, setEmployeeFilterName] = useState("");
  const [showArchivedDailyRecords, setShowArchivedDailyRecords] =
    useState(false);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [clinicServices, setClinicServices] = useState<ClinicService[]>([]);
  const [serviceCatalogError, setServiceCatalogError] = useState("");
  const [isSavingCustomItem, setIsSavingCustomItem] = useState(false);

  // حالة لإظهار الاقتراحات
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("cash");
  const [electronicMethod, setElectronicMethod] = useState("فيزا");
  const [discountInput, setDiscountInput] = useState("");
  const [cashAmountInput, setCashAmountInput] = useState("");
  const [electronicAmountInput, setElectronicAmountInput] = useState("");
  const [settlementPatientId, setSettlementPatientId] = useState("");
  const [settlementAmountInput, setSettlementAmountInput] = useState("");
  const [settlementMethod, setSettlementMethod] = useState("كاش");

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      setDoctorSuggestionsOpen((current) => {
        const next = { ...current };
        for (const category of ["consultation", "emergency"] as const) {
          if (
            next[category] &&
            !doctorPickerRefs.current[category]?.contains(target)
          ) {
            next[category] = false;
          }
        }
        return next;
      });
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setDoctorSuggestionsOpen((current) =>
        current.consultation || current.emergency
          ? { consultation: false, emergency: false }
          : current,
      );
      setActiveDoctorSuggestionIndex({
        consultation: -1,
        emergency: -1,
      });
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let refreshClinicCatalog: (() => void) | null = null;
    const refreshTodayDate = () => {
      const currentDate = getLocalDateString();
      setTodayDate(currentDate);
      if (!dailyLogDateFiltersInitialized.current) {
        setStartDate(currentDate);
        setEndDate(currentDate);
        dailyLogDateFiltersInitialized.current = true;
      }
    };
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
        setClinicWorkspaceId(profile.clinicId);
        setExcelScopeKey(`${profile.clinicId}:${profile.id}`);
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

  useEffect(() => {
    if (
      !excelScopeKey ||
      patientsList.length === 0 ||
      !isPersistentExcelFileActive("patients.xlsx", excelScopeKey)
    ) {
      return;
    }

    void updatePersistentExcelFile(
      patientsList,
      "patients.xlsx",
      excelScopeKey,
    ).catch((error: unknown) => {
      console.error("Unable to update the persistent patient workbook.", error);
    });
  }, [excelScopeKey, patientsList]);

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

  const appendCustomItemToPendingSelection = (
    category: ClinicServiceType,
    name: string,
    price: number,
    service?: ClinicService,
  ) => {
    const referringDoctor = doctors.find(
      (doctor) => doctor.id === referringDoctorIds[category],
    );
    setPendingInvoiceItems((items) => ({
      ...items,
      [category]: [
        ...items[category],
        {
          id: crypto.randomUUID(),
          category,
          masterId: service?.master_id ?? null,
          name: service
            ? getClinicServiceDisplayName(service, language)
            : name,
          unitPrice: service?.default_price ?? price,
          defaultUnitPrice: service?.default_price ?? price,
          quantity: 1,
          isCustom: service ? !service.master_id : true,
          doctorName: referringDoctor?.name,
          room: referringDoctor?.room || undefined,
        },
      ],
    }));
    setShowInvoiceAddConfirmation(false);
    setCustomItemValues((current) => ({
      ...current,
      [category]: { name: "", price: "" },
    }));
    setShowCustomItemForm((current) => ({
      ...current,
      [category]: false,
    }));
  };

  const addCustomItemToPendingSelection = async (
    category: ClinicServiceType,
  ) => {
    const values = customItemValues[category];
    const name = values.name.trim();
    const price = Number(values.price);
    if (
      !name ||
      !values.price.trim() ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      alert(t("dashboard.customItemInvalid"));
      return;
    }
    if (isSavingCustomItem) return;
    if (userRole === "employee") {
      appendCustomItemToPendingSelection(category, name, price);
      setServiceCatalogError(t("dashboard.customItemCatalogAdminOnly"));
      return;
    }
    if (userRole !== "admin" || !clinicWorkspaceId) {
      setServiceCatalogError(t("dashboard.customItemCatalogAdminOnly"));
      return;
    }

    setIsSavingCustomItem(true);
    setServiceCatalogError("");
    try {
      const savedService = await addCustomItemToCatalog(
        clinicWorkspaceId,
        category,
        name,
        price,
      );
      setClinicServices((services) =>
        [
          ...services.filter(
            (service) =>
              service.type !== savedService.type ||
              service.name !== savedService.name,
          ),
          savedService,
        ].sort(
          (a, b) =>
            a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
        ),
      );
      appendCustomItemToPendingSelection(category, name, price, savedService);
    } catch (error) {
      console.error(
        "Unable to save a registration custom item to the catalog.",
        error,
      );
      setServiceCatalogError(t("dashboard.serviceCatalogSaveError"));
    } finally {
      setIsSavingCustomItem(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasPendingSelections =
      Object.values(pendingInvoiceItems).some((items) => items.length > 0) ||
      Object.values(selectedDoctorIds).some(Boolean);
    if (hasPendingSelections) {
      alert(t("dashboard.addPendingBeforeSave"));
      return;
    }
    const totalAmount = calculateServiceTotal(
      invoiceItems.reduce(
        (sum, item) => sum + item.unitPrice * item.quantity,
        0,
      ),
      1,
    );
    const discountAmount =
      discountInput.trim() === "" ? 0 : Number(discountInput);
    const paymentAmounts = getPaymentAmounts(
      totalAmount,
      discountAmount,
      paymentMode,
      cashAmountInput,
      electronicAmountInput,
    );
    const paidAmount = calculateServiceTotal(
      1,
      paymentAmounts.cash + paymentAmounts.electronic,
    );
    if (
      !patientName ||
      invoiceItems.length === 0 ||
      invoiceItems.some(
        (item) =>
          !item.name.trim() ||
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          !Number.isFinite(item.unitPrice) ||
          item.unitPrice < 0 ||
          (["consultation", "emergency"].includes(item.category) &&
            !item.doctorName),
      )
    ) {
      alert(t("dashboard.patientServiceAndPriceRequired"));
      return;
    }
    if (
      !Number.isFinite(discountAmount) ||
      discountAmount < 0 ||
      discountAmount > totalAmount ||
      !Number.isFinite(paymentAmounts.cash) ||
      paymentAmounts.cash < 0 ||
      !Number.isFinite(paymentAmounts.electronic) ||
      paymentAmounts.electronic < 0
    ) {
      alert(t("dashboard.paymentAmountsInvalid"));
      return;
    }
    const modifiedItems = invoiceItems.filter(
      (item) =>
        item.defaultUnitPrice !== undefined &&
        item.unitPrice !== item.defaultUnitPrice,
    );
    for (const item of modifiedItems) {
      if (
        !window.confirm(
          t("dashboard.modifiedPriceConfirm").replace("{item}", item.name),
        )
      ) {
        return;
      }
    }
    if (patientSubmitStarted.current) return;

    patientSubmitStarted.current = true;
    const stopLoading = beginLoading();
    setIsSavingPatient(true);
    let invoiceSerialIsTemporary = false;

    try {
      const clinicId =
        clinicWorkspaceId || (await getCurrentProfile())?.clinicId || "";
      if (!clinicId) {
        throw new Error("A clinic must be selected before issuing an invoice.");
      }

      let invoiceSerial: string;
      if (navigator.onLine) {
        try {
          const { data: serial, error } = await getSupabaseClient().rpc(
            "next_invoice_serial",
            { p_clinic_id: clinicId },
          );
          if (error) throw error;
          if (
            typeof serial !== "number" ||
            !Number.isSafeInteger(serial) ||
            serial < 1
          ) {
            throw new Error("The central invoice serial is invalid.");
          }
          invoiceSerial = `INV-${String(serial).padStart(4, "0")}`;
        } catch (error) {
          console.warn(
            "Unable to get a central invoice serial; using a temporary serial.",
            error,
          );
          invoiceSerial = `OFFLINE-${Date.now()}`;
          invoiceSerialIsTemporary = true;
        }
      } else {
        invoiceSerial = `OFFLINE-${Date.now()}`;
        invoiceSerialIsTemporary = true;
      }

      const now = new Date();
      const invoiceDate = getLocalDateString(now);
      const invoiceTime = now.toLocaleTimeString(
        language === "ar" ? "ar-EG" : "en-US",
        { hour: "2-digit", minute: "2-digit" },
      );
      const paymentMethod =
        paymentMode === "cash"
          ? "كاش"
          : paymentMode === "split"
            ? "split"
            : electronicMethod;
      const paymentBreakdown: PaymentBreakdown = {
        cash: paymentAmounts.cash,
        electronic: paymentAmounts.electronic,
        method: paymentMode === "cash" ? "كاش" : electronicMethod,
      };
      const paymentTransactions: PaymentTransaction[] =
        paidAmount > 0
          ? [
              {
                type: "payment",
                amount: paidAmount,
                ...paymentBreakdown,
                date: invoiceDate,
                time: invoiceTime,
              },
            ]
          : [];

      const categories = Array.from(
        new Set(invoiceItems.map((item) => item.category)),
      );
      const queueNumber = getQueueNumber(categories[0] ?? "invoice");
      const referringDoctors = Object.entries(referringDoctorIds)
        .filter(
          ([category, id]) =>
            Boolean(id) &&
            invoiceItems.some((item) => item.category === category),
        )
        .map(([, id]) => doctors.find((doctor) => doctor.id === id))
        .filter((doctor): doctor is Doctor => Boolean(doctor));
      const doctorNames = Array.from(
        new Set(
          [
            ...invoiceItems.map((item) => item.doctorName),
            ...referringDoctors.map((doctor) => doctor.name),
          ].filter((name): name is string => Boolean(name)),
        ),
      );

      const newPatient: Patient = {
        id: crypto.randomUUID(),
        name: patientName,
        phone: patientPhone,
        age: patientAge,
        service: invoiceItems.map((item) => item.name).join("، "),
        price: String(totalAmount),
        queueNumber,
        date: invoiceDate,
        time: invoiceTime,
        status: "paid",
        doctorName: doctorNames.join("، ") || undefined,
        procedureDetails: procedureDetails.trim(),
        room:
          invoiceItems.find((item) => item.room)?.room ||
          referringDoctors.find((doctor) => doctor.room)?.room,
        category: categories.join(","),
        quantity: invoiceItems.length === 1 ? invoiceItems[0]!.quantity : undefined,
        unitPrice:
          invoiceItems.length === 1 ? invoiceItems[0]!.unitPrice : undefined,
        totalPrice: totalAmount,
        items: invoiceItems.map((item) => ({ ...item })),
        addedBy: localStorage.getItem("userName") || t("dashboard.unknown"),
        paymentMethod,
        paymentBreakdown,
        discountAmount,
        paidAmount,
        remainingBalance: calculateServiceTotal(
          1,
          totalAmount - discountAmount - paidAmount,
        ),
        invoiceSerial,
        paymentTransactions,
      };

      const savedPatients = readLocalRecords("patients");
      saveLocalRecords("patients", [...savedPatients, newPatient]);

      void syncClinicNow();
      setTodayDate(newPatient.date);
      setPatientsList((currentPatients) => [newPatient, ...currentPatients]);
      setPrintData(newPatient);
      if (invoiceSerialIsTemporary) {
        alert(t("dashboard.invoiceSerialTemporaryWarning"));
      }

      setPatientName("");
      setPatientPhone("");
      setPatientAge("");
      setInvoiceItems([]);
      setPendingInvoiceItems({
        consultation: [],
        emergency: [],
        lab: [],
        radiology: [],
        service: [],
        supply: [],
      });
      setShowInvoiceAddConfirmation(false);
      setOpenCategories({
        consultation: false,
        emergency: false,
        lab: false,
        radiology: false,
        service: false,
        supply: false,
      });
      setCatalogSearch({
        consultation: "",
        emergency: "",
        lab: "",
        radiology: "",
        service: "",
        supply: "",
      });
      setDoctorSearchTerm({ consultation: "", emergency: "" });
      setDoctorSuggestionsOpen({ consultation: false, emergency: false });
      setActiveDoctorSuggestionIndex({ consultation: -1, emergency: -1 });
      setSelectedDoctorIds({ consultation: "", emergency: "" });
      setConsultationType("examination");
      setReferringDoctorIds({
        lab: "",
        radiology: "",
        service: "",
        supply: "",
      });
      setCustomItemValues({
        lab: { name: "", price: "" },
        radiology: { name: "", price: "" },
        service: { name: "", price: "" },
        supply: { name: "", price: "" },
      });
      setShowCustomItemForm({
        lab: false,
        radiology: false,
        service: false,
        supply: false,
      });
      setProcedureDetails("");
      setPaymentMode("cash");
      setElectronicMethod("فيزا");
      setDiscountInput("");
      setCashAmountInput("");
      setElectronicAmountInput("");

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

  const handlePrintReceipt = (patient: Patient) => {
    const items = patient.items?.length ? patient.items : patient.invoiceItems;
    const price =
      patient.price ||
      (patient.totalPrice !== undefined
        ? String(patient.totalPrice)
        : items?.length
          ? String(
              items.reduce(
                (total, item) =>
                  total + calculateServiceTotal(item.quantity, item.unitPrice),
                0,
              ),
            )
          : patient.price);

    setPrintData({ ...patient, items, price });
    window.setTimeout(() => window.print(), 300);
  };

  const persistPatientUpdates = (updatedPatients: Patient[]) => {
    saveLocalRecords("patients", [...updatedPatients].reverse());
    setPatientsList(updatedPatients);
    void syncClinicNow();
  };

  const handleDeletePatient = async (patientToDelete: Patient) => {
    if (userRole !== "admin") return;

    const confirmation = t("dashboard.deletePatientConfirm").replace(
      "{name}",
      patientToDelete.name,
    );
    if (!window.confirm(confirmation)) return;

    try {
      const updatedPatients = patientsList.filter(
        (patient) => patient.id !== patientToDelete.id,
      );
      if (updatedPatients.length === patientsList.length) return;

      saveLocalRecords("patients", [...updatedPatients].reverse());
      setPatientsList(updatedPatients);
      setSettlementPatientId((currentId) =>
        currentId === patientToDelete.id ? "" : currentId,
      );

      const synced = await syncClinicNow();
      window.alert(
        t(
          synced
            ? "dashboard.deletePatientSuccess"
            : "dashboard.deletePatientPendingSync",
        ),
      );
    } catch (error) {
      console.error("Unable to delete patient record.", error);
      window.alert(t("dashboard.deletePatientError"));
    }
  };

  const handleRefund = (patientToRefund: Patient) => {
    if (patientToRefund.status === "refunded") return;
    const refundAmount = getPatientPaymentSummary(patientToRefund).paid;
    const refundConfirmation = t("dashboard.refundConfirm")
      .replace("{price}", String(refundAmount))
      .replace("{name}", patientToRefund.name);
    if (!window.confirm(refundConfirmation)) return;

    const now = new Date();
    const date = getLocalDateString(now);
    const time = now.toLocaleTimeString(language === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const updatedPatients = patientsList.map((patient): Patient => {
      if (patient.id !== patientToRefund.id) return patient;
      const breakdown = getPatientPaymentBreakdown(patient);
      const transactions = getPatientPaymentTransactions(patient);
      return {
        ...patient,
        service: "تم الاسترجاع",
        price: "0",
        totalPrice: 0,
        discountAmount: 0,
        paidAmount: 0,
        remainingBalance: 0,
        paymentBreakdown: {
          cash: 0,
          electronic: 0,
          method: breakdown.method,
        },
        paymentTransactions:
          refundAmount > 0
            ? [
                ...transactions,
                {
                  type: "refund",
                  amount: refundAmount,
                  ...breakdown,
                  date,
                  time,
                },
              ]
            : transactions,
        status: "refunded",
      };
    });

    try {
      persistPatientUpdates(updatedPatients);
      alert(t("dashboard.refundSuccess"));
    } catch (error) {
      console.error("Unable to save the patient refund.", error);
      alert(t("dashboard.savePatientError"));
    }
  };

  const handleSwap = (patientToSwap: Patient) => {
    const newService = window.prompt(
      t("dashboard.newServicePrompt"),
      patientToSwap.service,
    );
    if (!newService || newService === patientToSwap.service) return;
    const newPriceInput = window.prompt(t("dashboard.newPricePrompt"), "150");
    if (newPriceInput === null || newPriceInput.trim() === "") return;
    const newPrice = Number(newPriceInput);
    if (!Number.isFinite(newPrice) || newPrice < 0) {
      alert(t("dashboard.paymentAmountsInvalid"));
      return;
    }

    const summary = getPatientPaymentSummary(patientToSwap);
    const discountAmount = Math.min(summary.discount, newPrice);
    const updatedPatients = patientsList.map((patient): Patient =>
      patient.id === patientToSwap.id
        ? {
            ...patient,
            service: newService,
            price: String(newPrice),
            totalPrice: newPrice,
            discountAmount,
            paidAmount: summary.paid,
            remainingBalance: calculateServiceTotal(
              1,
              newPrice - discountAmount - summary.paid,
            ),
            paymentBreakdown: getPatientPaymentBreakdown(patient),
            paymentTransactions: getPatientPaymentTransactions(patient),
            status: "swapped",
            doctorName: "تم الاستبدال",
            room: "",
          }
        : patient,
    );

    try {
      persistPatientUpdates(updatedPatients);
      alert(t("dashboard.replaceSuccess"));
    } catch (error) {
      console.error("Unable to save the replaced patient service.", error);
      alert(t("dashboard.savePatientError"));
    }
  };

  const handleSettleDebt = (patient: Patient) => {
    const amount = Number(settlementAmountInput);
    const balance = getPatientPaymentSummary(patient);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > balance.remaining
    ) {
      alert(t("dashboard.settlementAmountInvalid"));
      return;
    }

    const cash = settlementMethod === "كاش" ? amount : 0;
    const electronic = cash === 0 ? amount : 0;
    const now = new Date();
    const date = getLocalDateString(now);
    const time = now.toLocaleTimeString(language === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const updatedPatients = patientsList.map((currentPatient): Patient => {
      if (currentPatient.id !== patient.id) return currentPatient;
      const currentBreakdown = getPatientPaymentBreakdown(currentPatient);
      const paidAmount = calculateServiceTotal(1, balance.paid + amount);
      const paymentBreakdown = {
        cash: calculateServiceTotal(1, currentBreakdown.cash + cash),
        electronic: calculateServiceTotal(
          1,
          currentBreakdown.electronic + electronic,
        ),
        method:
          electronic > 0 ? settlementMethod : currentBreakdown.method,
      };
      const transactions = getPatientPaymentTransactions(currentPatient);
      return {
        ...currentPatient,
        paidAmount,
        remainingBalance: calculateServiceTotal(
          1,
          balance.total - balance.discount - paidAmount,
        ),
        paymentBreakdown,
        paymentMethod:
          paymentBreakdown.cash > 0 && paymentBreakdown.electronic > 0
            ? "split"
            : paymentBreakdown.electronic > 0
              ? paymentBreakdown.method
              : "كاش",
        paymentTransactions: [
          ...transactions,
          {
            type: "payment",
            amount,
            cash,
            electronic,
            method: settlementMethod,
            date,
            time,
          },
        ],
      };
    });

    try {
      persistPatientUpdates(updatedPatients);
      setSettlementPatientId("");
      setSettlementAmountInput("");
    } catch (error) {
      console.error("Unable to save the debt settlement.", error);
      alert(t("dashboard.savePatientError"));
    }
  };

  const handleRefundCredit = (patient: Patient) => {
    const summary = getPatientPaymentSummary(patient);
    const refundAmount = Math.max(0, -summary.remaining);
    if (
      refundAmount <= 0 ||
      !window.confirm(
        t("dashboard.creditRefundConfirm")
          .replace("{amount}", String(refundAmount))
          .replace("{name}", patient.name),
      )
    ) {
      return;
    }

    const now = new Date();
    const date = getLocalDateString(now);
    const time = now.toLocaleTimeString(language === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const updatedPatients = patientsList.map((currentPatient): Patient => {
      if (currentPatient.id !== patient.id) return currentPatient;
      const currentBreakdown = getPatientPaymentBreakdown(currentPatient);
      const cashRefund = Math.min(currentBreakdown.cash, refundAmount);
      const electronicRefund = Math.min(
        currentBreakdown.electronic,
        refundAmount - cashRefund,
      );
      const paidAmount = calculateServiceTotal(
        1,
        summary.paid - refundAmount,
      );
      const paymentBreakdown = {
        cash: calculateServiceTotal(1, currentBreakdown.cash - cashRefund),
        electronic: calculateServiceTotal(
          1,
          currentBreakdown.electronic - electronicRefund,
        ),
        method: currentBreakdown.method,
      };
      return {
        ...currentPatient,
        paidAmount,
        remainingBalance: calculateServiceTotal(
          1,
          summary.total - summary.discount - paidAmount,
        ),
        paymentBreakdown,
        paymentMethod:
          paymentBreakdown.cash > 0 && paymentBreakdown.electronic > 0
            ? "split"
            : paymentBreakdown.electronic > 0
              ? paymentBreakdown.method
              : "كاش",
        paymentTransactions: [
          ...getPatientPaymentTransactions(currentPatient),
          {
            type: "refund",
            amount: refundAmount,
            cash: cashRefund,
            electronic: electronicRefund,
            method: currentBreakdown.method,
            date,
            time,
          },
        ],
      };
    });

    try {
      persistPatientUpdates(updatedPatients);
    } catch (error) {
      console.error("Unable to save the credit refund.", error);
      alert(t("dashboard.savePatientError"));
    }
  };

  const resetDailyLog = () => {
    const employeeName =
      userRole === "admin"
        ? employeeFilterName
        : userRole === "employee"
          ? displayName
          : "";
    if (!employeeName) {
      alert(t("dashboard.selectEmployeeToReset"));
      return;
    }

    if (!window.confirm(t("dashboard.resetDailyLogConfirm"))) return;

    const currentDate = getLocalDateString();
    const archivedAt = new Date().toISOString();
    let archivedCount = 0;
    const updatedPatients = patientsList.map((patient): Patient => {
      if (
        patient.date !== currentDate ||
        patient.addedBy !== employeeName ||
        patient.archivedAt
      ) {
        return patient;
      }
      archivedCount += 1;
      return {
        ...patient,
        archivedAt,
        archivedBy: displayName,
      };
    });

    if (archivedCount === 0) {
      alert(t("dashboard.noDailyRecordsToArchive"));
      return;
    }

    try {
      persistPatientUpdates(updatedPatients);
      setTodayDate(currentDate);
      setShowArchivedDailyRecords(false);
      alert(
        t("dashboard.dailyLogArchived").replace(
          "{count}",
          String(archivedCount),
        ),
      );
    } catch (error) {
      console.error("Unable to archive the employee daily log.", error);
      alert(t("dashboard.savePatientError"));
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

  // تصفية اليومية في التبويب الثاني
  const selectedDoctor = doctors.find((doctor) => doctor.id === doctorFilterId);
  const employeeNames = Array.from(
    new Set(
      patientsList
        .map((patient) => patient.addedBy?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  ).sort((a, b) => a.localeCompare(b, language));
  const visibleDailyLogPatients = patientsList.filter((patient) => {
    if (!showArchivedDailyRecords && patient.archivedAt) return false;
    if (userRole === "employee") return patient.addedBy === displayName;
    if (userRole === "admin" && employeeFilterName) {
      return patient.addedBy === employeeFilterName;
    }
    return true;
  });
  const dateFilteredPatients = visibleDailyLogPatients.filter((patient) => {
    const patientDate =
      normalizeDailyLogDate(patient.date) ||
      normalizeDailyLogDate(patient.updated_at);
    return (
      (!startDate && !endDate) ||
      (Boolean(patientDate) &&
        (!startDate || patientDate >= startDate) &&
        (!endDate || patientDate <= endDate))
    );
  });
  const dailyLogFinancialSummary = dateFilteredPatients.reduce(
    (summary, patient) => {
      const { remaining, discount } = getPatientPaymentSummary(patient);
      if (remaining > 0) {
        summary.debtCount += 1;
        summary.debtTotal = calculateServiceTotal(
          1,
          summary.debtTotal + remaining,
        );
      } else if (remaining < 0) {
        summary.creditCount += 1;
        summary.creditTotal = calculateServiceTotal(
          1,
          summary.creditTotal + Math.abs(remaining),
        );
      }
      if (discount > 0) {
        summary.discountCount += 1;
        summary.discountTotal = calculateServiceTotal(
          1,
          summary.discountTotal + discount,
        );
      }
      return summary;
    },
    {
      debtCount: 0,
      debtTotal: 0,
      creditCount: 0,
      creditTotal: 0,
      discountCount: 0,
      discountTotal: 0,
    },
  );
  const filteredPatients = dateFilteredPatients.filter((patient) => {
    const matchesSearch =
      patient.name.includes(searchTerm) || patient.phone.includes(searchTerm);
    const matchesDoctor =
      !selectedDoctor ||
      getPatientDoctorNames(patient).includes(selectedDoctor.name) ||
      getPatientItemsForDoctor(patient, selectedDoctor.name).length > 0;
    const { remaining, discount } = getPatientPaymentSummary(patient);
    const matchesFinancialFilter =
      dailyLogFinancialFilter === "all" ||
      (dailyLogFinancialFilter === "debts" && remaining > 0) ||
      (dailyLogFinancialFilter === "credits" && remaining < 0) ||
      (dailyLogFinancialFilter === "discounts" && discount > 0);
    return matchesSearch && matchesDoctor && matchesFinancialFilter;
  });
  const formatDailyLogAmount = (amount: number) =>
    amount.toLocaleString(language === "ar" ? "ar-EG" : "en-US", {
      maximumFractionDigits: 2,
    });

  const todayRevenue = visibleDailyLogPatients.reduce(
    (sum, patient) => sum + getPatientRevenueOnDate(patient, todayDate),
    0,
  );
  const totalAmount = calculateServiceTotal(
    invoiceItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    ),
    1,
  );
  const previewDiscountAmount = Number.isFinite(Number(discountInput))
    ? Number(discountInput)
    : 0;
  const previewPaymentAmounts = getPaymentAmounts(
    totalAmount,
    previewDiscountAmount,
    paymentMode,
    cashAmountInput,
    electronicAmountInput,
  );
  const previewPaidAmount = calculateServiceTotal(
    1,
    [previewPaymentAmounts.cash, previewPaymentAmounts.electronic].reduce(
      (sum, amount) => sum + (Number.isFinite(amount) ? amount : 0),
      0,
    ),
  );
  const previewRemainingBalance = calculateServiceTotal(
    1,
    totalAmount - previewDiscountAmount - previewPaidAmount,
  );
  const serviceCategories: InvoiceCategory[] = [
    "consultation",
    "emergency",
    "lab",
    "radiology",
    "service",
    "supply",
  ];
  const receiptItems = printData?.items ?? [];
  const receiptPaymentSummary = printData
    ? getPatientPaymentSummary(printData)
    : null;
  const receiptPaymentBreakdown = printData
    ? getPatientPaymentBreakdown(printData)
    : null;
  const receiptCategoryCount = new Set(
    receiptItems.map((item) => item.category),
  ).size;
  const receiptScale = Math.min(
    1,
    90 /
      (47 +
        receiptItems.length * 3 +
        receiptCategoryCount * 2),
  );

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
        <div className="mb-4 flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3 text-gray-600 shadow-sm dark:border-gray-700 dark:bg-gray-800">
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
          <div className="flex flex-wrap items-center gap-2">
            {/* زر المصروفات (يظهر للجميع) */}
            <button
              type="button"
              disabled={isNavigating}
              onClick={() => navigate("/admin")}
              aria-label={
                userRole === "admin"
                  ? t("nav.adminDashboard")
                  : t("nav.recordExpenses")
              }
              className="min-h-10 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 transition-transform hover:bg-blue-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-900/60"
            >
              {userRole === "admin"
                ? t("nav.adminDashboard")
                : t("nav.recordExpenses")}
            </button>
            {/* أزرار المدير فقط */}
            {userRole === "admin" && (
                <>
                  <button
                    type="button"
                    disabled={isNavigating}
                    onClick={() => navigate("/users")}
                    aria-label={t("nav.manageUsers")}
                    className="min-h-10 rounded-lg border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-800 transition-transform hover:bg-orange-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-orange-700 dark:bg-orange-950/40 dark:text-orange-200 dark:hover:bg-orange-900/60"
                  >
                    {t("nav.manageUsers")}
                  </button>
                  <button
                    type="button"
                    disabled={isNavigating}
                    onClick={() => navigate("/settings")}
                    aria-label={t("nav.clinicDetails")}
                    className="min-h-10 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 transition-transform hover:bg-teal-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-200 dark:hover:bg-teal-900/60"
                  >
                    {t("nav.clinicDetails")}
                  </button>
                </>
              )}

            {userRole === "admin" && (
              <button
                type="button"
                disabled={isNavigating}
                onClick={() => navigate("/doctors")}
                aria-label={t("nav.manageDoctors")}
                className="min-h-10 rounded-lg border border-purple-200 bg-purple-50 px-4 py-2 text-sm font-semibold text-purple-800 transition-transform hover:bg-purple-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-purple-700 dark:bg-purple-950/40 dark:text-purple-200 dark:hover:bg-purple-900/60"
              >
                {t("nav.manageDoctors")}
              </button>
            )}

            {/* زر تسجيل الخروج (للجميع) */}
            <button
              type="button"
              disabled={isNavigating || isSigningOut}
              aria-label={t("dashboard.signOut")}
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
              className="min-h-10 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800 transition-transform hover:bg-red-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-700 dark:bg-red-950/40 dark:text-red-200 dark:hover:bg-red-900/60"
            >
              {t("dashboard.signOut")}
            </button>
          </div>
        </div>

        {excelScopeKey && (
          <div className="w-full max-w-5xl">
            <PersistentExcelControls
              data={patientsList}
              fileName="patients.xlsx"
              scopeKey={excelScopeKey}
            />
          </div>
        )}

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
            {t("dashboard.dailyLog")}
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
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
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
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                  placeholder={t("dashboard.searchPhonePlaceholder")}
                />
              </div>

              {/* قائمة الاقتراحات (تظهر أسفل الحقلين) */}
              {/* قائمة الاقتراحات */}
              {showSuggestions &&
                suggestions.length > 0 &&
                (patientName.length >= 2 || patientPhone.length >= 2) && (
                  <div
                    className="absolute z-10 mt-1 max-h-40 w-[calc(100%-4rem)] overflow-y-auto rounded-lg border border-gray-200 bg-white text-gray-900 shadow-lg dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                    style={{ top: "150px" }}
                  >
                    <div className="border-b bg-blue-50 p-2 text-xs font-bold text-blue-800 dark:border-gray-700 dark:bg-blue-950 dark:text-blue-100">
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
                              ? "text-xs text-gray-200"
                              : "text-xs text-gray-500 dark:text-gray-300"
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
                  className="w-full border border-gray-300 rounded-lg p-2 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                  placeholder={t("dashboard.age")}
                />
              </div>

              <section className="space-y-4" dir={direction}>
                <h3 className="font-semibold text-gray-800">
                  {t("dashboard.serviceType")}
                </h3>
                <div className="space-y-3">
                  {serviceCategories.map((category) => {
                    const isOpen = openCategories[category];
                    const categoryStyle = invoiceCategoryStyles[category];
                    const invoicedCount = invoiceItems.filter(
                      (item) => item.category === category,
                    ).length;
                    const categoryPendingItems =
                      pendingInvoiceItems[category];
                    const search = catalogSearch[category];
                    const catalogType: ClinicServiceType | null =
                      category === "lab" ||
                      category === "radiology" ||
                      category === "service" ||
                      category === "supply"
                        ? category
                        : null;
                    const categoryServices = catalogType
                      ? clinicServices.filter((service) => {
                          if (service.type !== catalogType) return false;
                          if (
                            catalogType === "service" &&
                            consultationMasterIds.has(service.master_id ?? "")
                          ) {
                            return false;
                          }
                          return getClinicServiceDisplayName(
                            service,
                            language,
                          )
                            .toLocaleLowerCase()
                            .includes(search.toLocaleLowerCase());
                        })
                      : [];
                    const categoryDoctors =
                      category === "emergency"
                        ? doctors.filter(
                            (doctor) => doctor.is_emergency === true,
                          )
                        : category === "consultation"
                          ? doctors
                          : [];
                    const doctorCategory =
                      category === "consultation" || category === "emergency"
                        ? category
                        : null;
                    const doctorSearchValue = doctorCategory
                      ? doctorSearchTerm[doctorCategory]
                      : "";
                    const normalizedDoctorSearch =
                      doctorSearchValue.trim().toLocaleLowerCase();
                    const filteredCategoryDoctors = categoryDoctors.filter(
                      (doctor) =>
                        [
                          doctor.name,
                          doctor.specialty,
                          doctor.room ?? "",
                        ].some((value) =>
                          value
                            .toLocaleLowerCase()
                            .includes(normalizedDoctorSearch),
                        ),
                    );
                    const selectedDoctorId = doctorCategory
                      ? selectedDoctorIds[doctorCategory]
                      : "";
                    const selectedDoctor = categoryDoctors.find(
                      (doctor) => doctor.id === selectedDoctorId,
                    );
                    const selectedDoctorPrice =
                      selectedDoctor && doctorCategory
                        ? doctorCategory === "consultation" &&
                          consultationType === "consultation"
                          ? selectedDoctor.consultationPrice ??
                            selectedDoctor.price
                          : selectedDoctor.examinationPrice ??
                            selectedDoctor.price
                        : 0;
                    const pendingDoctorItem: InvoiceItem | null =
                      selectedDoctor && doctorCategory
                        ? {
                            id: `pending-doctor-${selectedDoctor.id}`,
                            category: doctorCategory,
                            masterId: null,
                            name: `${
                              doctorCategory === "consultation"
                                ? t(
                                    consultationType === "consultation"
                                      ? "dashboard.consultationOption"
                                      : "dashboard.examinationOption",
                                  )
                                : t("dashboard.categoryEmergency")
                            } - ${selectedDoctor.name}`,
                            unitPrice: selectedDoctorPrice,
                            defaultUnitPrice: selectedDoctorPrice,
                            consultationType:
                              doctorCategory === "consultation"
                                ? consultationType
                                : undefined,
                            quantity: 1,
                            isCustom: false,
                            doctorName: selectedDoctor.name,
                            room: selectedDoctor.room || undefined,
                          }
                        : null;
                    const pendingItemsForCategory = [
                      ...categoryPendingItems,
                      ...(pendingDoctorItem ? [pendingDoctorItem] : []),
                    ];
                    const pendingCount = pendingItemsForCategory.length;
                    const selectedCount = invoicedCount + pendingCount;
                    const pendingSubtotal = pendingItemsForCategory.reduce(
                      (sum, item) =>
                        sum +
                        calculateServiceTotal(item.quantity, item.unitPrice),
                      0,
                    );
                    const suggestionsAreVisible =
                      doctorCategory !== null &&
                      doctorSuggestionsOpen[doctorCategory];
                    const activeSuggestionIndex = doctorCategory
                      ? activeDoctorSuggestionIndex[doctorCategory]
                      : 0;
                    const selectCategoryDoctor = (doctor: Doctor) => {
                      if (!doctorCategory) return;
                      setSelectedDoctorIds((current) => ({
                        ...current,
                        [doctorCategory]: doctor.id,
                      }));
                      setShowInvoiceAddConfirmation(false);
                      setDoctorSearchTerm((current) => ({
                        ...current,
                        [doctorCategory]: "",
                      }));
                      setDoctorSuggestionsOpen((current) => ({
                        ...current,
                        [doctorCategory]: false,
                      }));
                      setActiveDoctorSuggestionIndex((current) => ({
                        ...current,
                        [doctorCategory]: -1,
                      }));
                    };
                    const addPendingItemsToInvoice = () => {
                      if (pendingItemsForCategory.length === 0) return;
                      setInvoiceItems((items) => [
                        ...items,
                        ...pendingItemsForCategory.map((item) => ({
                          ...item,
                          id: crypto.randomUUID(),
                        })),
                      ]);
                      setPendingInvoiceItems((items) => ({
                        ...items,
                        [category]: [],
                      }));
                      if (doctorCategory) {
                        setSelectedDoctorIds((current) => ({
                          ...current,
                          [doctorCategory]: "",
                        }));
                        setDoctorSearchTerm((current) => ({
                          ...current,
                          [doctorCategory]: "",
                        }));
                        setDoctorSuggestionsOpen((current) => ({
                          ...current,
                          [doctorCategory]: false,
                        }));
                        setActiveDoctorSuggestionIndex((current) => ({
                          ...current,
                          [doctorCategory]: -1,
                        }));
                      }
                      setOpenCategories((current) => ({
                        ...current,
                        [category]: false,
                      }));
                      setShowInvoiceAddConfirmation(true);
                    };

                    return (
                      <section
                        key={category}
                        className={`relative rounded-lg border ${
                          isOpen && doctorCategory
                            ? "overflow-visible"
                            : "overflow-hidden"
                        } ${categoryStyle.border} bg-white`}
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={`category-panel-${category}`}
                          onClick={() =>
                            setOpenCategories((current) => ({
                              ...current,
                              [category]: !current[category],
                            }))
                          }
                          className={`flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-start font-semibold text-gray-800 ${categoryStyle.header}`}
                        >
                          <span className="flex min-w-0 flex-wrap items-center gap-2">
                            <span>{getInvoiceCategoryLabel(category, t)}</span>
                            {selectedCount > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                                <span aria-hidden="true">✔</span>
                                {t("dashboard.selected")}
                              </span>
                            )}
                          </span>
                          <span className="flex items-center gap-3">
                            <span
                              aria-label={`${selectedCount} ${t("dashboard.selected")}`}
                              className={`rounded-full px-3 py-1 text-sm font-bold ring-1 ring-black/10 ${
                                selectedCount > 0
                                  ? categoryStyle.selectedCount
                                  : "bg-white/80 text-gray-700"
                              }`}
                            >
                              {selectedCount}
                            </span>
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 20 20"
                              fill="none"
                              className={`h-5 w-5 transition-transform ${
                                isOpen ? "rotate-180" : ""
                              }`}
                            >
                              <path
                                d="m5 7.5 5 5 5-5"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                        </button>

                        {isOpen && (
                          <div
                            id={`category-panel-${category}`}
                            className={`space-y-3 border-t ${categoryStyle.border} p-3 sm:p-4`}
                          >
                            {category === "consultation" && (
                              <label
                                htmlFor="consultation-type"
                                className="block font-semibold text-gray-700"
                              >
                                {t("dashboard.consultationType")}
                                <select
                                  id="consultation-type"
                                  value={consultationType}
                                  onChange={(event) =>
                                    setConsultationType(
                                      event.target.value as ConsultationType,
                                    )
                                  }
                                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                                >
                                  <option value="consultation">
                                    {t("dashboard.consultationOption")}
                                  </option>
                                  <option value="examination">
                                    {t("dashboard.examinationOption")}
                                  </option>
                                </select>
                              </label>
                            )}
                            {(category === "consultation" ||
                              category === "emergency") && (
                              <div className="space-y-2">
                                <label
                                  htmlFor={`category-search-${category}`}
                                  className="block font-semibold text-gray-700"
                                >
                                  {t("dashboard.searchDoctor")}
                                </label>
                                <div
                                  ref={(element) => {
                                    if (doctorCategory) {
                                      doctorPickerRefs.current[doctorCategory] =
                                        element;
                                    }
                                  }}
                                  className="relative"
                                >
                                  <div className="flex gap-2">
                                  <input
                                    id={`category-search-${category}`}
                                    type="search"
                                    role="combobox"
                                    aria-autocomplete="list"
                                    aria-expanded={suggestionsAreVisible}
                                    aria-controls={`doctor-suggestions-${category}`}
                                    aria-activedescendant={
                                      suggestionsAreVisible &&
                                      filteredCategoryDoctors[
                                        activeSuggestionIndex
                                      ]
                                        ? `doctor-option-${category}-${activeSuggestionIndex}`
                                        : undefined
                                    }
                                    value={doctorSearchValue}
                                    onChange={(event) => {
                                      if (!doctorCategory) return;
                                      const value = event.target.value;
                                      setDoctorSearchTerm((current) => ({
                                        ...current,
                                        [doctorCategory]: value,
                                      }));
                                      setDoctorSuggestionsOpen((current) => ({
                                        ...current,
                                        [doctorCategory]:
                                          value.trim().length > 0,
                                      }));
                                      setActiveDoctorSuggestionIndex(
                                        (current) => ({
                                          ...current,
                                          [doctorCategory]: -1,
                                        }),
                                      );
                                      if (value.trim().length > 0) {
                                        setSelectedDoctorIds((current) => ({
                                          ...current,
                                          [doctorCategory]: "",
                                        }));
                                      }
                                    }}
                                    onFocus={() => {
                                      if (
                                        doctorCategory &&
                                        normalizedDoctorSearch.length > 0
                                      ) {
                                        setDoctorSuggestionsOpen((current) => ({
                                          ...current,
                                          [doctorCategory]: true,
                                        }));
                                      }
                                    }}
                                    onKeyDown={(event) => {
                                      if (!doctorCategory) return;
                                      if (event.key === "Escape") {
                                        setDoctorSuggestionsOpen((current) => ({
                                          ...current,
                                          [doctorCategory]: false,
                                        }));
                                        setActiveDoctorSuggestionIndex(
                                          (current) => ({
                                            ...current,
                                            [doctorCategory]: -1,
                                          }),
                                        );
                                        return;
                                      }
                                      if (
                                        event.key === "Enter" &&
                                        (suggestionsAreVisible ||
                                          normalizedDoctorSearch.length > 0)
                                      ) {
                                        event.preventDefault();
                                        if (
                                          suggestionsAreVisible &&
                                          filteredCategoryDoctors.length > 0
                                        ) {
                                          const doctor =
                                            filteredCategoryDoctors[
                                              activeSuggestionIndex
                                            ] ?? filteredCategoryDoctors[0];
                                          if (doctor) {
                                            selectCategoryDoctor(doctor);
                                          }
                                        }
                                        return;
                                      }
                                      if (
                                        (event.key === "ArrowDown" ||
                                          event.key === "ArrowUp") &&
                                        filteredCategoryDoctors.length > 0
                                      ) {
                                        event.preventDefault();
                                        setDoctorSuggestionsOpen((current) => ({
                                          ...current,
                                          [doctorCategory]: true,
                                        }));
                                        setActiveDoctorSuggestionIndex(
                                          (current) => {
                                            const currentIndex =
                                              current[doctorCategory];
                                            const nextIndex =
                                              event.key === "ArrowDown"
                                                ? currentIndex < 0
                                                  ? 0
                                                  : (currentIndex + 1) %
                                                    filteredCategoryDoctors.length
                                                : currentIndex < 0
                                                  ? filteredCategoryDoctors.length -
                                                    1
                                                  : (currentIndex -
                                                      1 +
                                                      filteredCategoryDoctors.length) %
                                                    filteredCategoryDoctors.length;
                                            return {
                                              ...current,
                                              [doctorCategory]: nextIndex,
                                            };
                                          },
                                        );
                                      }
                                    }}
                                    className="min-w-0 flex-1 rounded-lg border border-gray-300 p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                                    placeholder={t(
                                      "dashboard.searchDoctorPlaceholder",
                                    )}
                                  />
                                    <button
                                      type="button"
                                      aria-label={t(
                                        "dashboard.showDoctorsList",
                                      )}
                                      aria-haspopup="listbox"
                                      aria-expanded={suggestionsAreVisible}
                                      aria-controls={`doctor-suggestions-${category}`}
                                      onClick={() => {
                                        if (!doctorCategory) return;
                                        const shouldOpen =
                                          !doctorSuggestionsOpen[doctorCategory];
                                        setDoctorSuggestionsOpen((current) => ({
                                          ...current,
                                          [doctorCategory]: shouldOpen,
                                        }));
                                        setActiveDoctorSuggestionIndex(
                                          (current) => ({
                                            ...current,
                                            [doctorCategory]: -1,
                                          }),
                                        );
                                        if (shouldOpen) {
                                          window.requestAnimationFrame(() => {
                                            doctorPickerRefs.current[
                                              doctorCategory
                                            ]
                                              ?.querySelector<HTMLInputElement>(
                                                '[role="combobox"]',
                                              )
                                              ?.focus();
                                          });
                                        }
                                      }}
                                      className="rounded-lg border border-gray-300 bg-gray-100 px-3 text-gray-700 hover:bg-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                                    >
                                      <svg
                                        aria-hidden="true"
                                        viewBox="0 0 20 20"
                                        fill="none"
                                        className={`h-5 w-5 transition-transform ${
                                          suggestionsAreVisible
                                            ? "rotate-180"
                                            : ""
                                        }`}
                                      >
                                        <path
                                          d="m5 7.5 5 5 5-5"
                                          stroke="currentColor"
                                          strokeWidth="1.8"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                        />
                                      </svg>
                                    </button>
                                  </div>
                                  {suggestionsAreVisible && (
                                    <div
                                      id={`doctor-suggestions-${category}`}
                                      className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-600 dark:bg-gray-800"
                                    >
                                      {filteredCategoryDoctors.length > 0 ? (
                                        <div role="listbox">
                                          {filteredCategoryDoctors.map(
                                            (doctor, index) => (
                                              <button
                                                key={doctor.id}
                                                id={`doctor-option-${category}-${index}`}
                                                type="button"
                                                role="option"
                                                tabIndex={-1}
                                                aria-selected={
                                                  doctor.id === selectedDoctorId
                                                }
                                                onClick={() =>
                                                  selectCategoryDoctor(doctor)
                                                }
                                                className={`flex w-full flex-col gap-1 px-3 py-2 text-start hover:bg-blue-50 dark:hover:bg-gray-700 ${
                                                  index ===
                                                  activeSuggestionIndex
                                                    ? "bg-blue-50 dark:bg-gray-700"
                                                    : ""
                                                }`}
                                              >
                                                <span className="font-semibold text-gray-900 dark:text-white">
                                                  {doctor.name}
                                                </span>
                                                <span className="text-sm text-gray-600 dark:text-gray-300">
                                                  {doctor.specialty} ·{" "}
                                                  {t("dashboard.room")}:{" "}
                                                  {doctor.room || "-"} ·{" "}
                                                  {category === "consultation" &&
                                                  consultationType ===
                                                    "consultation"
                                                    ? doctor.consultationPrice ??
                                                      doctor.price
                                                    : doctor.examinationPrice ??
                                                      doctor.price}{" "}
                                                  {t("common.currency")}
                                                </span>
                                              </button>
                                            ),
                                          )}
                                        </div>
                                      ) : (
                                        <p
                                          role="status"
                                          className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300"
                                        >
                                          {t("dashboard.noMatchingDoctors")}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                                {selectedDoctor ? (
                                  <p
                                    role="status"
                                    className="text-sm font-medium text-blue-700 dark:text-blue-300"
                                  >
                                    {t("dashboard.selectedDoctor")}:{" "}
                                    {selectedDoctor.name} (
                                    {selectedDoctorPrice}{" "}
                                    {t("common.currency")})
                                  </p>
                                ) : (
                                  <p className="text-sm text-gray-500 dark:text-gray-400">
                                    {t("dashboard.selectDoctor")}
                                  </p>
                                )}
                              </div>
                            )}

                            {catalogType && (
                              <>
                                <label
                                  htmlFor={`referring-doctor-${catalogType}`}
                                  className="block font-semibold text-gray-700"
                                >
                                  {t("dashboard.referringDoctor")}
                                </label>
                                <select
                                  id={`referring-doctor-${catalogType}`}
                                  value={referringDoctorIds[catalogType]}
                                  onChange={(event) =>
                                    setReferringDoctorIds((current) => ({
                                      ...current,
                                      [catalogType]: event.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-gray-300 bg-white p-2 dark:bg-gray-700 dark:text-white dark:border-gray-600"
                                >
                                  <option value="">
                                    {t("dashboard.noDoctor")}
                                  </option>
                                  {doctors.map((doctor) => (
                                    <option key={doctor.id} value={doctor.id}>
                                      {doctor.name} ({doctor.specialty})
                                    </option>
                                  ))}
                                </select>
                                <label
                                  htmlFor={`category-search-${category}`}
                                  className="block font-semibold text-gray-700"
                                >
                                  {t("dashboard.searchCatalog")}
                                </label>
                                <input
                                  id={`category-search-${category}`}
                                  type="search"
                                  value={search}
                                  onChange={(event) =>
                                    setCatalogSearch((current) => ({
                                      ...current,
                                      [category]: event.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-gray-300 p-2 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                                  placeholder={t("dashboard.searchCatalog")}
                                />
                                {serviceCatalogError && (
                                  <p
                                    role="alert"
                                    className="text-sm text-red-700"
                                  >
                                    {serviceCatalogError}
                                  </p>
                                )}
                                {categoryServices.length > 0 ? (
                                  <ul className="space-y-2">
                                    {categoryServices.map((service) => {
                                      const name = getClinicServiceDisplayName(
                                        service,
                                        language,
                                      );
                                      const pendingItem =
                                        categoryPendingItems.find(
                                          (item) =>
                                            item.name === name &&
                                            item.masterId ===
                                              (service.master_id ?? null),
                                        );
                                      return (
                                        <li
                                          key={service.id}
                                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 p-3"
                                        >
                                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                                            <input
                                              type="checkbox"
                                              checked={Boolean(pendingItem)}
                                              onChange={(event) => {
                                                setShowInvoiceAddConfirmation(
                                                  false,
                                                );
                                                if (
                                                  !event.target.checked &&
                                                  pendingItem
                                                ) {
                                                  setPendingInvoiceItems(
                                                    (items) => ({
                                                      ...items,
                                                      [catalogType]:
                                                        items[
                                                          catalogType
                                                        ].filter(
                                                          (item) =>
                                                            item.id !==
                                                            pendingItem.id,
                                                        ),
                                                    }),
                                                  );
                                                  return;
                                                }
                                                if (event.target.checked) {
                                                  const referringDoctor =
                                                    doctors.find(
                                                      (doctor) =>
                                                        doctor.id ===
                                                        referringDoctorIds[
                                                          catalogType
                                                        ],
                                                    );
                                                  setPendingInvoiceItems(
                                                    (items) => ({
                                                      ...items,
                                                      [catalogType]: [
                                                        ...items[catalogType],
                                                        {
                                                          id: crypto.randomUUID(),
                                                          category:
                                                            service.type,
                                                          masterId:
                                                            service.master_id ??
                                                            null,
                                                          name,
                                                          unitPrice:
                                                            service.default_price,
                                                          defaultUnitPrice:
                                                            service.default_price,
                                                          quantity: 1,
                                                          isCustom:
                                                            !service.master_id,
                                                          doctorName:
                                                            referringDoctor?.name,
                                                          room:
                                                            referringDoctor?.room ||
                                                            undefined,
                                                        },
                                                      ],
                                                    }),
                                                  );
                                                }
                                              }}
                                              className="h-4 w-4 accent-blue-600"
                                            />
                                            {name}
                                          </label>
                                          <span className="text-sm text-gray-600">
                                            {service.default_price}{" "}
                                            {t("common.currency")}
                                          </span>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                ) : (
                                  <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
                                    {t("dashboard.noCatalogResults")}
                                  </p>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowCustomItemForm((current) => ({
                                      ...current,
                                      [catalogType]: !current[catalogType],
                                    }))
                                  }
                                  className="w-full rounded-lg border border-blue-300 px-3 py-2 font-semibold text-blue-700 hover:bg-blue-50"
                                >
                                  {showCustomItemForm[catalogType]
                                    ? t("common.cancel")
                                    : t("dashboard.addCustomInvoiceItem")}
                                </button>
                                {showCustomItemForm[catalogType] && (
                                  <div className="grid gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-gray-800 sm:grid-cols-3 dark:border-blue-800 dark:bg-blue-950/30 dark:text-gray-100">
                                    <label className="text-sm font-semibold">
                                      {t("dashboard.itemName")}
                                      <input
                                        value={
                                          customItemValues[catalogType].name
                                        }
                                        onChange={(event) =>
                                          setCustomItemValues((current) => ({
                                            ...current,
                                            [catalogType]: {
                                              ...current[catalogType],
                                              name: event.target.value,
                                            },
                                          }))
                                        }
                                        maxLength={120}
                                        className="mt-1 w-full rounded border border-gray-300 bg-white p-2 font-normal dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                                      />
                                    </label>
                                    <label className="text-sm font-semibold">
                                      {t("dashboard.unitPrice")}
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={
                                          customItemValues[catalogType].price
                                        }
                                        onChange={(event) =>
                                          setCustomItemValues((current) => ({
                                            ...current,
                                            [catalogType]: {
                                              ...current[catalogType],
                                              price: event.target.value,
                                            },
                                          }))
                                        }
                                        className="mt-1 w-full rounded border border-gray-300 bg-white p-2 font-normal dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      disabled={isSavingCustomItem}
                                      onClick={() =>
                                        void addCustomItemToPendingSelection(
                                          catalogType,
                                        )
                                      }
                                      className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:col-span-3"
                                    >
                                      {isSavingCustomItem
                                        ? t("settings.saving")
                                        : t("dashboard.addToPending")}
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                            <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-950/30">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="font-semibold text-gray-800 dark:text-gray-100">
                                  {t("dashboard.pendingItems")}
                                  {pendingCount > 0 && (
                                    <span className="ms-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-100">
                                      {pendingCount}
                                    </span>
                                  )}
                                </h4>
                              </div>
                              {pendingCount > 0 ? (
                                <>
                                  <ul className="space-y-2">
                                    {pendingItemsForCategory.map((item) => {
                                      const isPendingDoctor =
                                        item.id === pendingDoctorItem?.id;
                                      return (
                                        <li
                                          key={item.id}
                                          className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-2 dark:bg-gray-800"
                                        >
                                          <span className="min-w-0 flex-1 font-medium">
                                            {item.name}
                                          </span>
                                          {!isPendingDoctor && (
                                            <label className="flex items-center gap-1 text-sm">
                                              {t("dashboard.quantity")}
                                              <input
                                                type="number"
                                                min="1"
                                                step="1"
                                                value={item.quantity}
                                                onChange={(event) => {
                                                  const quantity = Number(
                                                    event.target.value,
                                                  );
                                                  if (
                                                    !Number.isInteger(
                                                      quantity,
                                                    ) ||
                                                    quantity < 1
                                                  ) {
                                                    return;
                                                  }
                                                  setPendingInvoiceItems(
                                                    (items) => ({
                                                      ...items,
                                                      [category]: items[
                                                        category
                                                      ].map((pendingItem) =>
                                                        pendingItem.id ===
                                                        item.id
                                                          ? {
                                                              ...pendingItem,
                                                              quantity,
                                                            }
                                                          : pendingItem,
                                                      ),
                                                    }),
                                                  );
                                                }}
                                                className="w-16 rounded border border-gray-300 p-1 dark:border-gray-600 dark:bg-gray-700"
                                                aria-label={`${t("dashboard.quantity")} ${item.name}`}
                                              />
                                            </label>
                                          )}
                                          <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                                            {item.quantity} × {item.unitPrice} ={" "}
                                            {calculateServiceTotal(
                                              item.quantity,
                                              item.unitPrice,
                                            )}{" "}
                                            {t("common.currency")}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (
                                                isPendingDoctor &&
                                                doctorCategory
                                              ) {
                                                setSelectedDoctorIds(
                                                  (current) => ({
                                                    ...current,
                                                    [doctorCategory]: "",
                                                  }),
                                                );
                                              } else {
                                                setPendingInvoiceItems(
                                                  (items) => ({
                                                    ...items,
                                                    [category]: items[
                                                      category
                                                    ].filter(
                                                      (pendingItem) =>
                                                        pendingItem.id !==
                                                        item.id,
                                                    ),
                                                  }),
                                                );
                                              }
                                              setShowInvoiceAddConfirmation(
                                                false,
                                              );
                                            }}
                                            className="rounded bg-red-100 px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-200"
                                          >
                                            {t("dashboard.removeItem")}
                                          </button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                  <div className="flex items-center justify-between border-t border-blue-200 pt-2 font-bold dark:border-blue-800">
                                    <span>{t("dashboard.pendingSubtotal")}</span>
                                    <span>
                                      {pendingSubtotal}{" "}
                                      {t("common.currency")}
                                    </span>
                                  </div>
                                </>
                              ) : (
                                <p className="text-sm text-gray-500 dark:text-gray-400">
                                  {t("dashboard.noPendingItems")}
                                </p>
                              )}
                              <button
                                type="button"
                                disabled={pendingCount === 0}
                                onClick={addPendingItemsToInvoice}
                                className="w-full rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {t("dashboard.addToInvoice")}
                              </button>
                            </div>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>

                {showInvoiceAddConfirmation && (
                  <p
                    role="status"
                    className="rounded-lg bg-green-100 p-3 font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-200"
                  >
                    {t("dashboard.itemsAddedToInvoice")}
                  </p>
                )}

                {serviceCategories.some(
                  (category) =>
                    category !== "consultation" && openCategories[category],
                ) && (
                  <div>
                    <label
                      htmlFor="procedure-details"
                      className="mb-1 block font-semibold text-gray-700"
                    >
                      {t("dashboard.procedureDetails")}
                    </label>
                    <textarea
                      id="procedure-details"
                      value={procedureDetails}
                      onChange={(event) =>
                        setProcedureDetails(event.target.value)
                      }
                      className="w-full rounded-lg border border-gray-300 p-2 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                      rows={3}
                      dir={direction}
                      placeholder={t("dashboard.procedurePlaceholder")}
                    />
                  </div>
                )}

                <div className="space-y-3 rounded-lg border border-gray-200 p-3">
                  <h4 className="font-bold text-gray-800">
                    {t("dashboard.invoiceItems")}
                  </h4>
                  {invoiceItems.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      {t("dashboard.invoiceEmpty")}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[640px] text-start">
                        <thead>
                          <tr className="border-b text-sm text-gray-600">
                            <th className="p-2">{t("dashboard.serviceType")}</th>
                            <th className="p-2">{t("dashboard.itemName")}</th>
                            <th className="p-2">{t("dashboard.quantity")}</th>
                            <th className="p-2">{t("dashboard.unitPrice")}</th>
                            <th className="p-2">{t("dashboard.totalPrice")}</th>
                            <th className="p-2">{t("dashboard.actions")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {invoiceItems.map((item) => {
                            const priceModified =
                              item.defaultUnitPrice !== undefined &&
                              item.unitPrice !== item.defaultUnitPrice;
                            return (
                              <tr key={item.id} className="border-b">
                              <td className="p-2">
                                {getInvoiceCategoryLabel(item.category, t)}
                              </td>
                              <td className="p-2">
                                <div>{item.name}</div>
                                {item.room && (
                                  <div className="text-xs text-gray-500">
                                    {t("dashboard.roomNumber")} {item.room}
                                  </div>
                                )}
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={item.quantity}
                                  onChange={(event) => {
                                    const quantity = Number(event.target.value);
                                    setInvoiceItems((items) =>
                                      items.map((current) =>
                                        current.id === item.id
                                          ? { ...current, quantity }
                                          : current,
                                      ),
                                    );
                                  }}
                                  className="w-20 rounded border border-gray-300 p-1 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
                                  aria-label={`${t("dashboard.quantity")} ${item.name}`}
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.unitPrice}
                                  onChange={(event) => {
                                    const unitPrice = Number(event.target.value);
                                    setInvoiceItems((items) =>
                                      items.map((current) =>
                                        current.id === item.id
                                          ? { ...current, unitPrice }
                                          : current,
                                      ),
                                    );
                                  }}
                                  className={`w-28 rounded border p-1 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 ${
                                    priceModified
                                      ? "border-amber-500 bg-amber-50 dark:border-amber-400"
                                      : "border-gray-300 dark:border-gray-600"
                                  }`}
                                  aria-label={`${t("dashboard.unitPrice")} ${item.name}`}
                                />
                                {priceModified && (
                                  <span
                                    className="ms-1 font-bold text-amber-700"
                                    aria-label={t("dashboard.modifiedPriceIndicator")}
                                    title={t("dashboard.modifiedPriceIndicator")}
                                  >
                                    !
                                  </span>
                                )}
                              </td>
                              <td className="p-2">
                                {calculateServiceTotal(
                                  item.quantity,
                                  item.unitPrice,
                                )}{" "}
                                {t("common.currency")}
                              </td>
                              <td className="p-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInvoiceItems((items) =>
                                      items.filter(
                                        (current) => current.id !== item.id,
                                      ),
                                    )
                                  }
                                  className="rounded bg-red-100 px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-200"
                                >
                                  {t("dashboard.removeItem")}
                                </button>
                              </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="flex items-center justify-between rounded-lg bg-green-50 p-3 font-bold text-green-800 dark:bg-green-950 dark:text-green-100">
                    <span>{t("dashboard.totalPrice")}</span>
                    <output aria-live="polite">
                      {totalAmount} {t("common.currency")}
                    </output>
                  </div>
                </div>
              </section>
              {/* وسيلة الدفع */}

              <section className="space-y-3 rounded-lg border border-gray-200 p-3">
                <label className="block font-semibold text-gray-700">
                  {t("dashboard.paymentMethod")}
                  <select
                    value={paymentMode}
                    onChange={(event) =>
                      setPaymentMode(event.target.value as PaymentMode)
                    }
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-800 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                  >
                    <option value="cash">{t("dashboard.fullCash")}</option>
                    <option value="electronic">
                      {t("dashboard.fullElectronic")}
                    </option>
                    <option value="split">{t("dashboard.splitPayment")}</option>
                  </select>
                </label>
                {paymentMode !== "split" && (
                  <label className="block font-semibold text-gray-700">
                    {t("dashboard.paidAmount")}
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentMode === "cash"
                          ? cashAmountInput ||
                            String(
                              Math.max(
                                0,
                                totalAmount - previewDiscountAmount,
                              ),
                            )
                          : electronicAmountInput ||
                            String(
                              Math.max(
                                0,
                                totalAmount - previewDiscountAmount,
                              ),
                            )
                      }
                      onChange={(event) =>
                        paymentMode === "cash"
                          ? setCashAmountInput(event.target.value)
                          : setElectronicAmountInput(event.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-gray-300 p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                    />
                  </label>
                )}
                {paymentMode === "split" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block font-semibold text-gray-700">
                      {t("dashboard.cashAmount")}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={cashAmountInput}
                        onChange={(event) =>
                          setCashAmountInput(event.target.value)
                        }
                        className="mt-1 w-full rounded-lg border border-gray-300 p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                      />
                    </label>
                    <label className="block font-semibold text-gray-700">
                      {t("dashboard.electronicAmount")}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={electronicAmountInput}
                        onChange={(event) =>
                          setElectronicAmountInput(event.target.value)
                        }
                        className="mt-1 w-full rounded-lg border border-gray-300 p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                      />
                    </label>
                  </div>
                )}
                {(paymentMode === "electronic" ||
                  paymentMode === "split") && (
                  <label className="block font-semibold text-gray-700">
                    {t("dashboard.electronicMethod")}
                    <select
                      value={electronicMethod}
                      onChange={(event) =>
                        setElectronicMethod(event.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                    >
                      <option value="فيزا">{t("dashboard.card")}</option>
                      <option value="محفظة إلكترونية">
                        {t("dashboard.wallet")}
                      </option>
                      <option value="انستاباي">
                        {t("dashboard.instapay")}
                      </option>
                      <option value="تحويل بنكي">
                        {t("dashboard.bankTransfer")}
                      </option>
                    </select>
                  </label>
                )}
                <label className="block font-semibold text-gray-700">
                  {t("dashboard.discount")}
                  <input
                    type="number"
                    min="0"
                    max={totalAmount}
                    step="0.01"
                    value={discountInput}
                    onChange={(event) => setDiscountInput(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-gray-300 p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                  />
                </label>
                <div className="grid gap-2 rounded-lg bg-gray-100 p-3 text-sm text-gray-800 sm:grid-cols-3 dark:bg-gray-800 dark:text-white">
                  <div className="text-gray-700 dark:text-gray-200">
                    {t("dashboard.paidAmount")}:{" "}
                    <strong className="text-gray-900 dark:text-white">
                      {previewPaidAmount} {t("common.currency")}
                    </strong>
                  </div>
                  <div className="text-gray-700 dark:text-gray-200">
                    {t("dashboard.remainingBalance")}:{" "}
                    <strong className="text-gray-900 dark:text-white">
                      {Math.abs(previewRemainingBalance)}{" "}
                      {t("common.currency")}
                    </strong>
                  </div>
                  <div className="font-semibold text-gray-900 dark:text-white">
                    {previewRemainingBalance > 0
                      ? t("dashboard.debtStatus")
                      : previewRemainingBalance < 0
                        ? t("dashboard.creditStatus")
                        : t("dashboard.paidStatus")}
                  </div>
                </div>
              </section>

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

        {/* تبويب اليومية */}
        {activeTab === "list" && (
          <div className="bg-white p-6 rounded-xl shadow-xl w-full max-w-4xl">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-bold text-gray-800">{t("dashboard.dailyLog")}</h2>
              <div className="flex flex-wrap items-center gap-2">
                {userRole === "admin" && todayDate && (
                  <div className="rounded-lg bg-green-100 px-4 py-2 font-bold text-green-800">
                    {t("dashboard.todayRevenue")} {todayRevenue}{" "}
                    {t("common.currency")}
                  </div>
                )}
                {(userRole === "employee" || userRole === "admin") && (
                  <button
                    type="button"
                    disabled={userRole === "employee" && !displayName}
                    onClick={resetDailyLog}
                    className="rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("dashboard.resetDailyLog")}
                  </button>
                )}
              </div>
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                  {t("dashboard.recordsFor")}:{" "}
                  {userRole === "admin"
                    ? employeeFilterName || t("dashboard.allEmployees")
                    : displayName}
                </p>
                {userRole === "admin" && (
                  <select
                    aria-label={t("dashboard.filterByEmployee")}
                    value={employeeFilterName}
                    onChange={(event) =>
                      setEmployeeFilterName(event.target.value)
                    }
                    className="rounded-lg border border-gray-300 bg-white p-2 dark:bg-gray-700 dark:text-white dark:border-gray-600"
                  >
                    <option value="">{t("dashboard.allEmployees")}</option>
                    {employeeNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
                  <input
                    type="checkbox"
                    checked={showArchivedDailyRecords}
                    onChange={(event) =>
                      setShowArchivedDailyRecords(event.target.checked)
                    }
                    className="h-4 w-4"
                  />
                  {t("dashboard.showArchivedDailyLog")}
                </label>
            </div>

            <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <input
                type="text"
                placeholder={t("dashboard.searchPatients")}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full rounded-lg border border-gray-300 p-3 focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:border-gray-600"
              />
              <select
                aria-label={t("dashboard.filterByDoctor")}
                value={doctorFilterId}
                onChange={(event) => setDoctorFilterId(event.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white p-3 dark:bg-gray-700 dark:text-white dark:border-gray-600"
              >
                <option value="">{t("dashboard.allDoctors")}</option>
                {doctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.name}
                  </option>
                ))}
              </select>
              <div>
                <label
                  htmlFor="daily-log-start-date"
                  className="mb-1 block text-sm font-bold text-gray-700 dark:text-gray-300"
                >
                  {t("admin.fromDate")}
                </label>
                <input
                  id="daily-log-start-date"
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  className="w-full rounded-lg border border-gray-300 p-3 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="daily-log-end-date"
                  className="mb-1 block text-sm font-bold text-gray-700 dark:text-gray-300"
                >
                  {t("admin.toDate")}
                </label>
                <input
                  id="daily-log-end-date"
                  type="date"
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                  className="w-full rounded-lg border border-gray-300 p-3 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </div>
            </div>

            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-red-50 p-4 dark:bg-red-950/30">
                <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                  {t("dashboard.totalDebts")}
                </p>
                <p className="mt-1 text-xl font-bold text-red-950 dark:text-red-100">
                  {formatDailyLogAmount(dailyLogFinancialSummary.debtTotal)}{" "}
                  {t("common.currency")}
                </p>
              </div>
              <div className="rounded-lg bg-purple-50 p-4 dark:bg-purple-950/30">
                <p className="text-sm font-semibold text-purple-800 dark:text-purple-200">
                  {t("dashboard.totalCredits")}
                </p>
                <p className="mt-1 text-xl font-bold text-purple-950 dark:text-purple-100">
                  {formatDailyLogAmount(dailyLogFinancialSummary.creditTotal)}{" "}
                  {t("common.currency")}
                </p>
              </div>
              <div className="rounded-lg bg-amber-50 p-4 dark:bg-amber-950/30">
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                  {t("dashboard.totalDiscounts")}
                </p>
                <p className="mt-1 text-xl font-bold text-amber-950 dark:text-amber-100">
                  {formatDailyLogAmount(dailyLogFinancialSummary.discountTotal)}{" "}
                  {t("common.currency")}
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label={t("dashboard.financialStatusFilters")}
              className="mb-4 flex flex-wrap gap-2"
            >
              {(
                [
                  {
                    filter: "all",
                    label: t("dashboard.allFinancialStatuses"),
                    count: dateFilteredPatients.length,
                  },
                  {
                    filter: "debts",
                    label: t("dashboard.withDebts"),
                    count: dailyLogFinancialSummary.debtCount,
                  },
                  {
                    filter: "credits",
                    label: t("dashboard.withCredit"),
                    count: dailyLogFinancialSummary.creditCount,
                  },
                  {
                    filter: "discounts",
                    label: t("dashboard.withDiscount"),
                    count: dailyLogFinancialSummary.discountCount,
                  },
                ] satisfies {
                  filter: DailyLogFinancialFilter;
                  label: string;
                  count: number;
                }[]
              ).map(({ filter, label, count }) => {
                const isSelected = dailyLogFinancialFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setDailyLogFinancialFilter(filter)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold transition ${
                      isSelected
                        ? "border-blue-700 bg-blue-700 text-white"
                        : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                    }`}
                  >
                    {label}
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        isSelected
                          ? "bg-white/20 text-white"
                          : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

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
                  {filteredPatients.map((p, idx) => {
                    const rowItems = selectedDoctor
                      ? getPatientItemsForDoctor(p, selectedDoctor.name)
                      : getPatientInvoiceItems(p);
                    const serviceLineItems =
                      rowItems.length > 0
                        ? rowItems.map((item) => {
                            const quantity =
                              Number.isFinite(Number(item.quantity)) &&
                              Number(item.quantity) > 0
                                ? Number(item.quantity)
                                : 1;
                            const totalPrice =
                              item.totalPrice ??
                              (Number.isFinite(Number(item.unitPrice))
                                ? Number(item.unitPrice) * quantity
                                : undefined);
                            return {
                              ...item,
                              quantity,
                              unitPrice:
                                item.unitPrice ??
                                (totalPrice !== undefined
                                  ? totalPrice / quantity
                                  : undefined),
                              totalPrice,
                            };
                          })
                        : [
                            {
                              id: `legacy-${p.id}`,
                              name: p.service,
                              quantity:
                                Number.isFinite(Number(p.quantity)) &&
                                Number(p.quantity) > 0
                                  ? Number(p.quantity)
                                  : 1,
                              unitPrice:
                                p.unitPrice ??
                                Number(p.totalPrice ?? p.price) /
                                  (Number(p.quantity) > 0
                                    ? Number(p.quantity)
                                    : 1),
                              totalPrice: Number(p.totalPrice ?? p.price),
                            },
                          ];
                    const doctorNames = getPatientDoctorNames(p);
                    const rowPrice =
                      selectedDoctor && rowItems.length > 0
                        ? serviceLineItems.reduce(
                            (sum, item) => sum + (item.totalPrice ?? 0),
                            0,
                          )
                        : p.price;
                    const financialSummary = getPatientPaymentSummary(p);
                    const paymentBreakdown = getPatientPaymentBreakdown(p);
                    return (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="p-3 border-b font-bold text-blue-600">
                        #{formatQueueNumber(p.queueNumber)}
                      </td>
                      <td className="p-3 border-b">
                        <div>{p.name}</div>
                        {p.archivedAt && (
                          <span className="mt-1 inline-flex rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-700">
                            {t("dashboard.archivedStatus")}
                          </span>
                        )}
                      </td>
                      <td className="p-3 border-b">
                        <div className="space-y-1">
                          {serviceLineItems.map((item, itemIndex) => (
                            <div key={`${item.id}-${itemIndex}`}>
                              <div>
                                {rowItems.length === 0
                                  ? translateServiceLabel(
                                      item.name,
                                      language,
                                      t,
                                    )
                                  : item.name}
                              </div>
                              <div className="text-xs text-gray-500">
                                {t("dashboard.quantity")}: {item.quantity} ×{" "}
                                {item.unitPrice ?? "—"} {t("common.currency")} ={" "}
                                {item.totalPrice ?? "—"} {t("common.currency")}
                              </div>
                            </div>
                          ))}
                        </div>
                        {doctorNames.length > 0 && (
                          <div className="text-xs text-gray-500">
                            {t("dashboard.doctorLabel")}{" "}
                            {doctorNames.map((name, doctorIndex) => {
                              const doctor = doctors.find(
                                (item) => item.name === name,
                              );
                              return (
                                <Fragment key={`${name}-${doctorIndex}`}>
                                  {doctorIndex > 0 ? "، " : ""}
                                  {doctor ? (
                                    <Link
                                      href={`/doctors/${encodeURIComponent(doctor.id)}`}
                                      className="text-blue-700 underline hover:text-blue-900"
                                    >
                                      {name}
                                    </Link>
                                  ) : (
                                    name
                                  )}
                                </Fragment>
                              );
                            })}
                          </div>
                        )}
                        {p.procedureDetails && (
                          <div className="text-xs text-gray-500">
                            {t("dashboard.detailsLabel")} {p.procedureDetails}
                          </div>
                        )}
                      </td>
                      <td className="p-3 border-b">
                        <div>
                          {rowPrice} {t("common.currency")}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.status !== "refunded" &&
                            (financialSummary.remaining > 0 ? (
                              <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200">
                                {t("dashboard.debtStatus")}:{" "}
                                {formatDailyLogAmount(financialSummary.remaining)}{" "}
                                {t("common.currency")}
                              </span>
                            ) : financialSummary.remaining < 0 ? (
                              <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800 dark:bg-purple-900/40 dark:text-purple-200">
                                {t("dashboard.creditStatus")}:{" "}
                                {formatDailyLogAmount(
                                  Math.abs(financialSummary.remaining),
                                )}{" "}
                                {t("common.currency")}
                              </span>
                            ) : (
                              <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-200">
                                {t("dashboard.paidStatus")}
                              </span>
                            ))}
                          {financialSummary.discount > 0 && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                              {t("dashboard.discountStatus")}:{" "}
                              {formatDailyLogAmount(financialSummary.discount)}{" "}
                              {t("common.currency")}
                            </span>
                          )}
                          {paymentBreakdown.cash > 0 &&
                            paymentBreakdown.electronic > 0 && (
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                                {t("dashboard.splitStatus")}
                              </span>
                            )}
                        </div>
                      </td>
                      <td className="p-3 border-b text-sm text-gray-600 dark:text-gray-300">{p.date}</td>
                      <td className="p-3 border-b text-sm text-gray-600 dark:text-gray-300">{p.time}</td>
                      <td className="p-3 border-b text-sm">
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            disabled={p.status === "refunded"}
                            onClick={() => handleRefund(p)}
                            className="rounded bg-red-100 px-2 py-1 text-xs text-red-600 hover:bg-red-200 disabled:opacity-50"
                          >
                            {t("dashboard.refund")}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwap(p)}
                            className="rounded bg-blue-100 px-2 py-1 text-xs text-blue-600 hover:bg-blue-200"
                          >
                            {t("dashboard.replace")}
                          </button>
                          {userRole === "admin" && (
                            <button
                              type="button"
                              onClick={() => void handleDeletePatient(p)}
                              className="rounded bg-red-100 px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-200"
                            >
                              {t("dashboard.deletePatient")}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handlePrintReceipt(p)}
                            className="rounded bg-blue-100 px-2 py-1 text-xs text-blue-700 hover:bg-blue-200"
                          >
                            {t("dashboard.printReceipt")}
                          </button>
                          {financialSummary.remaining > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettlementPatientId(p.id);
                                setSettlementAmountInput(
                                  String(financialSummary.remaining),
                                );
                                setSettlementMethod("كاش");
                              }}
                              className="rounded bg-green-100 px-2 py-1 text-xs text-green-800 hover:bg-green-200"
                            >
                              {t("dashboard.settleDebt")}
                            </button>
                          )}
                          {financialSummary.remaining < 0 && (
                            <button
                              type="button"
                              onClick={() => handleRefundCredit(p)}
                              className="rounded bg-purple-100 px-2 py-1 text-xs text-purple-800 hover:bg-purple-200"
                            >
                              {t("dashboard.refundCredit")}
                            </button>
                          )}
                        </div>
                        {settlementPatientId === p.id && (
                          <div className="mt-2 space-y-2 rounded border p-2">
                            <input
                              type="number"
                              min="0.01"
                              max={financialSummary.remaining}
                              step="0.01"
                              value={settlementAmountInput}
                              onChange={(event) =>
                                setSettlementAmountInput(event.target.value)
                              }
                              aria-label={t("dashboard.settlementAmount")}
                              className="w-full rounded border p-1 dark:bg-gray-700 dark:text-white"
                            />
                            <select
                              value={settlementMethod}
                              onChange={(event) =>
                                setSettlementMethod(event.target.value)
                              }
                              aria-label={t("dashboard.electronicMethod")}
                              className="w-full rounded border p-1 dark:bg-gray-700 dark:text-white"
                            >
                              <option value="كاش">{t("dashboard.cash")}</option>
                              <option value="فيزا">{t("dashboard.card")}</option>
                              <option value="محفظة إلكترونية">
                                {t("dashboard.wallet")}
                              </option>
                              <option value="انستاباي">
                                {t("dashboard.instapay")}
                              </option>
                              <option value="تحويل بنكي">
                                {t("dashboard.bankTransfer")}
                              </option>
                            </select>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => handleSettleDebt(p)}
                                className="rounded bg-green-700 px-2 py-1 text-xs font-semibold text-white"
                              >
                                {t("dashboard.confirmSettlement")}
                              </button>
                              <button
                                type="button"
                                onClick={() => setSettlementPatientId("")}
                                className="rounded border px-2 py-1 text-xs"
                              >
                                {t("common.cancel")}
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                  {filteredPatients.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center p-6 text-gray-500">
                        {dailyLogFinancialFilter === "all"
                          ? t("dashboard.noResults")
                          : t("dashboard.noFinancialMatches")}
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
              width: `${100 / receiptScale}%`,
              minHeight: `${91 / receiptScale}mm`,
              padding: "1.5mm",
              border: "0.5px solid black",
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              transform: `scale(${receiptScale})`,
              transformOrigin: direction === "rtl" ? "top right" : "top left",
            }}
          >
            <header
              style={{
                display: "flex",
                alignItems: "center",
                gap: "2mm",
                minWidth: 0,
              }}
            >
              {clinicLogoUrl && (
              <div
                role="img"
                aria-label={`${t("dashboard.clinicLogo")} ${clinicName}`}
                style={{
                  flex: "0 0 24px",
                  width: "24px",
                  height: "24px",
                  backgroundImage: `url("${clinicLogoUrl}")`,
                  backgroundPosition: "center",
                  backgroundRepeat: "no-repeat",
                  backgroundSize: "contain",
                }}
              />
              )}
              <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                <h2
                  style={{
                    margin: 0,
                    fontSize: "11pt",
                    fontWeight: "bold",
                    lineHeight: 1.05,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {clinicName || t("dashboard.printClinic")}
                </h2>
                {(clinicPhone || clinicAddress) && (
                  <p
                    style={{
                      display: "flex",
                      gap: "2mm",
                      margin: "0.6mm 0 0",
                      fontSize: "7pt",
                      lineHeight: 1.1,
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {clinicPhone && <span>{clinicPhone}</span>}
                    {clinicAddress && (
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {clinicAddress}
                      </span>
                    )}
                  </p>
                )}
              </div>
            </header>
            <hr style={{ border: 0, borderTop: "0.5px solid black", margin: "1mm 0" }} />

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "2mm",
                marginBottom: "1mm",
                fontSize: "7pt",
                whiteSpace: "nowrap",
              }}
            >
              <span>
                <strong>#</strong>{" "}
                {formatQueueNumber(printData.queueNumber)}
              </span>
              <span>
                <strong>{t("dashboard.date")}:</strong> {printData.date}
                {" | "}
                <strong>{t("dashboard.time")}:</strong> {printData.time}
              </span>
            </div>
            <div
              style={{
                marginBottom: "0.8mm",
                fontSize: "7pt",
                fontWeight: "bold",
                direction: "ltr",
                textAlign: direction === "rtl" ? "right" : "left",
              }}
            >
              {t("dashboard.invoiceSerial")}:{" "}
              {printData.invoiceSerial ||
                formatQueueNumber(printData.queueNumber) ||
                "—"}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                columnGap: "2mm",
                rowGap: "0.6mm",
                marginBottom: "1mm",
                fontSize: "7pt",
                lineHeight: 1.1,
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <strong>{t("dashboard.name")}:</strong> {printData.name}
              </span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <strong>{t("dashboard.printDoctor")}:</strong>{" "}
                {printData.doctorName || "—"}
              </span>
              {printData.room && (
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <strong>{t("dashboard.roomNumber")}</strong> {printData.room}
                </span>
              )}
            </div>
            <hr style={{ border: 0, borderTop: "0.5px solid black", margin: "0 0 1mm" }} />

            <div style={{ fontSize: "7pt", fontWeight: "bold", marginBottom: "0.5mm" }}>
              {printData.items?.length
                ? t("dashboard.invoiceItems")
                : translateServiceLabel(printData.service, language, t)}
            </div>
            {printData.items && printData.items.length > 0 && (
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  tableLayout: "fixed",
                  margin: 0,
                  fontSize: "6.5pt",
                  lineHeight: 1,
                }}
              >
                <colgroup>
                  <col style={{ width: "42%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "23%" }} />
                  <col style={{ width: "23%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={{ textAlign: "start", border: "0.5px solid black", padding: "0.5mm" }}>
                      {t("dashboard.itemName")}
                    </th>
                    <th style={{ textAlign: "center", border: "0.5px solid black", padding: "0.5mm", fontSize: "6pt" }}>
                      {t("dashboard.quantity")}
                    </th>
                    <th style={{ textAlign: direction === "rtl" ? "right" : "left", border: "0.5px solid black", padding: "0.5mm", fontSize: "6pt" }}>
                      {t("dashboard.unitPrice")}
                    </th>
                    <th style={{ textAlign: direction === "rtl" ? "right" : "left", border: "0.5px solid black", padding: "0.5mm", fontSize: "6pt" }}>
                      {t("dashboard.totalPrice")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {serviceCategories.map((category) => {
                    const categoryItems = printData.items!.filter(
                      (item) => item.category === category,
                    );
                    if (categoryItems.length === 0) return null;
                    return (
                      <Fragment key={category}>
                        <tr>
                          <th
                            colSpan={4}
                            style={{
                              padding: "0.6mm 0.5mm 0.3mm",
                              textAlign: "start",
                              border: "0.5px solid black",
                              fontSize: "6.5pt",
                            }}
                          >
                            {getInvoiceCategoryLabel(category, t)}
                          </th>
                        </tr>
                        {categoryItems.map((item) => (
                          <tr key={item.id}>
                            <td
                              title={item.name}
                              style={{
                                padding: "0.45mm 0.5mm",
                                border: "0.5px solid #777",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {item.name}
                            </td>
                            <td
                              style={{
                                textAlign: "center",
                                padding: "0.45mm 0.5mm",
                                border: "0.5px solid #777",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {item.quantity}
                            </td>
                            <td
                              style={{
                                textAlign: direction === "rtl" ? "right" : "left",
                                padding: "0.45mm 0.5mm",
                                border: "0.5px solid #777",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {item.unitPrice}
                              {item.defaultUnitPrice !== undefined &&
                                item.unitPrice !== item.defaultUnitPrice && (
                                  <span
                                    aria-label={t("dashboard.modifiedPriceIndicator")}
                                    style={{
                                      marginInlineStart: "1mm",
                                      color: "#b45309",
                                      fontWeight: "bold",
                                    }}
                                  >
                                    !
                                  </span>
                                )}
                            </td>
                            <td
                              style={{
                                textAlign: direction === "rtl" ? "right" : "left",
                                padding: "0.45mm 0.5mm",
                                border: "0.5px solid #777",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {calculateServiceTotal(item.quantity, item.unitPrice)}
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
            {printData.procedureDetails && (
              <p
                style={{
                  margin: "0.7mm 0 0",
                  fontSize: "6pt",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                <strong>{t("dashboard.procedureDetails")}:</strong>{" "}
                {printData.procedureDetails}
              </p>
            )}
            {printData.quantity && printData.quantity > 1 && !printData.items?.length && (
              <p style={{ margin: "0.5mm 0", fontSize: "7pt" }}>
                <strong>{t("dashboard.quantity")}:</strong> {printData.quantity}
                {printData.unitPrice !== undefined && (
                  <> × {printData.unitPrice} {t("common.currency")}</>
                )}
              </p>
            )}
            <footer style={{ marginTop: "auto", paddingTop: "1mm" }}>
              {receiptPaymentBreakdown && (
                <p style={{ margin: "0 0 0.7mm", fontSize: "7pt" }}>
                  <strong>{t("dashboard.printPaymentMethod")}</strong>{" "}
                  {receiptPaymentBreakdown.cash > 0 &&
                  receiptPaymentBreakdown.electronic > 0
                    ? t("dashboard.paymentSplit")
                        .replace(
                          "{cash}",
                          String(receiptPaymentBreakdown.cash),
                        )
                        .replace(
                          "{electronic}",
                          String(receiptPaymentBreakdown.electronic),
                        )
                        .replace(
                          "{method}",
                          translatePaymentMethod(
                            receiptPaymentBreakdown.method,
                            t,
                          ),
                        )
                    : translatePaymentMethod(
                        receiptPaymentBreakdown.electronic > 0
                          ? receiptPaymentBreakdown.method
                          : "كاش",
                        t,
                      )}
                </p>
              )}
              {receiptPaymentSummary && receiptPaymentSummary.discount > 0 && (
                <p style={{ margin: "0 0 0.5mm", fontSize: "7pt" }}>
                  <strong>{t("dashboard.discount")}:</strong>{" "}
                  {receiptPaymentSummary.discount} {t("common.currency")}
                </p>
              )}
              {receiptPaymentSummary && (
                <p style={{ margin: "0 0 0.5mm", fontSize: "7pt" }}>
                  <strong>{t("dashboard.paidAmount")}:</strong>{" "}
                  {receiptPaymentSummary.paid} {t("common.currency")}
                </p>
              )}
              {receiptPaymentSummary &&
                receiptPaymentSummary.remaining > 0 && (
                  <p style={{ margin: "0 0 0.5mm", fontSize: "7pt" }}>
                    <strong>{t("dashboard.remainingBalance")}:</strong>{" "}
                    {receiptPaymentSummary.remaining} {t("common.currency")} (
                    {t("dashboard.debtStatus")})
                  </p>
                )}
              {receiptPaymentSummary &&
                receiptPaymentSummary.remaining < 0 && (
                  <p style={{ margin: "0 0 0.5mm", fontSize: "7pt" }}>
                    <strong>{t("dashboard.creditStatus")}:</strong>{" "}
                    {Math.abs(receiptPaymentSummary.remaining)}{" "}
                    {t("common.currency")}
                  </p>
                )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  borderTop: "1px solid black",
                  paddingTop: "1mm",
                  fontSize: "10pt",
                  fontWeight: "bold",
                }}
              >
                <span>{t("dashboard.totalPrice")}</span>
                <span>
                  {printData.price} {t("common.currency")}
                </span>
              </div>
              <p
                style={{
                  textAlign: "center",
                  margin: "1mm 0 0",
                  fontSize: "6.5pt",
                  lineHeight: 1.1,
                }}
              >
                {t("dashboard.recoveryWish")}
              </p>
            </footer>
          </div>
        )}
      </div>
    </>
  );
}
