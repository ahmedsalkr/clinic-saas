import { timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let adminClient: SupabaseClient | null = null;

export function getSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase server credentials are not configured.");
  }

  if (!adminClient) {
    adminClient = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

export interface AuthenticatedWorkspace {
  userId: string;
  clinicId: string;
  username: string;
  fullName: string;
  role: "admin" | "employee";
}

export type WorkspaceAuthorization =
  | { workspace: AuthenticatedWorkspace }
  | { response: Response };

export type SaaSOwnerAuthorization =
  | { userId: string }
  | { response: Response };

export async function authorizeSaaSOwner(
  request: Request,
): Promise<SaaSOwnerAuthorization> {
  const expectedEmail = process.env.SAAS_OWNER_EMAIL?.trim().toLowerCase();
  const expectedKey = process.env.SAAS_OWNER_ACCESS_KEY;
  if (!expectedEmail || !expectedKey || expectedKey.length < 32) {
    return {
      response: Response.json(
        { error: "إعدادات مدير المنصة غير مكتملة أو غير آمنة." },
        { status: 503 },
      ),
    };
  }
  const suppliedKey = request.headers.get("x-saas-owner-key") ?? "";
  const expectedKeyBytes = Buffer.from(expectedKey);
  const suppliedKeyBytes = Buffer.from(suppliedKey);
  if (
    suppliedKeyBytes.length !== expectedKeyBytes.length ||
    !timingSafeEqual(suppliedKeyBytes, expectedKeyBytes)
  ) {
    return {
      response: Response.json(
        { error: "ليس لديك صلاحية الوصول إلى إدارة المنصة." },
        { status: 403 },
      ),
    };
  }

  const accessToken = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  if (!accessToken) {
    return {
      response: Response.json({ error: "يلزم تسجيل الدخول." }, { status: 401 }),
    };
  }

  let supabase;
  try {
    supabase = getSupabaseAdminClient();
  } catch {
    return {
      response: Response.json(
        { error: "إعدادات Supabase غير مكتملة." },
        { status: 503 },
      ),
    };
  }

  const { data, error } = await supabase.auth.getUser(accessToken);
  if (error || !data.user) {
    return {
      response: Response.json(
        { error: "انتهت الجلسة. سجّل الدخول مجدداً." },
        { status: 401 },
      ),
    };
  }
  if (data.user.email?.trim().toLowerCase() !== expectedEmail) {
    return {
      response: Response.json(
        { error: "ليس لديك صلاحية الوصول إلى إدارة المنصة." },
        { status: 403 },
      ),
    };
  }

  return { userId: data.user.id };
}

export async function authorizeWorkspace(
  request: Request,
  options: { adminOnly?: boolean } = {},
): Promise<WorkspaceAuthorization> {
  const accessToken = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  if (!accessToken) {
    return {
      response: Response.json({ error: "يلزم تسجيل الدخول." }, { status: 401 }),
    };
  }

  let supabase;
  try {
    supabase = getSupabaseAdminClient();
  } catch (error) {
    return {
      response: Response.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "إعدادات Supabase غير مكتملة.",
        },
        { status: 503 },
      ),
    };
  }

  const { data: authData, error: authError } =
    await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return {
      response: Response.json({ error: "انتهت الجلسة. سجّل الدخول مجدداً." }, { status: 401 }),
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("clinic_id, username, full_name, role, is_active")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) {
    return {
      response: Response.json({ error: profileError.message }, { status: 500 }),
    };
  }
  if (
    !profile?.is_active ||
    !profile.clinic_id ||
    (profile.role !== "admin" && profile.role !== "employee")
  ) {
    return {
      response: Response.json({ error: "الحساب غير مفعل." }, { status: 403 }),
    };
  }
  if (options.adminOnly && profile.role !== "admin") {
    return {
      response: Response.json({ error: "هذه العملية للمدير فقط." }, { status: 403 }),
    };
  }

  return {
    workspace: {
      userId: authData.user.id,
      clinicId: profile.clinic_id,
      username: profile.username,
      fullName: profile.full_name,
      role: profile.role,
    },
  };
}
