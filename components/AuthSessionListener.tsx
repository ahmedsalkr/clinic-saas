"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { clearCachedProfile } from "@/lib/auth";
import { navigateTo } from "@/lib/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

const protectedPaths = ["/", "/admin", "/doctors", "/users", "/settings", "/billing"];

function isProtectedPath(pathname: string) {
  return protectedPaths.some((path) =>
    path === "/"
      ? pathname === path
      : pathname === path || pathname.startsWith(`${path}/`),
  );
}

export default function AuthSessionListener() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const {
      data: { subscription },
    } = getSupabaseClient().auth.onAuthStateChange((event, session) => {
      if (
        session &&
        (event === "TOKEN_REFRESHED" || event === "USER_UPDATED")
      ) {
        window.setTimeout(() => router.refresh(), 0);
        return;
      }

      if (event === "SIGNED_OUT") {
        clearCachedProfile();
        if (isProtectedPath(pathname)) {
          window.setTimeout(
            () => navigateTo("/login", () => router.replace("/login")),
            0,
          );
        }
      }
    });

    return () => subscription.unsubscribe();
  }, [pathname, router]);

  return null;
}
