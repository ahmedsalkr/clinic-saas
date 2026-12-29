"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCurrentProfile,
} from "@/lib/auth";
import { readLocalRecords, saveLocalRecords } from "@/lib/clinic-sync";
import { navigateTo } from "@/lib/navigation";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import { useLanguage, useTranslations } from "@/components/LanguageProvider";
import { getLocalDateString } from "@/lib/utils";
import { labTests, medicalSupplies } from "@/lib/medical-data";
import { masterRadiology } from "@/lib/master-catalog";
import PersistentExcelControls from "@/components/PersistentExcelControls";
import {
  isPersistentExcelFileActive,
  updatePersistentExcelFile,
} from "@/lib/excel-persistent";

interface Expense {
  id: string;
  type: string;
  name: string;
  amount: number;
  reason: string;
  date: string;
  time: string;
  addedBy: string;
  paymentMethod?: string;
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

type RevenueCategory =
  | "consultation"
  | "emergency"
  | "lab"
  | "radiology"
  | "service"
  | "supply";

interface RevenueInvoiceItem {
  category?: string;
  name?: string;
  masterId?: string | null;
  doctorName?: string;
  quantity?: number;
  unitPrice?: number;
  totalPrice?: number;
}

interface Patient {
  id: string;
  name: string;
  phone: string;
  age: string;
  service: string;
  price: string | number;
  totalPrice?: string | number;
  quantity?: number;
  unitPrice?: number;
  items?: RevenueInvoiceItem[];
  invoiceItems?: RevenueInvoiceItem[];
  queueNumber: number | string;
  date: string;
  time: string;
  addedBy?: string;
  doctorName?: string;
  procedureDetails?: string;
  room?: string;
  category?: string;
  paymentMethod?: string;
  status?: "paid" | "refunded" | "swapped" | "pending";
}

interface EmployeeRevenueLine {
  category: RevenueCategory;
  name: string;
  doctorName?: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

interface EmployeeBreakdown {
  name: string;
  total: number;
  categoryTotals: Record<RevenueCategory, number>;
  items: EmployeeRevenueLine[];
}

const revenueCategoryAliases: Record<string, RevenueCategory> = {
  consultation: "consultation",
  consultations: "consultation",
  emergency: "emergency",
  lab: "lab",
  labs: "lab",
  laboratory: "lab",
  radiology: "radiology",
  imaging: "radiology",
  service: "service",
  services: "service",
  procedure: "service",
  procedures: "service",
  supply: "supply",
  supplies: "supply",
  "كشوفات": "consultation",
  "كشف": "consultation",
  "طوارئ": "emergency",
  "معمل": "lab",
  "معمل وأشعة": "lab",
  "أشعة": "radiology",
  "خدمات": "service",
  "مستلزمات": "supply",
};

function getRevenueCategory(value: unknown): RevenueCategory | null {
  if (typeof value !== "string") return null;
  return revenueCategoryAliases[value.trim().toLowerCase()] ?? null;
}

function getLegacyPatientCategory(patient: Patient): RevenueCategory {
  const explicitCategory = getRevenueCategory(patient.category);
  if (explicitCategory) return explicitCategory;

  const service = patient.service.trim();
  const serviceCategory = getRevenueCategory(service);
  if (serviceCategory) return serviceCategory;
  if (/^(كشف|consultation)(?:\s|$|-)/i.test(service)) return "consultation";
  if (/^(طوارئ|emergency)(?:\s|$|-)/i.test(service)) return "emergency";
  if (/^(معمل|lab|laboratory)(?:\s|$|-)/i.test(service)) return "lab";
  if (/^(أشعة|radiology|imaging)(?:\s|$|-)/i.test(service)) {
    return "radiology";
  }
  if (/^(مستلزمات|supply|supplies)(?:\s|$|-)/i.test(service)) return "supply";
  if (labTests.some((item) => item.ar === service || item.en === service)) {
    return "lab";
  }
  if (
    masterRadiology.some((item) => item.ar === service || item.en === service)
  ) {
    return "radiology";
  }
  if (
    medicalSupplies.some((item) => item.ar === service || item.en === service)
  ) {
    return "supply";
  }
  return "service";
}

function buildEmployeeBreakdowns(
  patients: Patient[],
  unknownEmployeeLabel: string,
): EmployeeBreakdown[] {
  const employees = new Map<string, EmployeeBreakdown>();
  const createEmployee = (name: string): EmployeeBreakdown => ({
    name,
    total: 0,
    categoryTotals: {
      consultation: 0,
      emergency: 0,
      lab: 0,
      radiology: 0,
      service: 0,
      supply: 0,
    },
    items: [],
  });

  for (const patient of patients) {
    const employeeName = patient.addedBy?.trim() || unknownEmployeeLabel;
    const employee =
      employees.get(employeeName) ?? createEmployee(employeeName);
    employees.set(employeeName, employee);

    const refunded =
      patient.status === "refunded" || patient.service === "تم الاسترجاع";
    const pending = patient.status === "pending";
    const patientTotal = Number(patient.price);
    if (
      !refunded &&
      !pending &&
      Number.isFinite(patientTotal) &&
      patientTotal > 0
    ) {
      employee.total += patientTotal;
    }

    const invoiceItems = Array.isArray(patient.items)
      ? patient.items
      : Array.isArray(patient.invoiceItems)
        ? patient.invoiceItems
        : [];
    const lines = invoiceItems.length > 0 ? invoiceItems : [null];

    for (const item of lines) {
      const category = item
        ? getRevenueCategory(item.category) ?? getLegacyPatientCategory(patient)
        : getLegacyPatientCategory(patient);
      const quantityValue = Number(item?.quantity ?? patient.quantity);
      const quantity =
        Number.isFinite(quantityValue) && quantityValue > 0
          ? quantityValue
          : 1;
      const rawUnitPrice = Number(item?.unitPrice ?? patient.unitPrice);
      const explicitTotal = Number(item?.totalPrice);
      const fallbackTotal =
        invoiceItems.length === 1 || invoiceItems.length === 0
          ? Number(patient.totalPrice ?? patient.price)
          : 0;
      const total = refunded || pending
        ? 0
        : Number.isFinite(explicitTotal) && explicitTotal >= 0
          ? explicitTotal
          : Number.isFinite(rawUnitPrice) && rawUnitPrice >= 0
            ? Math.round(rawUnitPrice * quantity * 100) / 100
            : Number.isFinite(fallbackTotal)
              ? fallbackTotal
              : 0;
      const unitPrice =
        Number.isFinite(rawUnitPrice) && rawUnitPrice >= 0
          ? rawUnitPrice
          : total / quantity;
      const name =
        typeof item?.name === "string" && item.name.trim()
          ? item.name.trim()
          : patient.service;

      employee.categoryTotals[category] += total;
      employee.items.push({
        category,
        name,
        doctorName: item?.doctorName ?? patient.doctorName,
        quantity,
        unitPrice,
        total,
      });
    }
  }

  return Array.from(employees.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

function getPatientInvoiceItems(patient: Patient) {
  if (Array.isArray(patient.items)) return patient.items;
  if (Array.isArray(patient.invoiceItems)) return patient.invoiceItems;
  return [];
}

function patientRecordMatchesDoctor(patient: Patient, doctorName: string) {
  return (patient.doctorName ?? "")
    .split(/[،,]/)
    .some((name) => name.trim() === doctorName.trim());
}

function calculateDoctorPerformance(
  doctor: Doctor,
  patients: Patient[],
) {
  let consultations = 0;
  let additionalServices = 0;
  let revenue = 0;

  for (const patient of patients) {
    const items = getPatientInvoiceItems(patient);
    const recordMatchesDoctor = patientRecordMatchesDoctor(
      patient,
      doctor.name,
    );
    const matchingItems = items.filter(
      (item) => item.doctorName?.trim() === doctor.name.trim(),
    );
    if (!recordMatchesDoctor && matchingItems.length === 0) continue;

    const attributedItems =
      matchingItems.length > 0
        ? [
            ...matchingItems,
            ...(recordMatchesDoctor
              ? items.filter((item) => !item.doctorName?.trim())
              : []),
          ]
        : items;

    if (attributedItems.length === 0) {
      const category = getLegacyPatientCategory(patient);
      if (category === "consultation" || category === "emergency") {
        consultations += 1;
      } else {
        additionalServices += 1;
      }
      if (
        patient.status !== "refunded" &&
        patient.status !== "pending" &&
        patient.service !== "تم الاسترجاع"
      ) {
        const amount = Number(patient.totalPrice ?? patient.price);
        if (Number.isFinite(amount) && amount > 0) revenue += amount;
      }
      continue;
    }

    for (const item of attributedItems) {
      const category =
        getRevenueCategory(item.category) ?? getLegacyPatientCategory(patient);
      const quantityValue = Number(item.quantity);
      const quantity =
        Number.isFinite(quantityValue) && quantityValue > 0
          ? quantityValue
          : 1;
      if (category === "consultation" || category === "emergency") {
        consultations += quantity;
      } else {
        additionalServices += quantity;
      }

      if (
        patient.status === "refunded" ||
        patient.status === "pending" ||
        patient.service === "تم الاسترجاع"
      ) {
        continue;
      }
      const explicitTotal = Number(item.totalPrice);
      const unitPrice = Number(item.unitPrice);
      const itemRevenue =
        Number.isFinite(explicitTotal) && explicitTotal > 0
          ? explicitTotal
          : Number.isFinite(unitPrice) && unitPrice >= 0
            ? unitPrice * quantity
            : 0;
      revenue += itemRevenue;
    }
  }

  return { doctor, consultations, additionalServices, revenue };
}

export default function AdminDashboard() {
  const t = useTranslations();
  const { language } = useLanguage();
  const router = useRouter();
  const { isNavigating, navigate } = useSafeNavigation();
  const [role, setRole] = useState<string | null>(null);
  const [clinicId, setClinicId] = useState("");
  const [excelScopeKey, setExcelScopeKey] = useState("");
  const [profileError, setProfileError] = useState("");
  const [userName, setUserName] = useState("");
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [doctorsList, setDoctorsList] = useState<Doctor[]>([]);
  const [patientsList, setPatientsList] = useState<Patient[]>([]);

  // حالات إدخال المصروفات
  const [expenseType, setExpenseType] = useState("موظف");
  const [expenseName, setExpenseName] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseReason, setExpenseReason] = useState("");
  const [expensePaymentMethod, setExpensePaymentMethod] = useState("كاش");
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);

  // حالات فلترة التاريخ
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  useEffect(() => {
    let active = true;
    const refreshLocalData = () => {
      setPatientsList(readLocalRecords<Patient>("patients"));
      setExpenses(readLocalRecords<Expense>("expenses"));
      setDoctorsList(readLocalRecords<Doctor>("doctors"));
    };

    window.addEventListener("clinic-data-updated", refreshLocalData);
    getCurrentProfile()
      .then((profile) => {
        if (!active) return;
        if (!profile) {
          navigateTo("/login", () => router.replace("/login"));
          return;
        }
        const todayIso = getLocalDateString();
        setStartDate(todayIso);
        setEndDate(todayIso);
        cacheProfile(profile);
        setRole(profile.role);
        setClinicId(profile.clinicId);
        setExcelScopeKey(`${profile.clinicId}:${profile.id}`);
        setUserName(profile.fullName);
        refreshLocalData();
      })
      .catch((error: unknown) => {
        console.error("Unable to load the signed-in user.", error);
        if (active) setProfileError(t("common.authCheckFailed"));
      });

    return () => {
      active = false;
      window.removeEventListener("clinic-data-updated", refreshLocalData);
    };
  }, [router, t]);

  useEffect(() => {
    if (
      !excelScopeKey ||
      expenses.length === 0 ||
      !isPersistentExcelFileActive("expenses.xlsx", excelScopeKey)
    ) {
      return;
    }
    const exportableExpenses =
      role === "admin"
        ? expenses
        : expenses.filter((expense) => expense.addedBy === userName);
    if (exportableExpenses.length === 0) return;

    void updatePersistentExcelFile(
      exportableExpenses,
      "expenses.xlsx",
      excelScopeKey,
    ).catch((error: unknown) => {
      console.error("Unable to update the persistent expense workbook.", error);
    });
  }, [excelScopeKey, expenses, role, userName]);

  const resetExpenseForm = () => {
    setExpenseType("موظف");
    setExpenseName("");
    setExpenseAmount("");
    setExpenseReason("");
    setExpensePaymentMethod("كاش");
    setEditingExpenseId(null);
  };

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(expenseAmount);
    if (!expenseName.trim() || !expenseAmount.trim() || !Number.isFinite(amount)) {
      alert(t("admin.expenseRequired"));
      return;
    }

    let updatedExpenses: Expense[];
    if (editingExpenseId) {
      if (role !== "admin") return;
      updatedExpenses = expenses.map((expense) =>
        expense.id === editingExpenseId
          ? {
              ...expense,
              type: expenseType,
              name: expenseName.trim(),
              amount,
              reason: expenseReason,
              paymentMethod: expensePaymentMethod,
            }
          : expense,
      );
    } else {
      const now = new Date();
      const newExpense: Expense = {
        id: crypto.randomUUID(),
        type: expenseType,
        name: expenseName.trim(),
        amount,
        reason: expenseReason,
        date: getLocalDateString(now),
        time: now.toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        addedBy: userName,
        paymentMethod: expensePaymentMethod,
      };
      updatedExpenses = [newExpense, ...expenses];
    }

    setExpenses(updatedExpenses);
    saveLocalRecords("expenses", updatedExpenses);

    const wasEditing = Boolean(editingExpenseId);
    resetExpenseForm();
    alert(t(wasEditing ? "admin.expenseUpdated" : "admin.expenseSaved"));
  };

