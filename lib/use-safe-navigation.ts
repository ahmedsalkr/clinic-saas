"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { navigateTo } from "@/lib/navigation";
import { useNavigationLoading } from "@/lib/navigation-context";

export function useSafeNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const { beginLoading } = useNavigationLoading();
  const [isNavigating, startTransition] = useTransition();
  const navigationStarted = useRef(false);
  const releaseLoading = useRef<(() => void) | null>(null);

  useEffect(() => {
    navigationStarted.current = false;
    releaseLoading.current?.();
    releaseLoading.current = null;
  }, [pathname]);

  useEffect(() => {
    if (!isNavigating) {
      navigationStarted.current = false;
      releaseLoading.current?.();
      releaseLoading.current = null;
    }
  }, [isNavigating]);

  useEffect(
    () => () => {
      releaseLoading.current?.();
      releaseLoading.current = null;
    },
    [],
  );

  const navigate = useCallback(
    (path: string, replace = false) => {
      if (navigationStarted.current) return;
      navigationStarted.current = true;
      releaseLoading.current = beginLoading();

      startTransition(() => {
        navigateTo(path, () => {
          if (replace) router.replace(path);
          else router.push(path);
        });
      });
    },
    [beginLoading, router, startTransition],
  );

  return { isNavigating, navigate };
}
