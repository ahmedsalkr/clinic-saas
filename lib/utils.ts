export function getLocalDateString(
  date: Date = new Date(),
  timeZone?: string,
): string {
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError("Cannot format an invalid date.");
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    day: "2-digit",
    month: "2-digit",
    numberingSystem: "latn",
    timeZone,
    year: "numeric",
  }).formatToParts(date);
  const dateParts = new Map(parts.map(({ type, value }) => [type, value]));
  const year = dateParts.get("year");
  const month = dateParts.get("month");
  const day = dateParts.get("day");

  if (!year || !month || !day) {
    throw new Error("Unable to format the local date.");
  }

  return `${year.padStart(4, "0")}-${month}-${day}`;
}

export function formatQueueNumber(queueNumber: number | string): string {
  const numericSegments = String(queueNumber).match(/\d+/g);
  return numericSegments?.[numericSegments.length - 1] ?? "0";
}
