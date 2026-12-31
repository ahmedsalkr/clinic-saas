import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import {
  findMasterCatalogItemByName,
  getMasterCatalogItem,
} from "@/lib/master-catalog";

export type ClinicServiceType =
  | "service"
  | "lab"
  | "radiology"
  | "supply";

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
  Partial<
    Pick<ClinicService, "id" | "master_id" | "name_ar" | "name_en">
  >;

type PendingClinicServiceChange =
  | { operation: "upsert"; service: ClinicServiceDraft }
  | {
      operation: "delete";
      id: string;
      type: ClinicServiceType;
      name: string;
    };

export function isClinicServiceType(
  value: unknown,
): value is ClinicServiceType {
  return (
    value === "service" ||
    value === "lab" ||
    value === "radiology" ||
    value === "supply"
  );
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

let cachedServicesSnapshot: {
  key: string;
  serialized: string;
  services: ClinicService[];
} | null = null;

function pendingKey(clinicId: string) {
  return `clinic:${clinicId}:pending-services`;
}

function isTransientDataError(error: unknown) {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;

  const status = Reflect.get(error, "status");
  const name = Reflect.get(error, "name");
  return (
    name === "FetchError" ||
    (typeof status === "number" &&
      (status === 408 || status === 425 || status === 429 || status >= 500))
  );
}

export function readCachedClinicServices(clinicId: string): ClinicService[] {
  if (typeof window === "undefined") return [];
  const key = cacheKey(clinicId);
  const serialized = localStorage.getItem(key);
  if (!serialized) {
    if (cachedServicesSnapshot?.key === key) cachedServicesSnapshot = null;
    return [];
  }
  if (
    cachedServicesSnapshot?.key === key &&
    cachedServicesSnapshot.serialized === serialized
  ) {
    return cachedServicesSnapshot.services.map((service) => ({ ...service }));
  }

  const services = parseClinicServices(JSON.parse(serialized), clinicId);
  cachedServicesSnapshot = { key, serialized, services };
  return services.map((service) => ({ ...service }));
}

export function getPendingClinicServicesCount(clinicId: string) {
  if (typeof window === "undefined") return 0;
  const pending = localStorage.getItem(pendingKey(clinicId));
  if (!pending) return 0;
  const parsed: unknown = JSON.parse(pending);
  if (!Array.isArray(parsed)) {
    throw new Error("The pending clinic service list is invalid.");
  }
  return parsed.length;
}

export function isClinicServicePending(
  clinicId: string,
  type: ClinicServiceType,
  name: string,
) {
  const key = `${type}:${name.trim()}`;
  return readPendingClinicServices(clinicId).some((change) =>
    change.operation === "upsert"
      ? `${change.service.type}:${change.service.name}` === key
      : `${change.type}:${change.name}` === key,
  );
}

export function cacheClinicServices(
  clinicId: string,
  services: ClinicService[],
) {
  if (typeof window === "undefined") return;
  const key = cacheKey(clinicId);
  localStorage.setItem(key, JSON.stringify(services));
  if (cachedServicesSnapshot?.key === key) cachedServicesSnapshot = null;
  window.dispatchEvent(new Event("clinic-local-data-changed"));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePendingClinicServiceDraft(
  item: unknown,
  index: number,
): ClinicServiceDraft {
  if (
    !isRecord(item) ||
    !("type" in item) ||
    !isClinicServiceType(item.type) ||
    !("name" in item) ||
    typeof item.name !== "string" ||
    !item.name.trim() ||
    !("default_price" in item) ||
    typeof item.default_price !== "number" ||
    !Number.isFinite(item.default_price) ||
    item.default_price < 0 ||
    ("id" in item && typeof item.id !== "string") ||
    ("master_id" in item &&
      item.master_id !== null &&
      typeof item.master_id !== "string") ||
    ("name_ar" in item && item.name_ar !== null && typeof item.name_ar !== "string") ||
    ("name_en" in item && item.name_en !== null && typeof item.name_en !== "string")
  ) {
    throw new Error(`Invalid pending clinic service at position ${index}.`);
  }

  return {
    ...(typeof item.id === "string" ? { id: item.id } : {}),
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
}

function readPendingClinicServices(
  clinicId: string,
): PendingClinicServiceChange[] {
  if (typeof window === "undefined") return [];
  const pending = localStorage.getItem(pendingKey(clinicId));
  if (!pending) return [];

  const parsed: unknown = JSON.parse(pending);
  if (!Array.isArray(parsed)) {
    throw new Error("The pending clinic service list is invalid.");
  }
  const cachedServices = readCachedClinicServices(clinicId);
  const localServiceId = (service: ClinicServiceDraft) =>
    service.id ??
    cachedServices.find(
      (cached) =>
        cached.type === service.type && cached.name === service.name,
    )?.id;
  const parseUpsertService = (value: unknown, index: number) => {
    const service = parsePendingClinicServiceDraft(value, index);
    const id = localServiceId(service);
    return id ? { ...service, id } : service;
  };

  return parsed.map((item, index) => {
    if (item && typeof item === "object" && "operation" in item) {
      if (
        item.operation === "delete" &&
        "id" in item &&
        typeof item.id === "string" &&
        "type" in item &&
        isClinicServiceType(item.type) &&
        "name" in item &&
        typeof item.name === "string"
      ) {
        return {
          operation: "delete",
          id: item.id,
          type: item.type,
          name: item.name,
        };
      }
      if (
        item.operation === "upsert" &&
        "service" in item
      ) {
        return {
          operation: "upsert",
          service: parseUpsertService(item.service, index),
        };
      }
      throw new Error(`Invalid pending clinic service operation at position ${index}.`);
    }

    return {
      operation: "upsert",
      service: parseUpsertService(item, index),
    };
  });
}

export function queueClinicServicesForSync(
  clinicId: string,
  services: ClinicServiceDraft[],
) {
  if (typeof window === "undefined") return;
  const pending = readPendingClinicServices(clinicId);
  for (const service of services) {
    const normalized = {
      ...service,
      name: service.name.trim(),
    };
    let replaced = false;
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const current = pending[index]!;
      if (
        current.operation === "delete" &&
        ((normalized.id && current.id === normalized.id) ||
          (current.type === normalized.type &&
            current.name === normalized.name))
      ) {
        break;
      }
      if (
        current.operation === "upsert" &&
        ((normalized.id && current.service.id === normalized.id) ||
          (!normalized.id &&
            !current.service.id &&
            current.service.type === normalized.type &&
            current.service.name === normalized.name))
      ) {
        pending[index] = { operation: "upsert", service: normalized };
        replaced = true;
        break;
      }
    }
    if (!replaced) pending.push({ operation: "upsert", service: normalized });
  }
  localStorage.setItem(pendingKey(clinicId), JSON.stringify(pending));
  window.dispatchEvent(new Event("clinic-sync-needed"));
  window.dispatchEvent(new Event("clinic-local-data-changed"));
}

export function queueClinicServiceDelete(
  clinicId: string,
  service: Pick<ClinicService, "id" | "type" | "name">,
) {
  if (typeof window === "undefined") return;
  const pending = readPendingClinicServices(clinicId);
  pending.push({
    operation: "delete",
    id: service.id,
    type: service.type,
    name: service.name,
  });
  localStorage.setItem(pendingKey(clinicId), JSON.stringify(pending));
  window.dispatchEvent(new Event("clinic-sync-needed"));
  window.dispatchEvent(new Event("clinic-local-data-changed"));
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
    (change) =>
      !keysToClear.has(
        change.operation === "upsert"
          ? `${change.service.type}:${change.service.name}`
          : `${change.type}:${change.name}`,
      ),
  );
  if (remaining.length === 0) {
    localStorage.removeItem(pendingKey(clinicId));
    window.dispatchEvent(new Event("clinic-data-updated"));
    return;
  }
  localStorage.setItem(pendingKey(clinicId), JSON.stringify(remaining));
  window.dispatchEvent(new Event("clinic-data-updated"));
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
  const saveLocally = () => {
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
    queueClinicServicesForSync(clinicId, [
      {
        ...draft,
        id: savedService.id,
        master_id: savedService.master_id ?? null,
      },
    ]);
    cacheService(savedService);
    return savedService;
  };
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
    return saveLocally();
  }

  try {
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
  } catch (error) {
    if (isTransientDataError(error)) return saveLocally();
    throw error;
  }
}

