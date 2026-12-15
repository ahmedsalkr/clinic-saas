import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import {
  findMasterCatalogItemByName,
  getMasterCatalogItem,
} from "@/lib/master-catalog";

export type ClinicServiceType = "service" | "lab" | "supply";

export interface ClinicService {
  id: string;
  clinic_id: string;
  type: ClinicServiceType;
  name: string;
  default_price: number;
  master_id?: string | null;
  name_ar?: string | null;
  name_en?: string | null;
}

export type ClinicServiceDraft = Pick<
  ClinicService,
  "type" | "name" | "default_price"
> &
  Partial<Pick<ClinicService, "master_id" | "name_ar" | "name_en">>;

export function isClinicServiceType(
  value: unknown,
): value is ClinicServiceType {
  return value === "service" || value === "lab" || value === "supply";
}

export function parseClinicServices(
  value: unknown,
  clinicId: string,
): ClinicService[] {
  if (!Array.isArray(value)) {
    throw new Error("The clinic service catalog is invalid.");
  }

  return value.map((item, index) => {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      !("id" in item) ||
      typeof item.id !== "string" ||
      !("clinic_id" in item) ||
      item.clinic_id !== clinicId ||
      !("type" in item) ||
      !isClinicServiceType(item.type) ||
      !("name" in item) ||
      typeof item.name !== "string" ||
      !("default_price" in item) ||
      typeof item.default_price !== "number" ||
      !Number.isFinite(item.default_price) ||
      ("master_id" in item &&
        item.master_id !== null &&
        typeof item.master_id !== "string") ||
      ("name_ar" in item && item.name_ar !== null && typeof item.name_ar !== "string") ||
      ("name_en" in item && item.name_en !== null && typeof item.name_en !== "string")
    ) {
      throw new Error(`Invalid clinic service at position ${index}.`);
    }

    return {
      id: item.id,
      clinic_id: item.clinic_id,
      type: item.type,
      name: item.name,
      default_price: item.default_price,
      master_id:
        "master_id" in item && typeof item.master_id === "string"
          ? item.master_id
          : null,
      name_ar:
        "name_ar" in item && typeof item.name_ar === "string"
          ? item.name_ar
          : null,
      name_en:
        "name_en" in item && typeof item.name_en === "string"
          ? item.name_en
          : null,
    };
  });
}

export function getClinicServiceDisplayName(
  service: ClinicService,
  language: "ar" | "en",
) {
  const masterItem = service.master_id
    ? getMasterCatalogItem(service.type, service.master_id)
    : findMasterCatalogItemByName(service.type, service.name);
  if (language === "en") {
    return service.name_en || masterItem?.en || service.name;
  }
  return service.name_ar || masterItem?.ar || service.name;
}

function cacheKey(clinicId: string) {
  return `clinic:${clinicId}:services`;
}

function pendingKey(clinicId: string) {
  return `clinic:${clinicId}:pending-services`;
}

export function readCachedClinicServices(clinicId: string): ClinicService[] {
  if (typeof window === "undefined") return [];
  const cached = localStorage.getItem(cacheKey(clinicId));
  if (!cached) return [];
  return parseClinicServices(JSON.parse(cached), clinicId);
}

export function cacheClinicServices(
  clinicId: string,
  services: ClinicService[],
) {
  if (typeof window === "undefined") return;
  localStorage.setItem(cacheKey(clinicId), JSON.stringify(services));
}

function readPendingClinicServices(clinicId: string): ClinicServiceDraft[] {
  if (typeof window === "undefined") return [];
  const pending = localStorage.getItem(pendingKey(clinicId));
  if (!pending) return [];

  const parsed: unknown = JSON.parse(pending);
  if (!Array.isArray(parsed)) {
    throw new Error("The pending clinic service list is invalid.");
  }
  return parsed.map((item, index) => {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      !("type" in item) ||
      !isClinicServiceType(item.type) ||
      !("name" in item) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      !("default_price" in item) ||
      typeof item.default_price !== "number" ||
      !Number.isFinite(item.default_price) ||
      item.default_price < 0 ||
      ("master_id" in item &&
        item.master_id !== null &&
        typeof item.master_id !== "string") ||
      ("name_ar" in item && item.name_ar !== null && typeof item.name_ar !== "string") ||
      ("name_en" in item && item.name_en !== null && typeof item.name_en !== "string")
    ) {
      throw new Error(`Invalid pending clinic service at position ${index}.`);
    }

    return {
      type: item.type,
      name: item.name.trim(),
      default_price: item.default_price,
      master_id:
        "master_id" in item && typeof item.master_id === "string"
          ? item.master_id
          : null,
      name_ar:
        "name_ar" in item && typeof item.name_ar === "string"
          ? item.name_ar
          : null,
      name_en:
        "name_en" in item && typeof item.name_en === "string"
          ? item.name_en
          : null,
    };
  });
}

export function queueClinicServicesForSync(
  clinicId: string,
  services: ClinicServiceDraft[],
) {
  if (typeof window === "undefined") return;
  const pending = new Map(
    readPendingClinicServices(clinicId).map((service) => [
      `${service.type}:${service.name}`,
      service,
    ]),
  );
  for (const service of services) {
    pending.set(`${service.type}:${service.name}`, {
      ...service,
      name: service.name.trim(),
    });
  }
  localStorage.setItem(
    pendingKey(clinicId),
    JSON.stringify(Array.from(pending.values())),
  );
}

