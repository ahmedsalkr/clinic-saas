import { getSupabaseClient } from "@/lib/supabase";

const PROFILE_CACHE_KEY = "clinic:auth-profile";
const PROFILE_CACHE_TIME_KEY = "clinic:auth-profile-validated-at";
const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface AppProfile {
  id: string;
  email: string;
  username: string;
  fullName: string;
  role: "admin" | "employee";
  clinicId: string;
  clinicCode: string;
  clinicName: string;
  clinicPhone: string;
  clinicAddress: string;
  clinicLogoUrl: string | null;
  subscriptionStatus: string;
  planType: "monthly" | "yearly";
  seatCount: number;
  subscriptionPeriodEnd: string | null;
}

interface DatabaseProfile {
  id: string;
  email: string;
  username: string;
  clinic_id: string;
  full_name: string;
  role: "admin" | "employee";
  is_active: boolean;
}

interface WorkspaceContext {
  clinic_id: string;
  clinic_code: string;
  clinic_name: string;
  clinic_phone: string;
  clinic_address: string;
  clinic_logo_url: string | null;
  subscription_status: string;
  plan_type: "monthly" | "yearly";
  seat_count: number;
  subscription_period_end: string | null;
}

interface LegacySupabaseSession {
  storageKey: string;
  accessToken: string;
  refreshToken: string;
}

function isNetworkError(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof Error &&
      ["AuthRetryableFetchError", "FetchError"].includes(error.name))
  );
}

function isTransientAuthError(error: unknown) {
  if (!(error instanceof Error)) return false;

  const status =
    "status" in error && typeof error.status === "number"
      ? error.status
      : undefined;
  const code =
    "code" in error && typeof error.code === "string" ? error.code : undefined;

  return (
    isNetworkError(error) ||
    [408, 425, 429].includes(status ?? 0) ||
    (status !== undefined && status >= 500) ||
    code === "refresh_token_already_used"
  );
}

function isUnauthenticatedAuthError(error: unknown) {
  if (!(error instanceof Error)) return false;
  if (error.name === "AuthSessionMissingError") return true;

  const code =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  return (
    ["refresh_token_not_found", "session_expired", "session_not_found"].includes(
      code ?? "",
    ) ||
    ("status" in error && error.status === 401)
  );
}

function isUnauthorizedAccessTokenError(error: unknown) {
  if (!(error instanceof Error)) return false;

  const code =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  return (
    code === "bad_jwt" ||
    ("status" in error && error.status === 401)
  );
}

function getLegacySupabaseSession(): LegacySupabaseSession | null {
  if (typeof window === "undefined") return null;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;
  const projectRef = new URL(url).hostname.split(".")[0];
  const storageKey = `sb-${projectRef}-auth-token`;
  const stored = localStorage.getItem(storageKey);
  if (!stored) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    localStorage.removeItem(storageKey);
    return null;
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    !("access_token" in parsed) ||
    typeof parsed.access_token !== "string" ||
    !("refresh_token" in parsed) ||
    typeof parsed.refresh_token !== "string"
  ) {
    localStorage.removeItem(storageKey);
    return null;
  }

  return {
    storageKey,
    accessToken: parsed.access_token,
    refreshToken: parsed.refresh_token,
  };
}

let currentProfileRequest: Promise<AppProfile | null> | null = null;
let profileRequestVersion = 0;
type RefreshSessionPromise = ReturnType<
  ReturnType<typeof getSupabaseClient>["auth"]["refreshSession"]
>;
let refreshSessionPromise: RefreshSessionPromise | null = null;

function refreshSessionOnce() {
  if (!refreshSessionPromise) {
    refreshSessionPromise = getSupabaseClient()
      .auth.refreshSession()
      .finally(() => {
        refreshSessionPromise = null;
      });
  }
  return refreshSessionPromise;
}

