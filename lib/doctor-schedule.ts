import type { TranslationKey } from "@/components/LanguageProvider";

export const doctorWorkingDayOptions = [
  { value: "saturday", label: "doctors.daySaturday" },
  { value: "sunday", label: "doctors.daySunday" },
  { value: "monday", label: "doctors.dayMonday" },
  { value: "tuesday", label: "doctors.dayTuesday" },
  { value: "wednesday", label: "doctors.dayWednesday" },
  { value: "thursday", label: "doctors.dayThursday" },
  { value: "friday", label: "doctors.dayFriday" },
] as const satisfies ReadonlyArray<{
  value: string;
  label: TranslationKey;
}>;

export type DoctorWorkingDay =
  (typeof doctorWorkingDayOptions)[number]["value"];

export interface DoctorWorkingHours {
  start: string;
  end: string;
}

export function normalizeDoctorWorkingDays(
  value: unknown,
): DoctorWorkingDay[] {
  if (!Array.isArray(value)) return [];
  const selectedDays = new Set(
    value.filter((day): day is string => typeof day === "string"),
  );

  return doctorWorkingDayOptions
    .filter(({ value: day }) => selectedDays.has(day))
    .map(({ value: day }) => day);
}

export function formatDoctorWorkingDays(
  value: unknown,
  translate: (key: TranslationKey) => string,
  separator: string,
) {
  const selectedDays = new Set(normalizeDoctorWorkingDays(value));
  return doctorWorkingDayOptions
    .filter(({ value }) => selectedDays.has(value))
    .map(({ label }) => translate(label))
    .join(separator);
}

export function normalizeDoctorWorkingHours(
  value: unknown,
): DoctorWorkingHours {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { start: "", end: "" };
  }

  const hours = value as Record<string, unknown>;
  return {
    start:
      typeof hours.start === "string" && /^\d{2}:\d{2}$/.test(hours.start)
        ? hours.start
        : "",
    end:
      typeof hours.end === "string" && /^\d{2}:\d{2}$/.test(hours.end)
        ? hours.end
        : "",
  };
}
