import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const protectedPaths = ["/", "/admin", "/users", "/settings", "/doctors"];
const authPaths = ["/login", "/register"];

function matchesPath(pathname: string, path: string) {
  return pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
}

function isTransientAuthError(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof Error &&
      (["AuthRetryableFetchError", "FetchError"].includes(error.name) ||
        ("status" in error && error.status === 429)))
  );
}

function isUnauthenticatedAuthError(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "AuthSessionMissingError" ||
      ("status" in error &&
        typeof error.status === "number" &&
        [400, 401, 403].includes(error.status)))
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

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  let claims: { sub?: unknown } | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error) {
      if (isTransientAuthError(error)) return response;
      if (!isUnauthenticatedAuthError(error)) throw error;
    }
    claims = data?.claims ?? null;
  } catch (error) {
    if (isTransientAuthError(error)) return response;
    throw error;
  }

  const isAuthenticated = typeof claims?.sub === "string";
  const pathname = request.nextUrl.pathname;
  const isProtectedPath = protectedPaths.some((path) =>
    matchesPath(pathname, path),
  );
  const isAuthPath = authPaths.some((path) => matchesPath(pathname, path));

  if (!isAuthenticated && isProtectedPath) {
    return copyAuthResponse(
      response,
      NextResponse.redirect(new URL("/login", request.url)),
    );
  }
  if (isAuthenticated && isAuthPath) {
    return copyAuthResponse(
      response,
      NextResponse.redirect(new URL("/", request.url)),
    );
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/admin/:path*",
    "/users/:path*",
    "/settings/:path*",
    "/doctors/:path*",
    "/login",
    "/register",
  ],
};