export function getCachedProfile(): AppProfile | null {
  if (typeof window === "undefined") return null;

  const cached = localStorage.getItem(PROFILE_CACHE_KEY);
  if (!cached) return null;

  const cachedAt = Number(localStorage.getItem(PROFILE_CACHE_TIME_KEY));
  if (
    !Number.isFinite(cachedAt) ||
    cachedAt <= 0 ||
    Date.now() - cachedAt < 0 ||
    Date.now() - cachedAt > PROFILE_CACHE_TTL_MS
  ) {
    clearCachedProfile();
    return null;
  }

  let profile: unknown;
  try {
    profile = JSON.parse(cached);
  } catch {
    clearCachedProfile();
    return null;
  }
  if (
    !profile ||
    typeof profile !== "object" ||
    !("id" in profile) ||
    !("email" in profile) ||
    !("fullName" in profile) ||
    !("role" in profile) ||
    (profile.role !== "admin" && profile.role !== "employee")
  ) {
    throw new Error("The cached user profile is invalid.");
  }

  const cachedProfile = profile as Partial<AppProfile>;
  if (
    typeof cachedProfile.id !== "string" ||
    typeof cachedProfile.email !== "string" ||
    typeof cachedProfile.fullName !== "string" ||
    (cachedProfile.role !== "admin" && cachedProfile.role !== "employee")
  ) {
    return null;
  }

  return {
    id: cachedProfile.id,
    email: cachedProfile.email,
    username: cachedProfile.username ?? cachedProfile.email,
    fullName: cachedProfile.fullName,
    role: cachedProfile.role,
    clinicId: cachedProfile.clinicId ?? "",
    clinicCode: cachedProfile.clinicCode ?? "",
    clinicName: cachedProfile.clinicName ?? "المركز الطبي",
    clinicPhone: cachedProfile.clinicPhone ?? "",
    clinicAddress: cachedProfile.clinicAddress ?? "",
    clinicLogoUrl: cachedProfile.clinicLogoUrl ?? null,
    subscriptionStatus: cachedProfile.subscriptionStatus ?? "pending",
    planType: cachedProfile.planType === "yearly" ? "yearly" : "monthly",
    seatCount: cachedProfile.seatCount ?? 1,
    subscriptionPeriodEnd: cachedProfile.subscriptionPeriodEnd ?? null,
  };
}

export function cacheProfile(profile: AppProfile, validatedOnline = false) {
  localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profile));
  if (validatedOnline) {
    localStorage.setItem(PROFILE_CACHE_TIME_KEY, String(Date.now()));
  }
  localStorage.setItem("clinic:active-id", profile.clinicId);
  localStorage.setItem("userRole", profile.role);
  localStorage.setItem("userName", profile.fullName);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("clinic-profile-changed"));
  }
}

export function clearCachedProfile() {
  profileRequestVersion += 1;
  currentProfileRequest = null;
  localStorage.removeItem(PROFILE_CACHE_KEY);
  localStorage.removeItem(PROFILE_CACHE_TIME_KEY);
  localStorage.removeItem("clinic:active-id");
  localStorage.removeItem("userRole");
  localStorage.removeItem("userName");
  localStorage.removeItem("loginTime");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("clinic-profile-changed"));
  }
}

export function getCurrentProfile(forceRefresh = false): Promise<AppProfile | null> {
  if (!forceRefresh && currentProfileRequest) return currentProfileRequest;

  const requestVersion = ++profileRequestVersion;
  const request = loadCurrentProfile(requestVersion);
  currentProfileRequest = request;
  request.then(
    () => {
      if (currentProfileRequest === request) currentProfileRequest = null;
    },
    () => {
      if (currentProfileRequest === request) currentProfileRequest = null;
    },
  );
  return request;
}

function clearCachedProfileForRequest(requestVersion: number) {
  if (requestVersion === profileRequestVersion) clearCachedProfile();
}

