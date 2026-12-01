"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface NavigationLoadingContextValue {
  isLoading: boolean;
  beginLoading: () => () => void;
}

const NavigationLoadingContext =
  createContext<NavigationLoadingContextValue | null>(null);

export function NavigationLoadingProvider({
  children,
}: {
  children: ReactNode;
}) {
  const activeLoaders = useRef(new Set<symbol>());
  const [isLoading, setIsLoading] = useState(false);

  const beginLoading = useCallback(() => {
    const token = Symbol();
    activeLoaders.current.add(token);
    setIsLoading(true);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      activeLoaders.current.delete(token);
      setIsLoading(activeLoaders.current.size > 0);
    };
  }, []);

  const value = useMemo(
    () => ({ isLoading, beginLoading }),
    [isLoading, beginLoading],
  );

  return (
    <NavigationLoadingContext.Provider value={value}>
      {children}
    </NavigationLoadingContext.Provider>
  );
}

export function useNavigationLoading() {
  const context = useContext(NavigationLoadingContext);
  if (!context) {
    throw new Error(
      "useNavigationLoading must be used within a NavigationLoadingProvider.",
    );
  }
  return context;
}