export function clearQueuedClinicServices(
  clinicId: string,
  services: ClinicServiceDraft[],
) {
  if (typeof window === "undefined") return;
  const keysToClear = new Set(
    services.map((service) => `${service.type}:${service.name.trim()}`),
  );
  const remaining = readPendingClinicServices(clinicId).filter(
    (service) => !keysToClear.has(`${service.type}:${service.name}`),
  );
  if (remaining.length === 0) {
    localStorage.removeItem(pendingKey(clinicId));
    return;
  }
  localStorage.setItem(pendingKey(clinicId), JSON.stringify(remaining));
}

export async function addCustomItemToCatalog(
  clinicId: string,
  type: ClinicServiceType,
  name: string,
  defaultPrice: number,
  nameEn?: string,
): Promise<ClinicService> {
  const nameAr = name.trim();
  const englishName = nameEn?.trim() || nameAr;
  if (!clinicId || !nameAr || !Number.isFinite(defaultPrice) || defaultPrice < 0) {
    throw new Error("A clinic, Arabic item name, and valid price are required.");
  }

  const draft: ClinicServiceDraft = {
    type,
    name: nameAr,
    default_price: defaultPrice,
    master_id: null,
    name_ar: nameAr,
    name_en: englishName,
  };
  const cachedServices = readCachedClinicServices(clinicId);
  const cachedExisting = cachedServices.find(
    (service) => service.type === type && service.name === nameAr,
  );
  const cacheService = (service: ClinicService) => {
    const currentServices = readCachedClinicServices(clinicId);
    const updatedServices = [
      ...currentServices.filter(
        (item) => item.type !== type || item.name !== nameAr,
      ),
      service,
    ].sort(
      (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
    );
    cacheClinicServices(clinicId, updatedServices);
  };

  if (typeof navigator === "undefined" || !navigator.onLine || !isSupabaseConfigured()) {
    const queuedDraft: ClinicServiceDraft = cachedExisting
      ? {
          type,
          name: nameAr,
          default_price: defaultPrice,
          master_id: cachedExisting.master_id ?? null,
          name_ar: cachedExisting.name_ar || nameAr,
          name_en: cachedExisting.name_en || englishName,
        }
      : draft;
    queueClinicServicesForSync(clinicId, [queuedDraft]);

    const savedService: ClinicService = cachedExisting
      ? {
          ...cachedExisting,
          default_price: defaultPrice,
          name_ar: cachedExisting.name_ar || nameAr,
          name_en: cachedExisting.name_en || englishName,
        }
      : {
          ...draft,
          id: crypto.randomUUID(),
          clinic_id: clinicId,
        };
    cacheService(savedService);
    return savedService;
  }

  const supabase = getSupabaseClient();
  const { data: existingData, error: lookupError } = await supabase
    .from("clinic_services")
    .select("id, clinic_id, type, name, default_price, master_id, name_ar, name_en")
    .eq("clinic_id", clinicId)
    .eq("type", type)
    .eq("name", nameAr)
    .maybeSingle();
  if (lookupError) throw lookupError;

  let savedService: ClinicService;
  if (existingData) {
    const existing = parseClinicServices([existingData], clinicId)[0];
    if (!existing) throw new Error("The existing clinic catalog item is invalid.");

    const { data, error } = await supabase
      .from("clinic_services")
      .update({ default_price: defaultPrice })
      .eq("id", existing.id)
      .eq("clinic_id", clinicId)
      .select("id, clinic_id, type, name, default_price, master_id, name_ar, name_en")
      .single();
    if (error) throw error;

    const updated = parseClinicServices([data], clinicId)[0];
    if (!updated) throw new Error("The updated clinic catalog item is invalid.");
    savedService = updated;
  } else {
    const { data, error } = await supabase
      .from("clinic_services")
      .insert({ ...draft, clinic_id: clinicId })
      .select("id, clinic_id, type, name, default_price, master_id, name_ar, name_en")
      .single();
    if (error) throw error;

    const inserted = parseClinicServices([data], clinicId)[0];
    if (!inserted) throw new Error("The saved clinic catalog item is invalid.");
    savedService = inserted;
  }

  clearQueuedClinicServices(clinicId, [draft]);
  cacheService(savedService);
  return savedService;
}

async function syncPendingClinicServices(clinicId: string) {
  const pending = readPendingClinicServices(clinicId);
  if (pending.length === 0) return;

  const { error } = await getSupabaseClient()
    .from("clinic_services")
    .upsert(
      pending.map((service) => ({ ...service, clinic_id: clinicId })),
      { onConflict: "clinic_id,type,name" },
    );
  if (error) throw error;

  localStorage.removeItem(pendingKey(clinicId));
}

export async function fetchClinicServices(clinicId: string) {
  await syncPendingClinicServices(clinicId);
  const { data, error } = await getSupabaseClient()
    .from("clinic_services")
    .select("id, clinic_id, type, name, default_price, master_id, name_ar, name_en")
    .eq("clinic_id", clinicId)
    .order("type")
    .order("name");

  if (error) throw error;

  const services = parseClinicServices(data, clinicId);
  cacheClinicServices(clinicId, services);
  return services;
}
