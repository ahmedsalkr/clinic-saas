"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCurrentProfile,
} from "@/lib/auth";
import { readLocalRecords, saveLocalRecords } from "@/lib/clinic-sync";
import {
  formatDoctorWorkingDays,
  normalizeDoctorWorkingHours,
  type DoctorWorkingDay,
  type DoctorWorkingHours,
} from "@/lib/doctor-schedule";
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
  commissionPercentage?: number;
  minDailyGuarantee?: number;
  workingDays?: DoctorWorkingDay[];
  workingHours?: DoctorWorkingHours;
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

interface RevenuePaymentBreakdown {
  cash: number;
  electronic: number;
  method: string;
}

interface RevenuePaymentTransaction {
  type: "payment" | "refund";
  amount: number;
  cash?: number;
  electronic?: number;
  method?: string;
  date: string;
  time?: string;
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
  paymentBreakdown?: RevenuePaymentBreakdown;
  paymentTransactions?: RevenuePaymentTransaction[];
  paidAmount?: number;
  discountAmount?: number;
  remainingBalance?: number;
  status?: "paid" | "refunded" | "swapped" | "pending";
}

type PaymentMethodKey =
  | "cash"
  | "visa"
  | "wallet"
  | "instapay"
  | "bankTransfer";

type PaymentMethodTotals = Record<PaymentMethodKey, number>;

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
  paymentTotals: PaymentMethodTotals;
  expenses: number;
  discounts: number;
  debts: number;
  credits: number;
  patients: Patient[];
  expenseItems: Expense[];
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

function emptyPaymentMethodTotals(): PaymentMethodTotals {
  return {
    cash: 0,
    visa: 0,
    wallet: 0,
    instapay: 0,
    bankTransfer: 0,
  };
}

function normalizeDate(value: string) {
  const normalizedDigits = value.replace(/[٠-٩]/g, (digit) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)),
  );
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedDigits)) {
    return normalizedDigits;
  }

  const parts = normalizedDigits.split(/[/-]/);
  if (parts.length !== 3) return normalizedDigits;
  const [first, second, third] = parts;
  if (!first || !second || !third) return normalizedDigits;
  return first.length === 4
    ? `${first}-${second.padStart(2, "0")}-${third.padStart(2, "0")}`
    : `${third}-${second.padStart(2, "0")}-${first.padStart(2, "0")}`;
}

function isDateWithinRange(value: string, startDate: string, endDate: string) {
  if (!startDate || !endDate || !value) return false;
  const date = normalizeDate(value);
  return date >= startDate && date <= endDate;
}

function getPaymentMethodKey(value: unknown): PaymentMethodKey | null {
  if (typeof value !== "string") return null;
  const method = value.trim().toLowerCase();
  if (
    method.includes("cash") ||
    method.includes("كاش") ||
    method.includes("نقد")
  ) {
    return "cash";
  }
  if (method.includes("visa") || method.includes("فيزا") || method.includes("card")) {
    return "visa";
  }
  if (
    method.includes("wallet") ||
    method.includes("محفظة") ||
    method.includes("الكترونية")
  ) {
    return "wallet";
  }
  if (method.includes("instapay") || method.includes("انستاباي")) {
    return "instapay";
  }
  if (
    method.includes("bank") ||
    method.includes("transfer") ||
    method.includes("تحويل")
  ) {
    return "bankTransfer";
  }
  return null;
}

function getNonNegativeAmount(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.max(0, amount) : 0;
}

function getPatientFinancialSummary(patient: Patient) {
  const rawTotal = Number(patient.totalPrice ?? patient.price);
  const total = Number.isFinite(rawTotal) ? Math.max(0, rawTotal) : 0;
  const discount = getNonNegativeAmount(patient.discountAmount);
  const paid =
    typeof patient.paidAmount === "number" &&
    Number.isFinite(patient.paidAmount)
      ? Math.max(0, patient.paidAmount)
      : patient.status === "refunded"
        ? 0
        : Math.max(0, total - discount);
  const remaining =
    typeof patient.remainingBalance === "number" &&
    Number.isFinite(patient.remainingBalance)
      ? patient.remainingBalance
      : total - discount - paid;
  return { total, discount, paid, remaining };
}

