import {
  authorizeSaaSOwner,
  getSupabaseAdminClient,
} from "@/lib/supabase-admin";
import { isSubscriptionUsable } from "@/lib/subscription";
import { getLocalDateString } from "@/lib/utils";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function getAdminClient() {
  try {
    return { supabase: getSupabaseAdminClient() };
  } catch {
    return {
      response: Response.json(
        { error: "إعدادات Supabase غير مكتملة." },
        { status: 503 },
      ),
    };
  }
}

export async function GET(request: Request) {
  const authorization = await authorizeSaaSOwner(request);
  if ("response" in authorization) return authorization.response;

  const client = getAdminClient();
  if ("response" in client) return client.response;
  const { supabase } = client;
  const [clinicsResult, ownersResult, subscriptionsResult] = await Promise.all([
    supabase
      .from("clinics")
      .select("id, name, phone, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("profiles")
      .select("clinic_id, email")
      .eq("role", "admin"),
    supabase
      .from("subscriptions")
      .select("clinic_id, status, current_period_end"),
  ]);

  if (clinicsResult.error || ownersResult.error || subscriptionsResult.error) {
    console.error("Unable to load platform clinic subscriptions.", {
      clinicError: clinicsResult.error?.code,
      ownerError: ownersResult.error?.code,
      subscriptionError: subscriptionsResult.error?.code,
    });
    return Response.json(
      { error: "تعذر تحميل بيانات المراكز والاشتراكات." },
      { status: 500 },
    );
  }

  const ownerEmails = new Map<string, string>();
  for (const profile of ownersResult.data ?? []) {
    if (profile.clinic_id && !ownerEmails.has(profile.clinic_id)) {
      ownerEmails.set(profile.clinic_id, profile.email);
    }
  }
  const subscriptions = new Map(
    (subscriptionsResult.data ?? []).map((subscription) => [
      subscription.clinic_id,
      subscription,
    ]),
  );
  const now = Date.now();

  return Response.json({
    clinics: (clinicsResult.data ?? []).map((clinic) => {
      const subscription = subscriptions.get(clinic.id);
      const periodEnd = subscription?.current_period_end ?? null;
      const isActive =
        subscription !== undefined &&
        isSubscriptionUsable(subscription.status, periodEnd, now);

      return {
        id: clinic.id,
        name: clinic.name,
        email: ownerEmails.get(clinic.id) ?? "",
        phone: clinic.phone,
        createdAt: clinic.created_at,
        status: isActive ? "active" : "expired",
        currentPeriodEnd: periodEnd,
      };
    }),
  });
}

export async function PATCH(request: Request) {
  const authorization = await authorizeSaaSOwner(request);
  if ("response" in authorization) return authorization.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "بيانات الاشتراك غير صالحة." }, { status: 400 });
  }
  if (!isRecord(body)) {
    return Response.json({ error: "بيانات الاشتراك غير صالحة." }, { status: 400 });
  }

  const { clinicId, currentPeriodEnd } = body;
  if (
    typeof clinicId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      clinicId,
    ) ||
    (currentPeriodEnd !== null &&
      (typeof currentPeriodEnd !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(currentPeriodEnd)))
  ) {
    return Response.json({ error: "بيانات الاشتراك غير صالحة." }, { status: 400 });
  }

  const now = new Date();
  const periodEnd =
    currentPeriodEnd === null
      ? now
      : new Date(`${currentPeriodEnd}T23:59:59.999Z`);
  if (
    Number.isNaN(periodEnd.getTime()) ||
    (currentPeriodEnd !== null &&
      getLocalDateString(periodEnd, "UTC") !== currentPeriodEnd)
  ) {
    return Response.json({ error: "تاريخ انتهاء الاشتراك غير صالح." }, { status: 400 });
  }

  const status = periodEnd.getTime() > now.getTime() ? "active" : "expired";
  const client = getAdminClient();
  if ("response" in client) return client.response;
  const { supabase } = client;
  const { data: subscription, error: lookupError } = await supabase
    .from("subscriptions")
    .select("id")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (lookupError) {
    console.error("Unable to check a clinic subscription.", {
      code: lookupError.code,
    });
    return Response.json(
      { error: "تعذر تحديث الاشتراك." },
      { status: 500 },
    );
  }

  const values = {
    status,
    current_period_end: periodEnd.toISOString(),
    updated_at: now.toISOString(),
  };
  const result = subscription
    ? await supabase
        .from("subscriptions")
        .update(values)
        .eq("clinic_id", clinicId)
    : await supabase.from("subscriptions").insert({
        ...values,
        clinic_id: clinicId,
        plan_type: "monthly",
        seat_count: 1,
      });

  if (result.error) {
    console.error("Unable to update a clinic subscription.", {
      code: result.error.code,
    });
    return Response.json(
      { error: "تعذر تحديث الاشتراك." },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    clinicId,
    currentPeriodEnd: periodEnd.toISOString(),
    status,
  });
}
