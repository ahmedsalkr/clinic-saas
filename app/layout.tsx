import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import OfflineSync, { OfflineStatusBadge } from "./offline-sync";
import ServiceWorkerRegister from "./service-worker-register";
import ConnectionWatcher from "@/components/ConnectionWatcher";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { LanguageProvider } from "@/components/LanguageProvider";
import AuthSessionListener from "@/components/AuthSessionListener";
import PersistentJsonAutoSync from "@/components/PersistentJsonAutoSync";
import SubscriptionGate from "@/components/SubscriptionGate";
import LoadingOverlay from "@/components/LoadingOverlay";
import VersionBadge from "@/components/VersionBadge";
import { NavigationLoadingProvider } from "@/lib/navigation-context";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "مركز العيادة",
  description: "نظام إدارة المركز الطبي",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <LanguageProvider>
          <NavigationLoadingProvider>
            <header className="sticky top-0 z-50 flex w-full flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white/95 px-4 py-2 shadow-sm print:hidden">
              <OfflineStatusBadge />
              <LanguageSwitcher />
            </header>
            <LoadingOverlay />
            <AuthSessionListener />
            <ServiceWorkerRegister />
            <OfflineSync />
            <ConnectionWatcher />
            <PersistentJsonAutoSync />
            <SubscriptionGate>{children}</SubscriptionGate>
          </NavigationLoadingProvider>
        </LanguageProvider>
        <VersionBadge />
      </body>
    </html>
  );
}