  const handleEditExpense = (expense: Expense) => {
    if (role !== "admin") return;
    setEditingExpenseId(expense.id);
    setExpenseType(expense.type);
    setExpenseName(expense.name);
    setExpenseAmount(String(expense.amount));
    setExpenseReason(expense.reason);
    setExpensePaymentMethod(expense.paymentMethod ?? "كاش");
  };

  const handleDeleteExpense = (expenseId: string) => {
    if (role !== "admin" || !confirm(t("admin.deleteExpenseConfirm"))) return;
    const updatedExpenses = expenses.filter(
      (expense) => expense.id !== expenseId,
    );
    setExpenses(updatedExpenses);
    saveLocalRecords("expenses", updatedExpenses);
    if (editingExpenseId === expenseId) resetExpenseForm();
  };

    
  // --- حسابات الإيرادات والمصروفات ---
  
  // فلترة المرضى حسب الفترة المحددة
      const filteredPatients = patientsList.filter((p) => {
    if (!startDate || !endDate) return false;
    // إذا كان التاريخ مخزناً بالصيغة القديمة (العربية)
    let pDate = p.date;
    if (pDate.includes("/")) {
        const parts = pDate.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString()).split("/");
        if (parts.length === 3) pDate = `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
    }
    return pDate >= startDate && pDate <= endDate;
  });

  const myPatientsForRevenue = role === "admin" 
    ? filteredPatients 
    : filteredPatients.filter((p) => p.addedBy === userName);
  const doctorPerformance = doctorsList
    .map((doctor) =>
      calculateDoctorPerformance(doctor, myPatientsForRevenue),
    )
    .filter(
      (performance) =>
        role === "admin" ||
        performance.consultations + performance.additionalServices > 0,
    );

  const categoryIds: RevenueCategory[] = [
    "consultation",
    "emergency",
    "lab",
    "radiology",
    "service",
    "supply",
  ];
  const categoryRevenue: Record<
    RevenueCategory,
    Map<string, { name: string; quantity: number; total: number }>
  > = {
    consultation: new Map(),
    emergency: new Map(),
    lab: new Map(),
    radiology: new Map(),
    service: new Map(),
    supply: new Map(),
  };
  const categoryTotals: Record<RevenueCategory, number> = {
    consultation: 0,
    emergency: 0,
    lab: 0,
    radiology: 0,
    service: 0,
    supply: 0,
  };
  const addRevenueBreakdown = (
    category: RevenueCategory,
    name: string,
    quantity: number,
    total: number,
  ) => {
    const existing = categoryRevenue[category].get(name);
    if (existing) {
      existing.quantity += quantity;
      existing.total += total;
    } else {
      categoryRevenue[category].set(name, { name, quantity, total });
    }
    categoryTotals[category] += total;
  };

  myPatientsForRevenue.forEach((patient) => {
    const patientTotal = Number(patient.price);
    if (
      patient.service === "تم الاسترجاع" ||
      patient.status === "refunded" ||
      !Number.isFinite(patientTotal) ||
      patientTotal <= 0
    ) {
      return;
    }

    const invoiceItems = Array.isArray(patient.items)
      ? patient.items
      : Array.isArray(patient.invoiceItems)
        ? patient.invoiceItems
        : [];
    if (invoiceItems.length > 0) {
      invoiceItems.forEach((item) => {
        const explicitCategory = getRevenueCategory(item.category);
        const category =
          item.masterId === "ultrasound" &&
          (!explicitCategory || explicitCategory === "service")
            ? "radiology"
            : explicitCategory ?? getLegacyPatientCategory(patient);
        const quantityValue = Number(item.quantity);
        const quantity =
          Number.isFinite(quantityValue) && quantityValue > 0
            ? quantityValue
            : 1;
        const unitPrice = Number(item.unitPrice);
        const explicitTotal = Number(item.totalPrice);
        const total =
          Number.isFinite(explicitTotal) && explicitTotal > 0
            ? explicitTotal
            : Number.isFinite(unitPrice)
              ? unitPrice * quantity
              : 0;
        if (total <= 0) return;

        const itemName =
          typeof item.name === "string" && item.name.trim()
            ? item.name.trim()
            : patient.service;
        const name =
          item.doctorName && !itemName.includes(item.doctorName)
            ? `${itemName} - ${item.doctorName}`
            : itemName;
        addRevenueBreakdown(category, name, quantity, total);
      });
      return;
    }

    const quantityValue = Number(patient.quantity);
    const quantity =
      Number.isFinite(quantityValue) && quantityValue > 0
        ? quantityValue
        : 1;
    const unitPrice = Number(patient.unitPrice);
    const explicitTotal = Number(patient.totalPrice);
    const total =
      Number.isFinite(explicitTotal) && explicitTotal > 0
        ? explicitTotal
        : Number.isFinite(unitPrice) && unitPrice > 0
          ? unitPrice * quantity
          : patientTotal;
    const name = patient.doctorName || patient.service;
    if (name && total > 0) {
      addRevenueBreakdown(
        getLegacyPatientCategory(patient),
        name,
        quantity,
        total,
      );
    }
  });

  const revenueCategoryLabels: Record<RevenueCategory, string> = {
    consultation: t("dashboard.categoryConsultations"),
    emergency: t("dashboard.categoryEmergency"),
    lab: t("dashboard.lab"),
    radiology: t("dashboard.radiology"),
    service: t("dashboard.categoryServices"),
    supply: t("dashboard.categorySupplies"),
  };
  const employeeBreakdowns = buildEmployeeBreakdowns(
    myPatientsForRevenue,
    t("dashboard.unknown"),
  );
  
  // إيرادات الموظف الحالي
  const myRevenue = filteredPatients
    .filter((p) => p.addedBy === userName)
    .reduce((sum, p) => sum + Number(p.price), 0);

  // إجمالي إيرادات المركز (للمدير)
  const totalRevenue = filteredPatients.reduce((sum, p) => sum + Number(p.price), 0);

  // فلترة المصروفات حسب الفترة المحددة
    const filteredExpenses = expenses.filter((e) => {
    if (!startDate || !endDate) return false;
    let eDate = e.date;
    if (eDate.includes("/")) {
        const parts = eDate.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString()).split("/");
        if (parts.length === 3) eDate = `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
    }
    return eDate >= startDate && eDate <= endDate;
  });

