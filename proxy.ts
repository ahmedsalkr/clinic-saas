import { NextResponse, type NextRequest } from "next/server";

const protectedPaths = [
  "/",
  "/admin",
  "/doctors",
  "/users",
  "/settings",
  "/billing",
];

function matchesPath(pathname: string, path: string) {
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

function hasSupabaseAuthCookie(request: NextRequest, supabaseUrl: string) {
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  if (!projectRef) return false;

  const cookieName = `sb-${projectRef}-auth-token`;
  return request.cookies.getAll().some(
    ({ name }) => name === cookieName || name.startsWith(`${cookieName}.`),
  );
}

export function proxy(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return NextResponse.next({ request });

  const pathname = request.nextUrl.pathname;
  const isProtectedPath = protectedPaths.some((path) =>
    matchesPath(pathname, path),
  );
  const hasAuthCookie = hasSupabaseAuthCookie(request, supabaseUrl);

  if (isProtectedPath && !hasAuthCookie) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next({ request });
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