function getPatientPaymentMethodTotals(
  patient: Patient,
  startDate: string,
  endDate: string,
): PaymentMethodTotals {
  const totals = emptyPaymentMethodTotals();

  if (Array.isArray(patient.paymentTransactions)) {
    for (const transaction of patient.paymentTransactions) {
      if (!isDateWithinRange(transaction.date, startDate, endDate)) continue;
      const amount = getNonNegativeAmount(transaction.amount);
      const fallbackMethod =
        patient.paymentBreakdown?.method ?? patient.paymentMethod ?? "كاش";
      const methodKey =
        getPaymentMethodKey(transaction.method) ??
        getPaymentMethodKey(fallbackMethod) ??
        "cash";
      const cash = Number.isFinite(transaction.cash)
        ? getNonNegativeAmount(transaction.cash)
        : methodKey === "cash"
          ? amount
          : 0;
      const electronic = Number.isFinite(transaction.electronic)
        ? getNonNegativeAmount(transaction.electronic)
        : methodKey === "cash"
          ? 0
          : amount;
      const direction = transaction.type === "refund" ? -1 : 1;
      totals.cash += direction * cash;

      if (electronic > 0) {
        const electronicMethod =
          methodKey === "cash"
            ? getPaymentMethodKey(fallbackMethod)
            : methodKey;
        totals[electronicMethod ?? "cash"] += direction * electronic;
      }
    }
  } else if (
    patient.status !== "refunded" &&
    patient.status !== "pending" &&
    patient.service !== "تم الاسترجاع" &&
    isDateWithinRange(patient.date, startDate, endDate)
  ) {
    const { paid } = getPatientFinancialSummary(patient);
    if (patient.paymentBreakdown) {
      totals.cash += getNonNegativeAmount(patient.paymentBreakdown.cash);
      const electronic = getNonNegativeAmount(
        patient.paymentBreakdown.electronic,
      );
      if (electronic > 0) {
        const method =
          getPaymentMethodKey(patient.paymentBreakdown.method) ??
          getPaymentMethodKey(patient.paymentMethod);
        totals[method && method !== "cash" ? method : "cash"] += electronic;
      }
    } else {
      const method = getPaymentMethodKey(patient.paymentMethod) ?? "cash";
      totals[method] += paid;
    }
  }

  for (const method of Object.keys(totals) as PaymentMethodKey[]) {
    totals[method] = Math.round(totals[method] * 100) / 100;
  }
  return totals;
}