async function loadCurrentProfile(
  requestVersion: number,
): Promise<AppProfile | null> {
  const cached = getCachedProfile();
  if (typeof navigator !== "undefined" && !navigator.onLine) return cached;

  const supabase = getSupabaseClient();
  try {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();
    if (sessionError) {
      if (isUnauthenticatedAuthError(sessionError)) {
        clearCachedProfileForRequest(requestVersion);
        return null;
      }
      if (cached && isTransientAuthError(sessionError)) return cached;
      throw sessionError;
    }
    if (!session) {
      const legacySession = getLegacySupabaseSession();
      if (!legacySession) {
        clearCachedProfileForRequest(requestVersion);
        return null;
      }

      const { data: migratedSession, error: migrationError } =
        await supabase.auth.setSession({
          access_token: legacySession.accessToken,
          refresh_token: legacySession.refreshToken,
        });
      if (migrationError) {
        if (cached && isTransientAuthError(migrationError)) return cached;
        if (isUnauthenticatedAuthError(migrationError)) {
          localStorage.removeItem(legacySession.storageKey);
          clearCachedProfileForRequest(requestVersion);
          return null;
        }
        throw migrationError;
      }
      localStorage.removeItem(legacySession.storageKey);
      if (!migratedSession.session) {
        clearCachedProfileForRequest(requestVersion);
        return null;
      }
    }

    let {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError && isUnauthorizedAccessTokenError(userError)) {
      const { data: refreshed, error: refreshError } =
        await refreshSessionOnce();
      if (refreshError) {
        if (cached && isTransientAuthError(refreshError)) return cached;
        if (isUnauthenticatedAuthError(refreshError)) {
          clearCachedProfileForRequest(requestVersion);
          return null;
        }
        throw refreshError;
      }
      if (!refreshed.session) {
        clearCachedProfileForRequest(requestVersion);
        return null;
      }

      const retryResult = await supabase.auth.getUser();
      user = retryResult.data.user;
      userError = retryResult.error;
    }

    if (userError) {
      if (isUnauthenticatedAuthError(userError)) {
        clearCachedProfileForRequest(requestVersion);
        return null;
      }
      if (cached && isTransientAuthError(userError)) return cached;
      throw userError;
    }
    if (!user) {
      clearCachedProfileForRequest(requestVersion);
      return null;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, username, clinic_id, full_name, role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      if (cached && isTransientAuthError(error)) return cached;
      throw error;
    }

    const profile = data as DatabaseProfile | null;
    if (
      !profile ||
      !profile.is_active ||
      !profile.clinic_id ||
      (profile.role !== "admin" && profile.role !== "employee")
    ) {
      clearCachedProfileForRequest(requestVersion);
      return null;
    }

    const { data: workspaceData, error: workspaceError } =
      await supabase.rpc("get_workspace_context");
    if (workspaceError) {
      if (cached && isTransientAuthError(workspaceError)) return cached;
      throw workspaceError;
    }

    const workspace = (
      Array.isArray(workspaceData) ? workspaceData[0] : workspaceData
    ) as WorkspaceContext | null;
    if (!workspace || workspace.clinic_id !== profile.clinic_id) {
      clearCachedProfileForRequest(requestVersion);
      return null;
    }

    const currentProfile: AppProfile = {
      id: profile.id,
      email: profile.email,
      username: profile.username,
      fullName: profile.full_name || profile.email,
      role: profile.role,
      clinicId: workspace.clinic_id,
      clinicCode: workspace.clinic_code,
      clinicName: workspace.clinic_name,
      clinicPhone: workspace.clinic_phone,
      clinicAddress: workspace.clinic_address,
      clinicLogoUrl: workspace.clinic_logo_url,
      subscriptionStatus: workspace.subscription_status,
      planType: workspace.plan_type,
      seatCount: workspace.seat_count,
      subscriptionPeriodEnd: workspace.subscription_period_end,
    };
    if (requestVersion === profileRequestVersion) {
      cacheProfile(currentProfile, true);
    }
    return currentProfile;
  } catch (error) {
    if (isUnauthenticatedAuthError(error)) {
      clearCachedProfileForRequest(requestVersion);
      return null;
    }
    if (cached && isTransientAuthError(error)) return cached;
    throw error;
  }
}