export async function syncPendingClinicServices(clinicId: string) {
  const pending = readPendingClinicServices(clinicId);
  if (pending.length === 0) return;

  const supabase = getSupabaseClient();
  for (const change of pending) {
    if (change.operation === "delete") {
      const { error: deleteByIdError } = await supabase
        .from("clinic_services")
        .delete()
        .eq("clinic_id", clinicId)
        .eq("id", change.id);
      if (deleteByIdError) throw deleteByIdError;

      const { error: deleteByNameError } = await supabase
        .from("clinic_services")
        .delete()
        .eq("clinic_id", clinicId)
        .eq("type", change.type)
        .eq("name", change.name);
      if (deleteByNameError) throw deleteByNameError;
      continue;
    }

    const { id, ...service } = change.service;
    if (id) {
      const { data, error } = await supabase
        .from("clinic_services")
        .update(service)
        .eq("id", id)
        .eq("clinic_id", clinicId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (data) continue;
    }

    const { error } = await supabase
      .from("clinic_services")
      .upsert({ ...service, clinic_id: clinicId }, {
        onConflict: "clinic_id,type,name",
      });
    if (error) throw error;
  }

  const remaining = readPendingClinicServices(clinicId);
  for (const completedChange of pending) {
    const signature = JSON.stringify(completedChange);
    const index = remaining.findIndex(
      (change) => JSON.stringify(change) === signature,
    );
    if (index >= 0) remaining.splice(index, 1);
  }
  if (remaining.length === 0) {
    localStorage.removeItem(pendingKey(clinicId));
  } else {
    localStorage.setItem(pendingKey(clinicId), JSON.stringify(remaining));
  }
  window.dispatchEvent(new Event("clinic-data-updated"));
}

export async function fetchClinicServices(clinicId: string) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return readCachedClinicServices(clinicId);
  }

  try {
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
  } catch (error) {
    if (isTransientDataError(error)) {
      const cached = readCachedClinicServices(clinicId);
      if (
        cached.length > 0 ||
        (typeof window !== "undefined" &&
          localStorage.getItem(cacheKey(clinicId)) !== null)
      ) {
        return cached;
      }
    }
    throw error;
  }
}
