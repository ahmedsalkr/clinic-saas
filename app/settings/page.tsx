"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCachedProfile,
  getCurrentProfile,
} from "@/lib/auth";
import { navigateTo } from "@/lib/navigation";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import { useOnlineStatus } from "@/lib/use-online-status";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import {
  addCustomItemToCatalog,
  clearQueuedClinicServices,
  cacheClinicServices,
  fetchClinicServices,
  isClinicServicePending,
  getClinicServiceDisplayName,
  isClinicServiceType,
  parseClinicServices,
  queueClinicServiceDelete,
  queueClinicServicesForSync,
  readCachedClinicServices,
  type ClinicService,
  type ClinicServiceDraft,
  type ClinicServiceType,
} from "@/lib/clinic-services";
import {
  masterLabs,
  masterRadiology,
  masterServices,
  masterSupplies,
  findMasterCatalogItemByName,
  type MasterCatalogItem,
} from "@/lib/master-catalog";
import {
  useLanguage,
  useTranslations,
} from "@/components/LanguageProvider";
import PersistentJsonControls from "@/components/PersistentJsonControls";
import {
  createClinicBackup,
  MAX_CLINIC_BACKUP_SIZE,
  restoreClinicBackup,
} from "@/lib/storage";
import { getLocalDateString } from "@/lib/utils";

interface ClinicResponse {
  error?: string;
  clinic?: {
    code: string;
    name: string;
    phone: string;
    address: string;
    logo_url: string | null;
  };
}

type MasterCatalogSelection = {
  checked: boolean;
  price: string;
};

interface CustomServiceFormValues {
  nameAr: string;
  nameEn: string;
  price: string;
}

const masterCatalogGroups: {
  type: ClinicServiceType;
  titleKey:
    | "dashboard.services"
    | "dashboard.lab"
    | "dashboard.radiology"
    | "dashboard.supplies";
  items: readonly MasterCatalogItem[];
}[] = [
  { type: "service", titleKey: "dashboard.services", items: masterServices },
  { type: "lab", titleKey: "dashboard.lab", items: masterLabs },
  { type: "radiology", titleKey: "dashboard.radiology", items: masterRadiology },
  { type: "supply", titleKey: "dashboard.supplies", items: masterSupplies },
];

function masterCatalogKey(type: ClinicServiceType, id: string) {
  return `${type}:${id}`;
}

function clinicServiceKey(type: ClinicServiceType, name: string) {
  return `${type}:${name}`;
}

function getMasterCatalogSelections(
  services: ClinicService[],
): Record<string, MasterCatalogSelection> {
  const selections: Record<string, MasterCatalogSelection> = {};
  for (const group of masterCatalogGroups) {
    for (const item of group.items) {
      const key = masterCatalogKey(group.type, item.id);
      selections[key] = {
        checked: false,
        price:
          item.defaultPrice === undefined ? "" : String(item.defaultPrice),
      };
      const service =
        services.find(
          (serviceItem) =>
            serviceItem.type === group.type &&
            (serviceItem.master_id === item.id || serviceItem.name === item.ar),
        ) ??
        (group.type === "radiology" && item.id === "ultrasound"
          ? services.find(
              (serviceItem) =>
                serviceItem.type === "service" &&
                serviceItem.master_id === item.id,
            )
          : undefined);
      if (service) {
        selections[key] = {
          checked: true,
          price: String(service.default_price),
        };
      }
    }
  }
  return selections;
}

