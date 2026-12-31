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

    const pendingTimers = new Set<number>();
    const schedule = (callback: () => void) => {
      const timer = window.setTimeout(() => {
        pendingTimers.delete(timer);
        callback();
      }, 0);
      pendingTimers.add(timer);
    };

    const {
      data: { subscription },
    } = getSupabaseClient().auth.onAuthStateChange((event, session) => {
      if (
        session &&
        (event === "TOKEN_REFRESHED" || event === "USER_UPDATED")
      ) {
        schedule(() => router.refresh());
        return;
      }

      if (event === "SIGNED_OUT") {
        clearCachedProfile();
        if (isProtectedPath(pathname)) {
          schedule(
            () => navigateTo("/login", () => router.replace("/login")),
          );
        }
      }
    });

    return () => {
      subscription.unsubscribe();
      for (const timer of pendingTimers) {
        window.clearTimeout(timer);
      }
      pendingTimers.clear();
    };
  }, [pathname, router]);

  return null;
}
