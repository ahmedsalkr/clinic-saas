import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const authPaths = ["/login", "/register"];
const protectedPaths = ["/", "/admin", "/doctors", "/users", "/settings", "/billing"];

function matchesPath(pathname: string, path: string) {
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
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
    error instanceof TypeError ||
    ["AuthRetryableFetchError", "FetchError"].includes(error.name) ||
    [408, 425, 429].includes(status ?? 0) ||
    (status !== undefined && status >= 500) ||
    code === "refresh_token_already_used"
  );
}

function isUnauthorizedAuthError(error: unknown) {
  return (
    error instanceof Error &&
    (("status" in error && error.status === 401) ||
      ("code" in error && error.code === "bad_jwt"))
  );
}

function isInvalidSessionError(error: unknown) {
  if (!(error instanceof Error)) return false;
  if (error.name === "AuthSessionMissingError") return true;

  return (
    "code" in error &&
    ["refresh_token_not_found", "session_expired", "session_not_found"].includes(
      String(error.code),
    )
  );
}

function copyAuthResponse(source: NextResponse, destination: NextResponse) {
  source.cookies.getAll().forEach((cookie) => {
    destination.cookies.set(cookie);
  });

  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = source.headers.get(header);
    if (value) destination.headers.set(header, value);
  }

  return destination;
}

export async function proxy(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([name, value]) => {
          supabaseResponse.headers.set(name, value);
        });
      },
    },
  });

  let isAuthenticated = false;
  let hasInvalidSession = false;
  try {
    const result = await supabase.auth.getUser();
    const user = result.data.user;
    const authError = result.error;

    if (authError) {
      if (isTransientAuthError(authError)) return supabaseResponse;
      if (isUnauthorizedAuthError(authError)) return supabaseResponse;
      if (isInvalidSessionError(authError)) {
        hasInvalidSession = true;
      } else if (!hasInvalidSession) {
        throw authError;
      }
    }

    isAuthenticated = Boolean(user);
    if (!isAuthenticated && !authError) hasInvalidSession = true;
  } catch (error) {
    if (isTransientAuthError(error)) return supabaseResponse;
    throw error;
  }

  const pathname = request.nextUrl.pathname;
  const isAuthPath = authPaths.some((path) => matchesPath(pathname, path));
  const isProtectedPath = protectedPaths.some((path) =>
    matchesPath(pathname, path),
  );

  if (isAuthenticated && isAuthPath) {
    return copyAuthResponse(
      supabaseResponse,
      NextResponse.redirect(new URL("/", request.url)),
    );
  }

  if (hasInvalidSession && isProtectedPath) {
    return copyAuthResponse(
      supabaseResponse,
      NextResponse.redirect(new URL("/login", request.url)),
    );
  }

  return supabaseResponse;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
