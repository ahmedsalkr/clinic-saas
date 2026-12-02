import { getSupabaseClient } from "@/lib/supabase";

export type ClinicServiceType = "service" | "lab" | "supply";

export interface ClinicService {
  id: string;
  clinic_id: string;
  type: ClinicServiceType;
  name: string;
  default_price: number;
}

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
      !Number.isFinite(item.default_price)
    ) {
      throw new Error(`Invalid clinic service at position ${index}.`);
    }

    return {
      id: item.id,
      clinic_id: item.clinic_id,
      type: item.type,
      name: item.name,
      default_price: item.default_price,
    };
  });
}

function cacheKey(clinicId: string) {
  return `clinic:${clinicId}:services`;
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

export async function fetchClinicServices(clinicId: string) {
  const { data, error } = await getSupabaseClient()
    .from("clinic_services")
    .select("id, clinic_id, type, name, default_price")
    .eq("clinic_id", clinicId)
    .order("type")
    .order("name");

  if (error) throw error;

  const services = parseClinicServices(data, clinicId);
  cacheClinicServices(clinicId, services);
  return services;
}
