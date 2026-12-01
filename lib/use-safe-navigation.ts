"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { navigateTo } from "@/lib/navigation";

export function useSafeNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();
  const navigationStarted = useRef(false);

  useEffect(() => {
    navigationStarted.current = false;
  }, [pathname]);

  useEffect(() => {
    if (!isNavigating) navigationStarted.current = false;
  }, [isNavigating]);

  const navigate = useCallback(
    (path: string, replace = false) => {
      if (navigationStarted.current) return;
      navigationStarted.current = true;

      startTransition(() => {
        navigateTo(path, () => {
          if (replace) router.replace(path);
          else router.push(path);
        });
      });
    },
    [router, startTransition],
  );

  return { isNavigating, navigate };
}
