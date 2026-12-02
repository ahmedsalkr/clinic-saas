"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "@/components/LanguageProvider";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isSubscriptionUsable } from "@/lib/subscription";

const protectedPaths = [
  "/",
  "/admin",
  "/doctors",
  "/users",
  "/settings",
  "/billing",
];

function isProtectedPath(pathname: string) {
  return protectedPaths.some((path) =>
    path === "/"
      ? pathname === path
      : pathname === path || pathname.startsWith(`${path}/`),
  );
}

function ActiveSubscriptionGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const t = useTranslations();
  const [status, setStatus] = useState<"checking" | "allowed" | "error">(
    "checking",
  );

  useEffect(() => {
    let active = true;
    const verifySubscription = async () => {
      try {
        const profile = await getCurrentProfile(true);
        if (!active) return;
        if (
          profile &&
          !isSubscriptionUsable(
            profile.subscriptionStatus,
            profile.subscriptionPeriodEnd,
          )
        ) {
          setStatus("checking");
          router.replace("/subscription-expired");
          return;
        }
        setStatus("allowed");
      } catch (error) {
        console.error("Unable to verify the clinic subscription.", error);
        if (active) setStatus("error");
      }
    };

    void verifySubscription();
    const intervalId = window.setInterval(
      () => void verifySubscription(),
      60_000,
    );
    window.addEventListener("focus", verifySubscription);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", verifySubscription);
    };
  }, [router]);

  if (status === "allowed") return children;
  if (status === "error") {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-6">
        <div className="space-y-4 text-center">
          <p role="alert" className="text-red-700">
            {t("common.authCheckFailed")}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white"
          >
            {t("common.retry")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main
      aria-busy="true"
      className="flex min-h-[50vh] items-center justify-center p-6"
    >
      <p>{t("common.loadingPleaseWait")}</p>
    </main>
  );
}

export default function SubscriptionGate({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  if (!isSupabaseConfigured() || !isProtectedPath(pathname)) return children;

  return <ActiveSubscriptionGate key={pathname}>{children}</ActiveSubscriptionGate>;
}