function buildEmployeeBreakdowns(
  patients: Patient[],
  paymentPatients: Patient[],
  expenses: Expense[],
  unknownEmployeeLabel: string,
  startDate: string,
  endDate: string,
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
    paymentTotals: emptyPaymentMethodTotals(),
    expenses: 0,
    discounts: 0,
    debts: 0,
    credits: 0,
    patients: [],
    expenseItems: [],
  });
  const getEmployee = (name: string) => {
    const employee = employees.get(name) ?? createEmployee(name);
    employees.set(name, employee);
    return employee;
  };

  for (const patient of patients) {
    const employeeName = patient.addedBy?.trim() || unknownEmployeeLabel;
    const employee = getEmployee(employeeName);
    if (!employee.patients.some((item) => item.id === patient.id)) {
      employee.patients.push(patient);
    }

    const refunded =
      patient.status === "refunded" || patient.service === "تم الاسترجاع";
    const pending = patient.status === "pending";
    const financials = getPatientFinancialSummary(patient);
    const patientTotal = Number(patient.price);
    if (
      !refunded &&
      !pending &&
      Number.isFinite(patientTotal) &&
      patientTotal > 0
    ) {
      employee.total += patientTotal;
      employee.discounts += financials.discount;
      if (financials.remaining > 0) {
        employee.debts += financials.remaining;
      } else if (financials.remaining < 0) {
        employee.credits += Math.abs(financials.remaining);
      }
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

  for (const patient of paymentPatients) {
    const employeeName = patient.addedBy?.trim() || unknownEmployeeLabel;
    const employee = getEmployee(employeeName);
    if (!employee.patients.some((item) => item.id === patient.id)) {
      employee.patients.push(patient);
    }
    const patientTotals = getPatientPaymentMethodTotals(
      patient,
      startDate,
      endDate,
    );
    for (const method of Object.keys(patientTotals) as PaymentMethodKey[]) {
      employee.paymentTotals[method] += patientTotals[method];
    }
  }

  for (const expense of expenses) {
    const employeeName = expense.addedBy?.trim() || unknownEmployeeLabel;
    const employee = getEmployee(employeeName);
    employee.expenses += Number.isFinite(expense.amount) ? expense.amount : 0;
    employee.expenseItems.push(expense);
  }

  for (const employee of employees.values()) {
    employee.expenses = Math.round(employee.expenses * 100) / 100;
    employee.discounts = Math.round(employee.discounts * 100) / 100;
    employee.debts = Math.round(employee.debts * 100) / 100;
    employee.credits = Math.round(employee.credits * 100) / 100;
    for (const method of Object.keys(employee.paymentTotals) as PaymentMethodKey[]) {
      employee.paymentTotals[method] =
        Math.round(employee.paymentTotals[method] * 100) / 100;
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
  const revenueByDay = new Map<string, number>();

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
    const date = normalizeDate(patient.date);
    if (!revenueByDay.has(date)) revenueByDay.set(date, 0);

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
      if (category !== "supply") {
        if (category === "consultation" || category === "emergency") {
          consultations += 1;
        } else {
          additionalServices += 1;
        }
      }
      if (
        category !== "supply" &&
        patient.status !== "refunded" &&
        patient.status !== "pending" &&
        patient.service !== "تم الاسترجاع"
      ) {
        const amount = Number(patient.totalPrice ?? patient.price);
        if (Number.isFinite(amount) && amount > 0) {
          revenueByDay.set(date, (revenueByDay.get(date) ?? 0) + amount);
        }
      }
      continue;
    }

    for (const item of attributedItems) {
      const category =
        getRevenueCategory(item.category) ?? getLegacyPatientCategory(patient);
      if (category === "supply") continue;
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
      revenueByDay.set(date, (revenueByDay.get(date) ?? 0) + itemRevenue);
    }
  }

  const commissionPercentage =
    typeof doctor.commissionPercentage === "number" &&
    Number.isFinite(doctor.commissionPercentage)
      ? Math.min(100, Math.max(0, doctor.commissionPercentage))
      : 50;
  const minDailyGuarantee =
    typeof doctor.minDailyGuarantee === "number" &&
    Number.isFinite(doctor.minDailyGuarantee)
      ? Math.max(0, doctor.minDailyGuarantee)
      : 400;
  const dailyBreakdown = Array.from(revenueByDay.entries())
    .map(([date, revenue]) => {
      const roundedRevenue = Math.round(revenue * 100) / 100;
      const doctorShare =
        Math.round(roundedRevenue * commissionPercentage) / 100;
      const minimumDifference = Math.max(
        0,
        minDailyGuarantee - doctorShare,
      );
      return {
        date,
        revenue: roundedRevenue,
        doctorShare,
        minimumGuarantee: minDailyGuarantee,
        finalDue: Math.max(doctorShare, minDailyGuarantee),
        minimumDifference:
          Math.round(minimumDifference * 100) / 100,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const revenue = dailyBreakdown.reduce((sum, day) => sum + day.revenue, 0);
  const doctorShare = dailyBreakdown.reduce(
    (sum, day) => sum + day.doctorShare,
    0,
  );
  const minimumGuarantee = dailyBreakdown.reduce(
    (sum, day) => sum + day.minimumGuarantee,
    0,
  );
  const finalDue = dailyBreakdown.reduce((sum, day) => sum + day.finalDue, 0);
  const minimumDifference = dailyBreakdown.reduce(
    (sum, day) => sum + day.minimumDifference,
    0,
  );

  return {
    doctor,
    consultations,
    additionalServices,
    revenue: Math.round(revenue * 100) / 100,
    commissionPercentage,
    minDailyGuarantee,
    workDays: dailyBreakdown.length,
    doctorShare: Math.round(doctorShare * 100) / 100,
    minimumGuarantee: Math.round(minimumGuarantee * 100) / 100,
    finalDue: Math.round(finalDue * 100) / 100,
    minimumDifference: Math.round(minimumDifference * 100) / 100,
    dailyBreakdown,
  };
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
  const [selectedEmployeeName, setSelectedEmployeeName] = useState("");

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
  const filteredPatients = patientsList.filter((patient) =>
    isDateWithinRange(patient.date, startDate, endDate),
  );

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
        performance.workDays > 0,
    );
  const totalDoctorDue = doctorPerformance.reduce(
    (total, performance) => total + performance.finalDue,
    0,
  );
  const totalDoctorMinimumDifference = doctorPerformance.reduce(
    (total, performance) => total + performance.minimumDifference,
    0,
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
  
  // إيرادات الموظف الحالي
  const myRevenue = filteredPatients
    .filter((p) => p.addedBy === userName)
    .reduce((sum, p) => sum + Number(p.price), 0);

  // إجمالي إيرادات المركز (للمدير)
  const totalRevenue = filteredPatients.reduce((sum, p) => sum + Number(p.price), 0);

  // فلترة المصروفات حسب الفترة المحددة
  const filteredExpenses = expenses.filter((expense) =>
    isDateWithinRange(expense.date, startDate, endDate),
  );

  // مصروفات الموظف الحالي
  const myExpenses = filteredExpenses
    .filter((e) => e.addedBy === userName)
    .reduce((sum, e) => sum + e.amount, 0);

  // إجمالي مصروفات المركز (للمدير)
  const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);

  const patientsWithPaymentsInRange = patientsList.filter((patient) =>
    Array.isArray(patient.paymentTransactions)
      ? patient.paymentTransactions.some((transaction) =>
          isDateWithinRange(transaction.date, startDate, endDate),
        )
      : isDateWithinRange(patient.date, startDate, endDate),
  );
  const myPatientsWithPayments =
    role === "admin"
      ? patientsWithPaymentsInRange
      : patientsWithPaymentsInRange.filter(
          (patient) => patient.addedBy === userName,
        );
  const employeeExpenses =
    role === "admin"
      ? filteredExpenses
      : filteredExpenses.filter((expense) => expense.addedBy === userName);
  const employeeBreakdowns = buildEmployeeBreakdowns(
    myPatientsForRevenue,
    myPatientsWithPayments,
    employeeExpenses,
    t("dashboard.unknown"),
    startDate,
    endDate,
  );
  const visibleEmployeeBreakdowns = selectedEmployeeName
    ? employeeBreakdowns.filter(
        (employee) => employee.name === selectedEmployeeName,
      )
    : employeeBreakdowns;
  const clinicPaymentTotals = emptyPaymentMethodTotals();
  for (const patient of myPatientsWithPayments) {
    const patientTotals = getPatientPaymentMethodTotals(
      patient,
      startDate,
      endDate,
    );
    for (const method of Object.keys(patientTotals) as PaymentMethodKey[]) {
      clinicPaymentTotals[method] += patientTotals[method];
    }
  }
  for (const method of Object.keys(clinicPaymentTotals) as PaymentMethodKey[]) {
    clinicPaymentTotals[method] =
      Math.round(clinicPaymentTotals[method] * 100) / 100;
  }
  const totalCollected = Object.values(clinicPaymentTotals).reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const expensesForView = role === "admin" ? totalExpenses : myExpenses;
  const grandTotal = Math.round((totalCollected - expensesForView) * 100) / 100;

  // تحديد الأرقام بناءً على الصلاحية
  const displayRevenue = role === "admin" ? totalRevenue : myRevenue;
  const displayExpenses = role === "admin" ? totalExpenses : myExpenses;
  const displayNetProfit = displayRevenue - displayExpenses;

  const visibleExpenses =
    role === "admin"
      ? selectedEmployeeName
        ? filteredExpenses.filter(
            (expense) =>
              (expense.addedBy?.trim() || t("dashboard.unknown")) ===
              selectedEmployeeName,
          )
        : filteredExpenses
      : filteredExpenses.filter((expense) => expense.addedBy === userName);
  const exportableExpenses =
    role === "admin"
      ? expenses
      : expenses.filter((expense) => expense.addedBy === userName);
  const paymentMethodLabels: Record<PaymentMethodKey, string> = {
    cash: t("admin.paymentCash"),
    visa: t("admin.paymentCard"),
    wallet: t("admin.paymentWallet"),
    instapay: t("admin.paymentInstapay"),
    bankTransfer: t("dashboard.bankTransfer"),
  };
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
        <div className="bg-white dark:bg-gray-800 p-4 rounded-xl shadow-sm flex flex-wrap gap-4 items-end print:hidden">
          <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{t("admin.fromDate")}</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="border p-2 rounded-lg dark:bg-gray-700 dark:text-white dark:border-gray-600" />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{t("admin.toDate")}</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="border p-2 rounded-lg dark:bg-gray-700 dark:text-white dark:border-gray-600" />
          </div>
          {role === "admin" && (
            <div className="min-w-52">
              <label className="mb-1 block text-sm font-bold text-gray-700 dark:text-gray-300">
                {t("admin.employeeFilter")}
              </label>
              <select
                value={selectedEmployeeName}
                onChange={(event) => setSelectedEmployeeName(event.target.value)}
                className="w-full rounded-lg border p-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
              >
                <option value="">{t("admin.allEmployees")}</option>
                {employeeBreakdowns.map((employee) => (
                  <option key={employee.name} value={employee.name}>
                    {employee.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <section className="rounded-xl bg-white p-6 shadow-md dark:bg-gray-800">
          <h2 className="mb-4 text-xl font-bold text-blue-600 dark:text-blue-400">
            {t("admin.doctorPerformance")}
          </h2>
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-green-50 p-4 dark:bg-green-950/30">
              <p className="text-sm text-green-800 dark:text-green-200">
                {t("admin.doctorDueForPeriod")}
              </p>
              <p className="mt-1 text-xl font-bold text-green-950 dark:text-green-100">
                {totalDoctorDue} {t("common.currency")}
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 p-4 dark:bg-amber-950/30">
              <p className="text-sm text-amber-800 dark:text-amber-200">
                {t("admin.minimumGuaranteeDifferences")}
              </p>
              <p className="mt-1 text-xl font-bold text-amber-950 dark:text-amber-100">
                {totalDoctorMinimumDifference} {t("common.currency")}
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-start text-xs">
              <colgroup>
                <col style={{ width: "22%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "17%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "11%" }} />
              </colgroup>
              <thead>
                <tr className="bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-white">
                  <th className="break-words px-2 py-2">{t("admin.doctorName")}</th>
                  <th className="break-words px-1 py-2">{t("admin.consultationsShort")}</th>
                  <th className="break-words px-1 py-2">{t("admin.servicesShort")}</th>
                  <th className="break-words px-1 py-2">{t("admin.doctorRevenue")}</th>
                  <th className="break-words px-1 py-2">{t("admin.doctorRateMinimum")}</th>
                  <th className="break-words px-1 py-2">{t("doctors.finalDue")}</th>
                  <th
                    className="px-1 py-2 text-center"
                    aria-label={t("doctors.guaranteeWarning")}
                    title={t("doctors.guaranteeWarning")}
                  >
                    ⚠️
                  </th>
                  <th className="break-words px-1 py-2">{t("doctors.actionsColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {doctorPerformance.map((performance) => {
                  const workingDays = formatDoctorWorkingDays(
                    performance.doctor.workingDays,
                    t,
                    language === "ar" ? "، " : ", ",
                  );
                  const workingHours = normalizeDoctorWorkingHours(
                    performance.doctor.workingHours,
                  );
                  const minimumGuaranteeWarning = t(
                    "doctors.minimumGuaranteeWarning",
                  )
                    .replace("{name}", performance.doctor.name)
                    .replace(
                      "{minimum}",
                      String(performance.minDailyGuarantee),
                    )
                    .replace(
                      "{difference}",
                      String(performance.minimumDifference),
                    );

                  return (
                    <tr
                      key={performance.doctor.id}
                      className="border-t border-gray-200 dark:border-gray-700"
                    >
                      <td className="break-words px-2 py-2 font-semibold text-gray-900 dark:text-gray-100">
                        <div>{performance.doctor.name}</div>
                        <p className="mt-1 text-[10px] font-normal leading-tight text-gray-600 dark:text-gray-300">
                          {t("doctors.workingDays")}:{" "}
                          {workingDays || t("doctors.scheduleNotSet")}
                        </p>
                        <p className="text-[10px] font-normal leading-tight text-gray-600 dark:text-gray-300">
                          {t("doctors.workingHours")}:{" "}
                          {workingHours.start && workingHours.end
                            ? `${workingHours.start} - ${workingHours.end}`
                            : t("doctors.scheduleNotSet")}
                        </p>
                        {performance.workDays > 1 && (
                          <details className="mt-1 font-normal">
                            <summary className="cursor-pointer text-blue-700 dark:text-blue-300">
                              {t("doctors.dailyGuaranteeBreakdown")}
                            </summary>
                            <div className="mt-2 space-y-2">
                              {performance.dailyBreakdown.map((day) => (
                                <div
                                  key={day.date}
                                  className="rounded bg-gray-50 p-2 text-gray-700 dark:bg-gray-900 dark:text-gray-300"
                                >
                                  <p className="font-semibold">{day.date}</p>
                                  <p>
                                    {t("admin.doctorRevenue")}: {day.revenue}{" "}
                                    {t("common.currency")}
                                  </p>
                                  <p>
                                    {t("doctors.doctorShare")}: {day.doctorShare}{" "}
                                    {t("common.currency")}
                                  </p>
                                  <p>
                                    {t("doctors.finalDue")}: {day.finalDue}{" "}
                                    {t("common.currency")}
                                  </p>
                                  {day.minimumDifference > 0 && (
                                    <p className="font-semibold text-amber-800 dark:text-amber-300">
                                      {t("doctors.guaranteeDifference")}:{" "}
                                      {day.minimumDifference}{" "}
                                      {t("common.currency")}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </td>
                      <td className="px-1 py-2 text-center">
                        {performance.consultations}
                      </td>
                      <td className="px-1 py-2 text-center">
                        {performance.additionalServices}
                      </td>
                      <td className="whitespace-nowrap px-1 py-2 font-bold text-green-700 dark:text-green-400">
                        {performance.revenue} {t("common.currency")}
                      </td>
                      <td className="break-words px-1 py-2">
                        <span className="font-semibold">
                          {performance.commissionPercentage}% /{" "}
                          {performance.minDailyGuarantee}{" "}
                          {t("common.currency")}
                        </span>
                        <span className="block text-[10px] leading-tight text-gray-500 dark:text-gray-400">
                          {performance.workDays > 0
                            ? `${performance.minDailyGuarantee} × ${performance.workDays} ${t("doctors.activeDays")} = ${performance.minimumGuarantee} ${t("common.currency")}`
                            : t("doctors.activeDays") + ": 0"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-1 py-2 font-bold text-green-700 dark:text-green-400">
                        {performance.finalDue} {t("common.currency")}
                      </td>
                      <td className="px-1 py-2 text-center">
                        {performance.minimumDifference > 0 ? (
                          <span
                            role="img"
                            aria-label={minimumGuaranteeWarning}
                            title={minimumGuaranteeWarning}
                            className="whitespace-nowrap font-semibold text-amber-700 dark:text-amber-300"
                          >
                            ⚠️ {performance.minimumDifference}{" "}
                            {t("common.currency")}
                          </span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-1 py-2">
                        <button
                          type="button"
                          disabled={isNavigating}
                          onClick={() =>
                            navigate(
                              `/doctors/${encodeURIComponent(performance.doctor.id)}`,
                            )
                          }
                          className="w-full break-words rounded-lg bg-blue-100 px-1 py-1.5 text-[11px] font-semibold leading-tight text-blue-800 hover:bg-blue-200 disabled:opacity-50 dark:bg-blue-950/40 dark:text-blue-200"
                        >
                          {t("doctors.viewProfile")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {doctorPerformance.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-4 text-center text-gray-500">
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
            {visibleEmployeeBreakdowns.map((employee) => {
              const metrics = [
                {
                  label: paymentMethodLabels.cash,
                  value: employee.paymentTotals.cash,
                },
                {
                  label: paymentMethodLabels.visa,
                  value: employee.paymentTotals.visa,
                },
                {
                  label: paymentMethodLabels.wallet,
                  value: employee.paymentTotals.wallet,
                },
                {
                  label: paymentMethodLabels.instapay,
                  value: employee.paymentTotals.instapay,
                },
                {
                  label: paymentMethodLabels.bankTransfer,
                  value: employee.paymentTotals.bankTransfer,
                },
                {
                  label: t("dashboard.categoryServices"),
                  value: employee.categoryTotals.service,
                },
                {
                  label: t("dashboard.categoryConsultations"),
                  value: employee.categoryTotals.consultation,
                },
                {
                  label: t("admin.totalExpenses"),
                  value: employee.expenses,
                },
                {
                  label: t("dashboard.discount"),
                  value: employee.discounts,
                },
                {
                  label: t("dashboard.debtStatus"),
                  value: employee.debts,
                },
                {
                  label: t("dashboard.creditStatus"),
                  value: employee.credits,
                },
              ];
              const patientRecords = [...employee.patients].sort((a, b) =>
                normalizeDate(b.date).localeCompare(normalizeDate(a.date)),
              );

              return (
                <details
                  key={employee.name}
                  className="group rounded-xl border border-gray-200 dark:border-gray-700"
                >
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded-xl p-4 hover:bg-gray-50 dark:hover:bg-gray-700">
                    <span className="font-bold text-gray-900 dark:text-gray-100">
                      {employee.name}
                    </span>
                    <span className="font-bold text-green-700 dark:text-green-400">
                      {t("admin.totalRevenue")}: {employee.total}{" "}
                      {t("common.currency")}
                    </span>
                  </summary>
                  <div className="space-y-5 border-t border-gray-200 p-4 dark:border-gray-700">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      {metrics.map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-lg bg-gray-50 p-3 dark:bg-gray-900"
                        >
                          <p className="text-xs text-gray-600 dark:text-gray-400">
                            {metric.label}
                          </p>
                          <p className="mt-1 font-bold text-gray-900 dark:text-gray-100">
                            {metric.value} {t("common.currency")}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {categoryIds
                        .filter(
                          (category) =>
                            category !== "service" &&
                            category !== "consultation",
                        )
                        .map((category) => (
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

                    <section>
                      <h3 className="mb-3 font-bold text-gray-900 dark:text-gray-100">
                        {t("admin.employeeDailyDetails")}
                      </h3>
                      <div className="grid gap-3 md:grid-cols-2">
                        {patientRecords.map((patient) => {
                          const financials =
                            getPatientFinancialSummary(patient);
                          const paymentTotals =
                            getPatientPaymentMethodTotals(
                              patient,
                              startDate,
                              endDate,
                            );
                          const paymentMethods = (
                            Object.keys(paymentTotals) as PaymentMethodKey[]
                          )
                            .filter(
                              (method) =>
                                Math.abs(paymentTotals[method]) > 0,
                            )
                            .map(
                              (method) =>
                                `${paymentMethodLabels[method]}: ${paymentTotals[method]} ${t("common.currency")}`,
                            )
                            .join(language === "ar" ? "، " : ", ");
                          const invoiceItems = Array.isArray(patient.items)
                            ? patient.items
                            : Array.isArray(patient.invoiceItems)
                              ? patient.invoiceItems
                              : [];
                          const itemNames = invoiceItems
                            .map((item) => item.name?.trim())
                            .filter((name): name is string => Boolean(name));
                          const balanceLabel =
                            financials.remaining > 0
                              ? t("dashboard.debtStatus")
                              : financials.remaining < 0
                                ? t("dashboard.creditStatus")
                                : t("dashboard.paidStatus");

                          return (
                            <article
                              key={patient.id}
                              className="space-y-3 rounded-lg border border-gray-200 p-4 dark:border-gray-700"
                            >
                              <div className="flex flex-wrap justify-between gap-2">
                                <h4 className="font-bold text-gray-900 dark:text-gray-100">
                                  {patient.name}
                                </h4>
                                <span className="text-sm text-gray-600 dark:text-gray-400">
                                  {patient.date} {patient.time}
                                </span>
                              </div>
                              <p className="text-sm text-gray-700 dark:text-gray-300">
                                {itemNames.length > 0
                                  ? itemNames.join("، ")
                                  : patient.service}
                              </p>
                              {patient.doctorName && (
                                <p className="text-sm text-gray-600 dark:text-gray-400">
                                  {t("admin.doctorName")}: {patient.doctorName}
                                </p>
                              )}
                              <p className="text-sm text-gray-700 dark:text-gray-300">
                                {t("admin.paymentMethod")}:{" "}
                                {paymentMethods || t("admin.noCollections")}
                              </p>
                              <div className="grid grid-cols-2 gap-2 text-sm">
                                <p>
                                  {t("admin.caseTotal")}:{" "}
                                  {financials.total} {t("common.currency")}
                                </p>
                                <p>
                                  {t("dashboard.paidAmount")}:{" "}
                                  {financials.paid} {t("common.currency")}
                                </p>
                                <p>
                                  {t("dashboard.discount")}:{" "}
                                  {financials.discount} {t("common.currency")}
                                </p>
                                <p>
                                  {balanceLabel}:{" "}
                                  {Math.abs(financials.remaining)}{" "}
                                  {t("common.currency")}
                                </p>
                              </div>
                            </article>
                          );
                        })}
                        {patientRecords.length === 0 && (
                          <p className="text-sm text-gray-500">
                            {t("admin.noRevenue")}
                          </p>
                        )}
                      </div>
                    </section>

                    <section>
                      <h3 className="mb-3 font-bold text-gray-900 dark:text-gray-100">
                        {t("admin.expenseLog")}
                      </h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {employee.expenseItems.map((expense) => {
                          const method = getPaymentMethodKey(
                            expense.paymentMethod,
                          );
                          return (
                            <div
                              key={expense.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-sm dark:bg-red-950/30"
                            >
                              <span className="text-gray-800 dark:text-gray-200">
                                {expense.date} · {expense.name}
                                {expense.paymentMethod && (
                                  <> · {method ? paymentMethodLabels[method] : expense.paymentMethod}</>
                                )}
                              </span>
                              <span className="font-bold text-red-700 dark:text-red-300">
                                {expense.amount} {t("common.currency")}
                              </span>
                            </div>
                          );
                        })}
                        {employee.expenseItems.length === 0 && (
                          <p className="text-sm text-gray-500">
                            {t("admin.noExpenses")}
                          </p>
                        )}
                      </div>
                    </section>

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
              );
            })}
            {visibleEmployeeBreakdowns.length === 0 && (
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


        {/* تحصيلات المركز حسب وسيلة الدفع */}
        <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-md mb-6">
          <h2 className="text-xl font-bold mb-4 text-orange-600 dark:text-orange-400">
            {role === "admin" ? t("admin.centerCollections") : t("admin.myCollections")}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {(Object.keys(clinicPaymentTotals) as PaymentMethodKey[]).map(
              (method) => (
                <div
                  key={method}
                  className="rounded-lg bg-blue-50 p-4 dark:bg-blue-950/30"
                >
                  <p className="text-sm text-blue-800 dark:text-blue-200">
                    {paymentMethodLabels[method]}
                  </p>
                  <p className="mt-1 text-lg font-bold text-blue-950 dark:text-blue-100">
                    {clinicPaymentTotals[method]} {t("common.currency")}
                  </p>
                </div>
              ),
            )}
            <div className="rounded-lg bg-green-50 p-4 dark:bg-green-950/30">
              <p className="text-sm text-green-800 dark:text-green-200">
                {t("admin.totalCollected")}
              </p>
              <p className="mt-1 text-lg font-bold text-green-950 dark:text-green-100">
                {totalCollected} {t("common.currency")}
              </p>
            </div>
            <div className="rounded-lg bg-red-50 p-4 dark:bg-red-950/30">
              <p className="text-sm text-red-800 dark:text-red-200">
                {t("admin.totalExpenses")}
              </p>
              <p className="mt-1 text-lg font-bold text-red-950 dark:text-red-100">
                {expensesForView} {t("common.currency")}
              </p>
            </div>
            <div className="rounded-lg bg-purple-50 p-4 dark:bg-purple-950/30">
              <p className="text-sm text-purple-800 dark:text-purple-200">
                {t("admin.grandTotal")}
              </p>
              <p className="mt-1 text-lg font-bold text-purple-950 dark:text-purple-100">
                {grandTotal} {t("common.currency")}
              </p>
            </div>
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