  // مصروفات الموظف الحالي
  const myExpenses = filteredExpenses
    .filter((e) => e.addedBy === userName)
    .reduce((sum, e) => sum + e.amount, 0);

  // إجمالي مصروفات المركز (للمدير)
  const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);

  // تحديد الأرقام بناءً على الصلاحية
  const displayRevenue = role === "admin" ? totalRevenue : myRevenue;
  const displayExpenses = role === "admin" ? totalExpenses : myExpenses;
  const displayNetProfit = displayRevenue - displayExpenses;

  const visibleExpenses = role === "admin"
    ? filteredExpenses
    : filteredExpenses.filter((e) => e.addedBy === userName);
  const exportableExpenses =
    role === "admin"
      ? expenses
      : expenses.filter((expense) => expense.addedBy === userName);
  const displayExpenseType = (type: string) => {
    if (language === "ar") return type;
    const labels: Record<string, string> = {
      موظف: t("admin.employee"),
      دكتور: t("admin.doctor"),
      مستلزمات: t("admin.clinicSupplies"),
      نثريات: t("admin.miscellaneous"),
    };
    return labels[type] ?? type;
  };
  if (!role) {
    if (!profileError) return null;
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

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-900 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        
        {/* الشريط العلوي */}
        <div className="flex justify-between items-center bg-white dark:bg-gray-800 p-4 rounded-xl shadow-sm">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white">
            {role === "admin" ? t("admin.title") : t("admin.expenseEntry")}
          </h1>
          <button
            type="button"
            disabled={isNavigating}
            onClick={() => navigate("/")}
            aria-label={t("admin.backHome")}
            className="min-h-10 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 transition-transform hover:bg-blue-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-900/60"
          >
            {t("admin.backHome")}
          </button>
        </div>

        {clinicId && excelScopeKey && (
          <PersistentExcelControls
            data={exportableExpenses}
            fileName="expenses.xlsx"
            scopeKey={excelScopeKey}
          />
        )}

        {/* فلتر البحث بالتاريخ */}
        <div className="bg-white dark:bg-gray-800 p-4 rounded-xl shadow-sm flex flex-wrap gap-4 items-center print:hidden">
          <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{t("admin.fromDate")}</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="border p-2 rounded-lg dark:bg-gray-700 dark:text-white dark:border-gray-600" />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{t("admin.toDate")}</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="border p-2 rounded-lg dark:bg-gray-700 dark:text-white dark:border-gray-600" />
          </div>
        </div>

        <section className="rounded-xl bg-white p-6 shadow-md dark:bg-gray-800">
          <h2 className="mb-4 text-xl font-bold text-blue-600 dark:text-blue-400">
            {t("admin.doctorPerformance")}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-start">
              <thead>
                <tr className="bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-white">
                  <th className="p-3">{t("admin.doctorName")}</th>
                  <th className="p-3">{t("admin.consultationsCount")}</th>
                  <th className="p-3">{t("admin.additionalServicesCount")}</th>
                  <th className="p-3">{t("admin.doctorRevenue")}</th>
                  <th className="p-3">{t("doctors.actionsColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {doctorPerformance.map((performance) => (
                  <tr
                    key={performance.doctor.id}
                    className="border-t border-gray-200 dark:border-gray-700"
                  >
                    <td className="p-3 font-semibold text-gray-900 dark:text-gray-100">
                      {performance.doctor.name}
                    </td>
                    <td className="p-3">{performance.consultations}</td>
                    <td className="p-3">{performance.additionalServices}</td>
                    <td className="p-3 font-bold text-green-700 dark:text-green-400">
                      {performance.revenue} {t("common.currency")}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        disabled={isNavigating}
                        onClick={() =>
                          navigate(
                            `/doctors/${encodeURIComponent(performance.doctor.id)}`,
                          )
                        }
                        className="rounded-lg bg-blue-100 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-200 disabled:opacity-50 dark:bg-blue-950/40 dark:text-blue-200"
                      >
                        {t("doctors.viewProfile")}
                      </button>
                    </td>
                  </tr>
                ))}
                {doctorPerformance.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-gray-500">
                      {t("admin.noDoctorProfiles")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl bg-white p-6 shadow-md dark:bg-gray-800">
          <h2 className="mb-4 text-xl font-bold text-blue-600 dark:text-blue-400">
            {t("admin.employeeBreakdown")}
          </h2>
          <div className="space-y-3">
            {employeeBreakdowns.map((employee) => (
              <details
                key={employee.name}
                className="group rounded-xl border border-gray-200 dark:border-gray-700"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-4 hover:bg-gray-50 dark:hover:bg-gray-700">
                  <span className="font-bold text-gray-900 dark:text-gray-100">
                    {employee.name}
                  </span>
                  <span className="font-bold text-green-700 dark:text-green-400">
                    {t("admin.totalRevenue")}: {employee.total}{" "}
                    {t("common.currency")}
                  </span>
                </summary>
                <div className="space-y-4 border-t border-gray-200 p-4 dark:border-gray-700">
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {categoryIds.map((category) => (
                      <div
                        key={category}
                        className="flex items-center justify-between rounded-lg bg-gray-50 p-3 dark:bg-gray-900"
                      >
                        <span className="text-sm text-gray-700 dark:text-gray-300">
                          {revenueCategoryLabels[category]}
                        </span>
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                          {employee.categoryTotals[category]}{" "}
                          {t("common.currency")}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-start">
                      <thead>
                        <tr className="bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-white">
                          <th className="p-3">{t("admin.category")}</th>
                          <th className="p-3">{t("admin.doctorService")}</th>
                          <th className="p-3">{t("dashboard.quantity")}</th>
                          <th className="p-3">{t("dashboard.unitPrice")}</th>
                          <th className="p-3">{t("dashboard.totalPrice")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {employee.items.map((item, index) => (
                          <tr
                            key={`${employee.name}-${item.category}-${item.name}-${index}`}
                            className="border-t border-gray-200 dark:border-gray-700"
                          >
                            <td className="p-3 text-sm">
                              {revenueCategoryLabels[item.category]}
                            </td>
                            <td className="p-3">
                              <div>{item.name}</div>
                              {item.doctorName && (
                                <div className="text-xs text-gray-500 dark:text-gray-400">
                                  {item.doctorName}
                                </div>
                              )}
                            </td>
                            <td className="p-3">{item.quantity}</td>
                            <td className="p-3">
                              {item.unitPrice} {t("common.currency")}
                            </td>
                            <td className="p-3 font-semibold">
                              {item.total} {t("common.currency")}
                            </td>
                          </tr>
                        ))}
                        {employee.items.length === 0 && (
                          <tr>
                            <td
                              colSpan={5}
                              className="p-4 text-center text-gray-500"
                            >
                              {t("admin.noRevenue")}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>
            ))}
            {employeeBreakdowns.length === 0 && (
              <p className="p-4 text-center text-gray-500">
                {t("admin.noEmployeeBreakdown")}
              </p>
            )}
          </div>
        </section>

        {/* إيرادات المركز حسب الفئة */}
        <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-md mb-6">
          <h2 className="text-xl font-bold mb-4 text-blue-600 dark:text-blue-400">
            {role === "admin" ? t("admin.centerRevenue") : t("admin.myRevenueDetails")}
          </h2>
          <div className="space-y-3">
            {categoryIds.map((category) => {
              const rows = Array.from(categoryRevenue[category].values()).sort(
                (a, b) => a.name.localeCompare(b.name, language),
              );

              return (
                <details
                  key={category}
                  className="group rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-4 hover:bg-gray-50 dark:hover:bg-gray-700">
                    <span className="flex items-center gap-3 font-bold text-gray-800 dark:text-gray-100">
                      <span
                        aria-hidden="true"
                        className="transition-transform group-open:rotate-180"
                      >
                        ⌄
                      </span>
                      {revenueCategoryLabels[category]}
                    </span>
                    <span className="text-sm font-bold text-green-700 dark:text-green-400">
                      {t("admin.totalCollected")}: {categoryTotals[category]}{" "}
                      {t("common.currency")}
                    </span>
                  </summary>
                  <div className="overflow-x-auto border-t border-gray-200 dark:border-gray-700">
                    <table className="w-full text-start">
                      <thead>
                        <tr className="bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-white">
                          <th className="p-3">
                            {t("admin.doctorService")}
                          </th>
                          <th className="p-3">{t("dashboard.quantity")}</th>
                          <th className="p-3">{t("dashboard.totalPrice")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr
                            key={row.name}
                            className="border-t border-gray-200 dark:border-gray-700"
                          >
                            <td className="p-3 font-medium text-gray-800 dark:text-gray-200">
                              {row.name}
                            </td>
                            <td className="p-3 text-gray-700 dark:text-gray-300">
                              {row.quantity}
                            </td>
                            <td className="p-3 font-bold text-green-700 dark:text-green-400">
                              {row.total} {t("common.currency")}
                            </td>
                          </tr>
                        ))}
                        {rows.length === 0 && (
                          <tr>
                            <td
                              colSpan={3}
                              className="p-4 text-center text-gray-500"
                            >
                              {t("admin.noRevenue")}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })}
          </div>
        </div>


                {/* جدول إيرادات المركز حسب وسيلة الدفع */}
        <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-md mb-6">
          <h2 className="text-xl font-bold mb-4 text-orange-600 dark:text-orange-400">
            {role === "admin" ? t("admin.centerCollections") : t("admin.myCollections")}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-start">
              <thead>
                <tr className="bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-white">
                  <th className="p-3 border-b dark:border-gray-600">{t("admin.paymentMethod")}</th>
                  <th className="p-3 border-b dark:border-gray-600">{t("admin.totalAmount")}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(
                  myPatientsForRevenue.reduce((acc, p) => {
          const method = p.paymentMethod || "كاش"; // افتراضي كاش للبيانات القديمة
                    acc[method] = (acc[method] || 0) + Number(p.price);
                    return acc;
                  }, {} as { [key: string]: number })
                ).map(([method, amount], idx) => (
                  <tr key={idx} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                    <td className="p-3 border-b dark:border-gray-600 font-bold dark:text-gray-200">{method === "كاش" ? t("admin.paymentCash") : method === "فيزا" ? t("admin.paymentCard") : method === "انستاباي" ? t("admin.paymentInstapay") : method === "محفظة إلكترونية" ? t("admin.paymentWallet") : method}</td>
                    <td className="p-3 border-b dark:border-gray-600 text-blue-600 dark:text-blue-400 font-bold">{amount} {t("common.currency")}</td>
                  </tr>
                ))}
                {myPatientsForRevenue.length === 0 && (
                  <tr>
                    <td colSpan={2} className="text-center p-4 text-gray-500">{t("admin.noCollections")}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* كروت الإحصائيات */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-green-100 dark:bg-green-900/30 p-6 rounded-xl shadow-sm text-center">
            <p className="text-green-800 dark:text-green-400 font-semibold mb-1">
              {role === "admin" ? t("admin.totalRevenue") : t("admin.myRevenue")}
            </p>
            <p className="text-3xl font-bold text-green-900 dark:text-green-300">
              {displayRevenue} {t("common.currency")}
            </p>
          </div>
          <div className="bg-red-100 dark:bg-red-900/30 p-6 rounded-xl shadow-sm text-center">
            <p className="text-red-800 dark:text-red-400 font-semibold mb-1">
              {role === "admin" ? t("admin.totalExpenses") : t("admin.myExpenses")}
            </p>
            <p className="text-3xl font-bold text-red-900 dark:text-red-300">
              {displayExpenses} {t("common.currency")}
            </p>
          </div>
          <div className="bg-blue-100 dark:bg-blue-900/30 p-6 rounded-xl shadow-sm text-center">
            <p className="text-blue-800 dark:text-blue-400 font-semibold mb-1">
              {role === "admin" ? t("admin.netProfit") : t("admin.myNetProfit")}
            </p>
            <p className={`text-3xl font-bold ${displayNetProfit >= 0 ? "text-blue-900 dark:text-blue-300" : "text-red-600"}`}>
              {displayNetProfit} {t("common.currency")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* نموذج إضافة مصروف */}
          <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-md">
            <h2 className="text-xl font-bold mb-4 text-red-600 dark:text-red-400">
              {t(editingExpenseId ? "admin.editExpense" : "admin.newExpense")}
            </h2>
            <form onSubmit={handleSaveExpense} className="space-y-4">
              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">{t("admin.type")}</label>
                <select value={expenseType} onChange={(e) => setExpenseType(e.target.value)} className="w-full border dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg p-2">
                  <option value="موظف">{t("admin.employee")}</option>
                  <option value="دكتور">{t("admin.doctor")}</option>
                  <option value="مستلزمات">{t("admin.clinicSupplies")}</option>
                  <option value="نثريات">{t("admin.miscellaneous")}</option>
                </select>
              </div>
              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">{t("admin.personOrDescription")}</label>
                <input type="text" value={expenseName} onChange={(e) => setExpenseName(e.target.value)} className="w-full border dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg p-2" placeholder={t("admin.expenseNamePlaceholder")} />
              </div>
              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">{t("admin.amount")}</label>
                <input type="number" value={expenseAmount} onChange={(e) => setExpenseAmount(e.target.value)} className="w-full border dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg p-2" placeholder={t("admin.enterAmount")} />
              </div>

                        <div>
            <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">{t("admin.paymentMethod")}</label>
              <select value={expensePaymentMethod} onChange={(e) => setExpensePaymentMethod(e.target.value)} className="w-full border dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg p-2">
              <option value="كاش">{t("admin.paymentCash")}</option>
              <option value="فيزا">{t("admin.paymentCard")}</option>
              <option value="انستاباي">{t("admin.paymentInstapay")}</option>
              <option value="محفظة إلكترونية">{t("admin.paymentWallet")}</option>
            </select>
          </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">{t("admin.reason")}</label>
                <input type="text" value={expenseReason} onChange={(e) => setExpenseReason(e.target.value)} className="w-full border dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg p-2" placeholder={t("admin.optional")} />
              </div>
              <button type="submit" className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2 rounded-lg">
                {t(editingExpenseId ? "admin.updateExpense" : "admin.addExpense")}
              </button>
              {editingExpenseId && (
                <button
                  type="button"
                  onClick={resetExpenseForm}
                  className="w-full rounded-lg border px-3 py-2 font-semibold dark:border-gray-600 dark:text-gray-200"
                >
                  {t("common.cancel")}
                </button>
              )}
            </form>
          </div>

          {/* سجل المصروفات */}
          <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-md">
            <h2 className="text-xl font-bold mb-4 text-gray-800 dark:text-white">
              {role === "admin" ? t("admin.expenseLog") : t("admin.myExpenseLog")}
            </h2>
            <div className="overflow-y-auto max-h-[400px]">
              <table className="w-full text-start">
                <thead>
                  <tr className="bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-white">
                    <th className="p-2 border-b dark:border-gray-600">{t("admin.type")}</th>
                    <th className="p-2 border-b dark:border-gray-600">{t("admin.personOrDescription")}</th>
                    <th className="p-2 border-b dark:border-gray-600">{t("admin.amount")}</th>
                    {role === "admin" && <th className="p-2 border-b dark:border-gray-600">{t("admin.addedBy")}</th>}
                    {role === "admin" && <th className="p-2 border-b dark:border-gray-600">{t("dashboard.actions")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {visibleExpenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                      <td className="p-2 border-b dark:border-gray-600 text-sm dark:text-gray-300">{displayExpenseType(exp.type)}</td>
                      <td className="p-2 border-b dark:border-gray-600 dark:text-white">{exp.name}</td>
                      <td className="p-2 border-b dark:border-gray-600 text-red-600 dark:text-red-400 font-bold">{exp.amount} {t("common.currency")}</td>
                      {role === "admin" && (
                        <td className="p-2 border-b dark:border-gray-600 text-xs text-gray-500 dark:text-gray-400">{exp.addedBy}</td>
                      )}
                      {role === "admin" && (
                        <td className="p-2 border-b dark:border-gray-600 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleEditExpense(exp)}
                            className="me-2 text-blue-700 hover:underline dark:text-blue-300"
                          >
                            {t("admin.editExpenseAction")}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(exp.id)}
                            className="text-red-700 hover:underline dark:text-red-300"
                          >
                            {t("admin.deleteExpenseAction")}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {visibleExpenses.length === 0 && (
                    <tr>
                      <td colSpan={role === "admin" ? 5 : 3} className="text-center p-4 text-gray-500 dark:text-gray-400">{t("admin.noExpenses")}</td>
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