async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export default function ClinicSettingsPage() {
  const router = useRouter();
  const { isNavigating, navigate } = useSafeNavigation();
  const t = useTranslations();
  const { direction, language } = useLanguage();
  const isOnline = useOnlineStatus();
  const [clinicCode, setClinicCode] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [serviceClinicId, setServiceClinicId] = useState("");
  const [serviceUserId, setServiceUserId] = useState("");
  const [clinicServices, setClinicServices] = useState<ClinicService[]>([]);
  const [customServiceForms, setCustomServiceForms] = useState<
    Record<ClinicServiceType, CustomServiceFormValues>
  >({
    service: { nameAr: "", nameEn: "", price: "" },
    lab: { nameAr: "", nameEn: "", price: "" },
    radiology: { nameAr: "", nameEn: "", price: "" },
    supply: { nameAr: "", nameEn: "", price: "" },
  });
  const [masterSelections, setMasterSelections] = useState<
    Record<string, MasterCatalogSelection>
  >({});
  const [isSavingMasterCatalog, setIsSavingMasterCatalog] = useState(false);
  const [isSavingServices, setIsSavingServices] = useState(false);
  const [serviceError, setServiceError] = useState("");
  const [serviceNotice, setServiceNotice] = useState("");
  const [backupStatus, setBackupStatus] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [invoiceSerialToast, setInvoiceSerialToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [isResettingInvoiceSerial, setIsResettingInvoiceSerial] =
    useState(false);
  const backupFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    let loadController: AbortController | null = null;
    let refreshCatalog: (() => void) | null = null;
    const load = async () => {
      loadController?.abort();
      const controller = new AbortController();
      loadController = controller;
      try {
        const profile = await getCurrentProfile();
        if (!active || controller.signal.aborted) return;
        if (!profile || profile.role !== "admin") {
          navigateTo("/", () => router.replace("/"));
          return;
        }
        cacheProfile(profile);
        setServiceClinicId(profile.clinicId);
        setServiceUserId(profile.id);
        setClinicCode(profile.clinicCode);
        setName(profile.clinicName);
        setPhone(profile.clinicPhone);
        setAddress(profile.clinicAddress);
        setLogoUrl(profile.clinicLogoUrl ?? "");
        let cachedServices: ClinicService[] = [];
        try {
          cachedServices = readCachedClinicServices(profile.clinicId);
          setClinicServices(cachedServices);
          setMasterSelections(getMasterCatalogSelections(cachedServices));
        } catch (error) {
          console.error("Unable to read the cached clinic service catalog.", error);
          setServiceError(t("settings.servicePricesLoadError"));
        }
        if (isSupabaseConfigured() && !refreshCatalog) {
          refreshCatalog = () => {
            void fetchClinicServices(profile.clinicId)
              .then((services) => {
                if (active) {
                  setClinicServices(services);
                  setMasterSelections(getMasterCatalogSelections(services));
                  setServiceError("");
                }
              })
              .catch((error: unknown) => {
                console.error("Unable to load clinic service prices.", error);
                if (active && cachedServices.length === 0) {
                  setServiceError(t("settings.servicePricesLoadError"));
                }
              });
          };
          window.addEventListener("online", refreshCatalog);
          refreshCatalog();
        }
        if (!navigator.onLine) return;

        const { data, error: sessionError } =
          await getSupabaseClient().auth.getSession();
        if (sessionError) throw sessionError;
        const token = data.session?.access_token;
        if (!token) throw new Error(t("settings.sessionExpired"));

        const response = await fetch("/api/clinic/profile", {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!active || controller.signal.aborted) return;
        const result = (await response.json()) as ClinicResponse;
        if (!response.ok || !result.clinic) {
          throw new Error(result.error || t("settings.loadError"));
        }
        setName(result.clinic.name);
        setPhone(result.clinic.phone);
        setAddress(result.clinic.address);
        setLogoUrl(result.clinic.logo_url ?? "");
      } catch (error) {
        if (controller.signal.aborted) return;
        if (active && navigator.onLine && !(error instanceof TypeError)) {
          setErrorMessage(
            error instanceof Error ? error.message : t("settings.loadError"),
          );
        }
      } finally {
        if (active && !controller.signal.aborted) setIsLoading(false);
      }
    };
    void load();
    window.addEventListener("online", load);
    return () => {
      active = false;
      loadController?.abort();
      window.removeEventListener("online", load);
      if (refreshCatalog) {
        window.removeEventListener("online", refreshCatalog);
      }
    };
  }, [router, t]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    if (!navigator.onLine) {
      setErrorMessage(t("settings.profileOffline"));
      return;
    }
    setIsSaving(true);
    try {
      const { data, error: sessionError } =
        await getSupabaseClient().auth.getSession();
      if (sessionError) throw sessionError;
      const token = data.session?.access_token;
      if (!token) throw new Error(t("settings.sessionExpired"));

      const logo = logoFile
        ? { mimeType: logoFile.type, base64: await fileToBase64(logoFile) }
        : undefined;
      const response = await fetch("/api/clinic/profile", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name, phone, address, logo }),
      });
      const result = (await response.json()) as ClinicResponse;
      if (!response.ok || !result.clinic) {
        throw new Error(result.error || t("settings.saveError"));
      }
      setName(result.clinic.name);
      setPhone(result.clinic.phone);
      setAddress(result.clinic.address);
      setLogoUrl(result.clinic.logo_url ?? "");
      setLogoFile(null);
      const currentProfile = getCachedProfile();
      if (currentProfile) {
        cacheProfile({
          ...currentProfile,
          clinicName: result.clinic.name,
          clinicPhone: result.clinic.phone,
          clinicAddress: result.clinic.address,
          clinicLogoUrl: result.clinic.logo_url,
        });
      }
      alert(t("settings.saved"));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("settings.saveError"),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const addCustomClinicService = async (
    type: ClinicServiceType,
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const form = customServiceForms[type];
    const nameAr = form.nameAr.trim();
    const nameEn = form.nameEn.trim();
    const defaultPrice = Number(form.price);
    if (!nameAr) {
      setServiceError(t("settings.customItemArabicNameRequired"));
      setServiceNotice("");
      return;
    }
    if (
      !form.price.trim() ||
      !Number.isFinite(defaultPrice) ||
      defaultPrice < 0
    ) {
      setServiceError(t("settings.servicePriceInvalid"));
      setServiceNotice("");
      return;
    }
    if (
      clinicServices.some(
        (service) => service.type === type && service.name === nameAr,
      )
    ) {
      setServiceError(t("settings.customItemExists"));
      setServiceNotice("");
      return;
    }
    if (!serviceClinicId) {
      setServiceError(t("settings.sessionExpired"));
      setServiceNotice("");
      return;
    }

    setServiceError("");
    setServiceNotice("");
    setIsSavingServices(true);

    try {
      const savedService = await addCustomItemToCatalog(
        serviceClinicId,
        type,
        nameAr,
        defaultPrice,
        nameEn || nameAr,
      );
      const hasQueuedChange = isClinicServicePending(
        serviceClinicId,
        type,
        nameAr,
      );

      const updatedServices = [
        ...clinicServices.filter(
          (service) =>
            service.type !== savedService.type ||
            service.name !== savedService.name,
        ),
        savedService,
      ].sort(
        (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
      );
      setClinicServices(updatedServices);
      cacheClinicServices(serviceClinicId, updatedServices);
      setCustomServiceForms((current) => ({
        ...current,
        [type]: { nameAr: "", nameEn: "", price: "" },
      }));
      setServiceNotice(
        hasQueuedChange
          ? t("settings.customItemOfflineSaved")
          : t("settings.customItemSaved"),
      );
    } catch (error) {
      console.error("Unable to add a custom clinic catalog item.", error);
      setServiceError(
        error instanceof Error ? error.message : t("settings.servicePriceSaveError"),
      );
    } finally {
      setIsSavingServices(false);
    }
  };

  const saveMasterCatalogItems = async () => {
    const selectedServices: ClinicServiceDraft[] = [];
    for (const group of masterCatalogGroups) {
      for (const name of group.items) {
        const selection = masterSelections[
          masterCatalogKey(group.type, name.id)
        ];
        if (!selection?.checked) continue;

        const price = Number(selection.price);
        if (
          !selection.price.trim() ||
          !Number.isFinite(price) ||
          price < 0
        ) {
          setServiceError(t("settings.servicePriceInvalid"));
          setServiceNotice("");
          return;
        }
        selectedServices.push({
          type: group.type,
          name: name.ar,
          default_price: price,
          master_id: name.id,
          name_ar: name.ar,
          name_en: name.en,
        });
      }
    }

    if (selectedServices.length === 0) {
      setServiceError(t("settings.masterCatalogSelectItems"));
      setServiceNotice("");
      return;
    }

    setServiceError("");
    setServiceNotice("");
    setIsSavingMasterCatalog(true);
    try {
      let savedServices: ClinicService[];
      const canSync = navigator.onLine && isSupabaseConfigured();
      if (canSync) {
        const { data, error } = await getSupabaseClient()
          .from("clinic_services")
          .upsert(
            selectedServices.map((service) => ({
              ...service,
              clinic_id: serviceClinicId,
            })),
            { onConflict: "clinic_id,type,name" },
          )
          .select("id, clinic_id, type, name, default_price, master_id, name_ar, name_en");
        if (error) throw error;
        savedServices = parseClinicServices(data, serviceClinicId);
        clearQueuedClinicServices(serviceClinicId, selectedServices);
      } else {
        const queuedServices = selectedServices.map((service) => {
          const existing = clinicServices.find(
            (item) =>
              item.type === service.type && item.name === service.name,
          );
          return existing
            ? { ...service, id: existing.id }
            : {
                ...service,
                id: crypto.randomUUID(),
              };
        });
        queueClinicServicesForSync(serviceClinicId, queuedServices);
        savedServices = queuedServices.map((service) => ({
          ...service,
          clinic_id: serviceClinicId,
        }));
      }

      const updatedServices = new Map(
        clinicServices.map((service) => [
          clinicServiceKey(service.type, service.name),
          service,
        ]),
      );
      for (const service of savedServices) {
        updatedServices.set(
          clinicServiceKey(service.type, service.name),
          service,
        );
      }
      const nextServices = Array.from(updatedServices.values()).sort(
        (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
      );
      setClinicServices(nextServices);
      cacheClinicServices(serviceClinicId, nextServices);
      setServiceNotice(
        canSync
          ? t("settings.masterCatalogSaved")
          : t("settings.masterCatalogOfflineSaved"),
      );
    } catch (error) {
      console.error("Unable to save selected master catalog items.", error);
      setServiceError(
        error instanceof Error
          ? error.message
          : t("settings.servicePriceSaveError"),
      );
    } finally {
      setIsSavingMasterCatalog(false);
    }
  };

  const updateClinicService = async (service: ClinicService) => {
    const name = service.name.trim();
    if (!name || !Number.isFinite(service.default_price) || service.default_price < 0) {
      setServiceError(t("settings.servicePriceInvalid"));
      return;
    }

    setServiceError("");
    setIsSavingServices(true);
    try {
      const updatedService = { ...service, name };
      const canSync = navigator.onLine && isSupabaseConfigured();
      if (canSync) {
        const { error } = await getSupabaseClient()
          .from("clinic_services")
          .update({
            type: updatedService.type,
            name,
            default_price: updatedService.default_price,
            master_id: updatedService.master_id ?? null,
            name_ar: updatedService.name_ar ?? null,
            name_en: updatedService.name_en ?? null,
          })
          .eq("id", service.id)
          .eq("clinic_id", serviceClinicId);
        if (error) throw error;
        clearQueuedClinicServices(serviceClinicId, [updatedService]);
      } else {
        queueClinicServicesForSync(serviceClinicId, [updatedService]);
        setServiceNotice(t("settings.serviceQueuedOffline"));
      }

      const updatedServices = clinicServices
        .map((item) => (item.id === service.id ? updatedService : item))
        .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
      setClinicServices(updatedServices);
      cacheClinicServices(serviceClinicId, updatedServices);
    } catch (error) {
      console.error("Unable to update a clinic service price.", error);
      setServiceError(
        error instanceof Error ? error.message : t("settings.servicePriceSaveError"),
      );
    } finally {
      setIsSavingServices(false);
    }
  };

  const deleteClinicService = async (service: ClinicService) => {
    if (!window.confirm(t("settings.servicePriceDeleteConfirm"))) return;
    setServiceError("");
    setIsSavingServices(true);
    try {
      const canSync = navigator.onLine && isSupabaseConfigured();
      if (canSync) {
        const { error } = await getSupabaseClient()
          .from("clinic_services")
          .delete()
          .eq("id", service.id)
          .eq("clinic_id", serviceClinicId);
        if (error) throw error;
        clearQueuedClinicServices(serviceClinicId, [service]);
      } else {
        queueClinicServiceDelete(serviceClinicId, service);
      }

      const updatedServices = clinicServices.filter((item) => item.id !== service.id);
      setClinicServices(updatedServices);
      cacheClinicServices(serviceClinicId, updatedServices);
      if (!canSync) setServiceNotice(t("settings.serviceQueuedOffline"));
    } catch (error) {
      console.error("Unable to delete a clinic service price.", error);
      setServiceError(
        error instanceof Error ? error.message : t("settings.servicePriceSaveError"),
      );
    } finally {
      setIsSavingServices(false);
    }
  };

  const exportLocalData = async () => {
    if (!serviceClinicId) return;
    setBackupStatus(null);
    setIsBackingUp(true);
    try {
      const backup = await createClinicBackup(serviceClinicId);
      const blob = new Blob([backup.content], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `clinic-backup-${getLocalDateString()}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupStatus({
        message: backup.indexedDbEnumerationAvailable
          ? t("settings.backupExported")
          : t("settings.backupExportedWithoutIndexedDb"),
        error: false,
      });
    } catch (error) {
      console.error("Unable to export clinic local data.", error);
      setBackupStatus({
        message:
          error instanceof Error ? error.message : t("settings.backupError"),
        error: true,
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const importLocalData = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !serviceClinicId) return;
    if (!window.confirm(t("settings.backupImportConfirm"))) return;
    if (file.size > MAX_CLINIC_BACKUP_SIZE) {
      setBackupStatus({
        message: t("settings.backupTooLarge"),
        error: true,
      });
      return;
    }

    setBackupStatus(null);
    setIsBackingUp(true);
    try {
      await restoreClinicBackup(await file.text(), serviceClinicId);
      setBackupStatus({ message: t("settings.backupImported"), error: false });
      window.location.reload();
    } catch (error) {
      console.error("Unable to import clinic local data.", error);
      setBackupStatus({
        message:
          error instanceof Error ? error.message : t("settings.backupError"),
        error: true,
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const resetInvoiceSerial = async () => {
    if (!serviceClinicId || !isOnline || isResettingInvoiceSerial) return;
    if (!window.confirm(t("settings.invoiceSerialResetConfirm"))) return;

    setInvoiceSerialToast(null);
    setIsResettingInvoiceSerial(true);
    try {
      const { error } = await getSupabaseClient().rpc(
        "reset_invoice_serial",
        { p_clinic_id: serviceClinicId },
      );
      if (error) throw error;
      setInvoiceSerialToast({
        message: t("settings.invoiceSerialResetSuccess"),
        error: false,
      });
    } catch (error) {
      console.error("Unable to reset the central invoice serial.", error);
      setInvoiceSerialToast({
        message: t("settings.invoiceSerialResetError"),
        error: true,
      });
    } finally {
      setIsResettingInvoiceSerial(false);
    }
  };

  if (isLoading) {
    return (
      <p dir={direction} className="p-8">
        {t("settings.loading")}
      </p>
    );
  }

  return (
    <main dir={direction} className="min-h-screen bg-gray-100 p-4 sm:p-8">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex items-center justify-between rounded-xl bg-white p-5 shadow-sm">
          <h1 className="text-xl font-bold">{t("settings.title")}</h1>
          <button
            type="button"
            disabled={isNavigating}
            onClick={() => navigate("/")}
            aria-label={t("settings.home")}
            className="min-h-10 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 transition-transform hover:bg-blue-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-900/60"
          >
            {t("settings.home")}
          </button>
        </header>
        {errorMessage && (
          <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">
            {errorMessage}
          </p>
        )}
        {!isOnline && (
          <p role="status" className="rounded-lg bg-orange-100 p-3 text-orange-900">
            {t("settings.profileOffline")}
          </p>
        )}
        <section className="space-y-3 rounded-xl bg-white p-6 shadow">
          <div>
            <h2 className="text-xl font-bold">{t("settings.backupTitle")}</h2>
            <p className="mt-1 text-sm text-gray-600">
              {t("settings.backupDescription")}
            </p>
          </div>
          {backupStatus && (
            <p
              role={backupStatus.error ? "alert" : "status"}
              className={`rounded-lg p-3 ${
                backupStatus.error
                  ? "bg-red-100 text-red-700"
                  : "bg-green-100 text-green-800"
              }`}
            >
              {backupStatus.message}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!serviceClinicId || isBackingUp}
              onClick={() => void exportLocalData()}
              className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50"
            >
              {isBackingUp
                ? t("settings.backupProcessing")
                : t("settings.backupExport")}
            </button>
            <button
              type="button"
              disabled={!serviceClinicId || isBackingUp}
              onClick={() => backupFileRef.current?.click()}
              className="rounded-lg border border-blue-700 px-4 py-2 font-bold text-blue-700 disabled:opacity-50"
            >
              {t("settings.backupImport")}
            </button>
            <input
              ref={backupFileRef}
              type="file"
              accept="application/json,.json"
              onChange={(event) => void importLocalData(event)}
              className="hidden"
              aria-label={t("settings.backupImport")}
            />
          </div>
        </section>
        {serviceClinicId && serviceUserId && (
          <PersistentJsonControls
            clinicId={serviceClinicId}
            userId={serviceUserId}
          />
        )}
        <section className="space-y-3 rounded-xl bg-white p-6 shadow">
          <div>
            <h2 className="text-xl font-bold">
              {t("settings.invoiceSerialTitle")}
            </h2>
            <p className="mt-1 text-sm text-gray-600">
              {t("settings.invoiceSerialDescription")}
            </p>
          </div>
          {!isOnline && (
            <p role="status" className="rounded-lg bg-orange-100 p-3 text-orange-900">
              {t("settings.invoiceSerialResetOffline")}
            </p>
          )}
          {invoiceSerialToast && (
            <div
              className={`fixed bottom-4 start-4 z-50 flex max-w-sm items-start gap-3 rounded-lg p-4 shadow-lg ${
                invoiceSerialToast.error
                  ? "bg-red-100 text-red-800"
                  : "bg-green-100 text-green-800"
              }`}
              role={invoiceSerialToast.error ? "alert" : "status"}
              aria-live={invoiceSerialToast.error ? "assertive" : "polite"}
            >
              <span>{invoiceSerialToast.message}</span>
              <button
                type="button"
                aria-label={t("settings.dismissToast")}
                onClick={() => setInvoiceSerialToast(null)}
                className="font-bold"
              >
                ×
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={!serviceClinicId || !isOnline || isResettingInvoiceSerial}
            onClick={() => void resetInvoiceSerial()}
            className="rounded-lg bg-amber-100 px-4 py-2 font-bold text-amber-900 hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isResettingInvoiceSerial
              ? t("settings.invoiceSerialResetting")
              : t("settings.invoiceSerialReset")}
          </button>
        </section>
        <form onSubmit={save} className="space-y-4 rounded-xl bg-white p-6 shadow">
          <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
            {t("settings.clinicCodeHint")}{" "}
            <strong dir="ltr">{clinicCode}</strong>
          </p>
          {logoUrl && (
            <div
              role="img"
              aria-label={t("settings.logoAlt")}
              className="h-24 w-24 rounded-lg border bg-contain bg-center bg-no-repeat"
              style={{ backgroundImage: `url("${logoUrl}")` }}
            />
          )}
          <label className="block">
            <span className="mb-1 block font-semibold">
              {t("settings.clinicName")}
            </span>
            <input
              required
              disabled={!isOnline}
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-full rounded-lg border p-2"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold">{t("settings.phone")}</span>
            <input
              required
              type="tel"
              disabled={!isOnline}
              maxLength={40}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="w-full rounded-lg border p-2"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold">{t("settings.address")}</span>
            <input
              maxLength={240}
              disabled={!isOnline}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              className="w-full rounded-lg border p-2"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold">
              {t("settings.changeLogo")}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={!isOnline}
              onChange={(event) => setLogoFile(event.target.files?.[0] ?? null)}
              className="w-full rounded-lg border p-2"
            />
          </label>
          <button
            disabled={!isOnline || isSaving}
            className="w-full rounded-lg bg-blue-700 py-3 font-bold text-white disabled:opacity-50"
          >
            {isSaving ? t("settings.saving") : t("settings.save")}
          </button>
        </form>

        <section className="space-y-4 rounded-xl bg-white p-6 shadow">
          <div>
            <h2 className="text-xl font-bold">{t("settings.servicePricesTitle")}</h2>
            <p className="mt-1 text-sm text-gray-600">
              {t("settings.servicePricesDescription")}
            </p>
          </div>
          {serviceError && (
            <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">
              {serviceError}
            </p>
          )}
          {serviceNotice && (
            <p role="status" className="rounded-lg bg-green-100 p-3 text-green-800">
              {serviceNotice}
            </p>
          )}
          <div className="space-y-3 rounded-xl border border-gray-200 p-4">
            <div>
              <h3 className="text-lg font-bold">
                {t("settings.masterCatalogTitle")}
              </h3>
              <p className="mt-1 text-sm text-gray-600">
                {t("settings.masterCatalogDescription")}
              </p>
            </div>
            {masterCatalogGroups.map((group) => (
              <details
                key={group.type}
                className="rounded-lg border border-gray-200"
              >
                <summary className="cursor-pointer rounded-lg bg-gray-50 px-4 py-3 font-semibold">
                  <span>{t(group.titleKey)}</span>
                  <span className="ms-2 text-sm font-normal text-gray-600">
                    (
                    {
                      group.items.filter(
                        (item) =>
                          masterSelections[
                            masterCatalogKey(group.type, item.id)
                          ]?.checked,
                      ).length
                    }
                    )
                  </span>
                </summary>
                <div className="grid gap-2 p-3 sm:grid-cols-2">
                  {group.items.map((item) => {
                    const key = masterCatalogKey(group.type, item.id);
                    const selection = masterSelections[key];
                    return (
                      <div
                        key={item.id}
                        className="grid grid-cols-[auto_minmax(0,1fr)_7rem] items-center gap-2 rounded-md border border-gray-100 p-2"
                      >
                        <input
                          id={`master-${key}`}
                          type="checkbox"
                          checked={selection?.checked ?? false}
                          onChange={(event) => {
                            setMasterSelections((current) => ({
                              ...current,
                              [key]: {
                                checked: event.target.checked,
                                price: selection?.price ?? "",
                              },
                            }));
                            setServiceError("");
                            setServiceNotice("");
                          }}
                          className="h-4 w-4"
                        />
                        <label
                          htmlFor={`master-${key}`}
                          className="text-sm leading-5"
                        >
                          {item[language]}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={!selection?.checked}
                          aria-label={`${t("settings.masterCatalogSetPrice")}: ${item[language]}`}
                          placeholder="0.00"
                          value={selection?.price ?? ""}
                          onChange={(event) => {
                            const price = event.target.value;
                            setMasterSelections((current) => ({
                              ...current,
                              [key]: {
                                checked: true,
                                price,
                              },
                            }));
                            setServiceError("");
                            setServiceNotice("");
                          }}
                          className="w-full rounded border p-2 text-sm disabled:bg-gray-100"
                        />
                      </div>
                    );
                  })}
                </div>
                <form
                  onSubmit={(event) =>
                    void addCustomClinicService(group.type, event)
                  }
                  className="space-y-3 border-t border-gray-200 p-3"
                >
                  <h4 className="font-semibold">
                    {t("settings.customServiceTitle")}
                  </h4>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="text-sm font-semibold">
                      {t("settings.customItemNameAr")}
                      <input
                        required
                        maxLength={120}
                        dir="rtl"
                        value={customServiceForms[group.type].nameAr}
                        onChange={(event) => {
                          const nameAr = event.target.value;
                          setCustomServiceForms((current) => ({
                            ...current,
                            [group.type]: {
                              ...current[group.type],
                              nameAr,
                            },
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border p-2 font-normal"
                      />
                    </label>
                    <label className="text-sm font-semibold">
                      {t("settings.customItemNameEn")}
                      <input
                        maxLength={120}
                        dir="ltr"
                        value={customServiceForms[group.type].nameEn}
                        onChange={(event) => {
                          const nameEn = event.target.value;
                          setCustomServiceForms((current) => ({
                            ...current,
                            [group.type]: {
                              ...current[group.type],
                              nameEn,
                            },
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border p-2 font-normal"
                      />
                    </label>
                    <label className="text-sm font-semibold">
                      {t("settings.serviceUnitPrice")}
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={customServiceForms[group.type].price}
                        onChange={(event) => {
                          const price = event.target.value;
                          setCustomServiceForms((current) => ({
                            ...current,
                            [group.type]: {
                              ...current[group.type],
                              price,
                            },
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border p-2 font-normal"
                      />
                    </label>
                  </div>
                  <button
                    disabled={isSavingServices}
                    className="w-full rounded-lg bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50"
                  >
                    {isSavingServices
                      ? t("settings.saving")
                      : t("settings.addCustomItem")}
                  </button>
                </form>
              </details>
            ))}
            <button
              type="button"
              disabled={
                isSavingMasterCatalog ||
                !Object.values(masterSelections).some(
                  (selection) => selection.checked,
                )
              }
              onClick={() => void saveMasterCatalogItems()}
              className="w-full rounded-lg bg-blue-700 px-4 py-3 font-bold text-white disabled:opacity-50"
            >
              {isSavingMasterCatalog
                ? t("settings.saving")
                : t("settings.masterCatalogSaveAll")}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-start">
              <thead>
                <tr className="bg-gray-100">
                  <th className="p-2">{t("settings.servicePriceType")}</th>
                  <th className="p-2">{t("settings.serviceName")}</th>
                  <th className="p-2">{t("settings.serviceUnitPrice")}</th>
                  <th className="p-2">{t("doctors.actionsColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {clinicServices.map((service) => {
                  const legacyUltrasound =
                    service.type === "service" &&
                    service.master_id === "ultrasound";
                  const isMasterItem =
                    service.master_id === "custom"
                      ? false
                      : Boolean(
                          service.master_id ||
                            findMasterCatalogItemByName(
                              service.type,
                              service.name,
                            ),
                        );
                  return (
                    <tr key={service.id} className="border-t">
                      <td className="p-2">
                        <select
                          aria-label={t("settings.servicePriceType")}
                          disabled={isMasterItem && !legacyUltrasound}
                          value={service.type}
                          onChange={(event) => {
                            if (!isClinicServiceType(event.target.value)) return;
                            const type = event.target.value;
                            setClinicServices((items) =>
                              items.map((item) =>
                                item.id === service.id
                                  ? { ...item, type }
                                  : item,
                              ),
                            );
                          }}
                          className="w-full rounded border p-2"
                        >
                          <option value="service">{t("dashboard.services")}</option>
                          <option value="lab">{t("dashboard.lab")}</option>
                          <option value="radiology">{t("dashboard.radiology")}</option>
                          <option value="supply">{t("dashboard.supplies")}</option>
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={t("settings.serviceName")}
                          maxLength={120}
                          value={getClinicServiceDisplayName(service, language)}
                          disabled={isMasterItem}
                          onChange={(event) => {
                            const name = event.target.value;
                            setClinicServices((items) =>
                              items.map((item) =>
                                item.id === service.id
                                  ? language === "ar"
                                    ? { ...item, name, name_ar: name }
                                    : { ...item, name_en: name }
                                  : item,
                              ),
                            );
                          }}
                          className="w-full rounded border p-2"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={t("settings.serviceUnitPrice")}
                          type="number"
                          min="0"
                          step="0.01"
                          value={service.default_price}
                          onChange={(event) => {
                            const default_price = Number(event.target.value);
                            setClinicServices((items) =>
                              items.map((item) =>
                                item.id === service.id
                                  ? { ...item, default_price }
                                  : item,
                              ),
                            );
                          }}
                          className="w-full rounded border p-2"
                        />
                      </td>
                      <td className="flex gap-2 p-2">
                        <button
                          type="button"
                          disabled={isSavingServices}
                          onClick={() => void updateClinicService(service)}
                          className="rounded bg-green-700 px-3 py-2 text-white disabled:opacity-50"
                        >
                          {t("settings.saveServicePrice")}
                        </button>
                        <button
                          type="button"
                          disabled={isSavingServices}
                          onClick={() => void deleteClinicService(service)}
                          className="rounded bg-red-700 px-3 py-2 text-white disabled:opacity-50"
                        >
                          {t("settings.deleteServicePrice")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {clinicServices.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-gray-500">
                      {t("settings.noServicePrices")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
