export function isSubscriptionUsable(
  status: string,
  periodEnd: string | null,
  now = Date.now(),
) {
  if (status !== "active" && status !== "trialing") return false;
  if (periodEnd === null) return true;

  const endTime = Date.parse(periodEnd);
  return Number.isFinite(endTime) && endTime > now;
}
