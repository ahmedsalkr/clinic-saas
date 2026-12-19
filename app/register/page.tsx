"use client";

import { useState } from "react";
import { useTranslations } from "@/components/LanguageProvider";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import { useOnlineStatus } from "@/lib/use-online-status";

interface RegistrationResponse {
  error?: string;
  message?: string;
  clinicCode?: string;
  clinicEmailSent?: boolean;
}

async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export default function RegisterPage() {
  const t = useTranslations();
  const { isNavigating, navigate } = useSafeNavigation();
  const isOnline = useOnlineStatus();
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // بيانات المركز
  const [clinicName, setClinicName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);

  // بيانات المدير (صاحب المركز)
  const [adminName, setAdminName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [username, setUsername] = useState("");

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    if (!navigator.onLine) {
      setErrorMessage(t("connection.readOnly"));
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage(t("register.passwordMismatch"));
      return;
    }
    setLoading(true);

    try {
      const logo = logoFile
        ? {
            mimeType: logoFile.type,
            base64: await fileToBase64(logoFile),
          }
        : undefined;
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicName,
          phone,
          address,
          ownerName: adminName,
          ownerEmail: email,
          ownerUsername: username,
          ownerPassword: password,
          employees: [],
          logo,
        }),
      });
      const result = (await response.json()) as RegistrationResponse;
      if (!response.ok || !result.clinicCode) {
        throw new Error(result.error || t("register.registrationError"));
      }

      const successMessage =
        result.clinicEmailSent === false
          ? t("register.createdEmailFailed")
          : result.message || t("register.created");
      alert(
        `${successMessage}\n${t("login.clinicCode")}: ${result.clinicCode}`,
      );
      navigate("/login");
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : t("register.error"),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-xl shadow-xl w-full max-w-lg">
        <h1 className="text-2xl font-bold text-center text-blue-600 mb-6">{t("register.title")}</h1>
        {!isOnline && (
          <p role="status" className="mb-4 rounded-lg bg-orange-100 p-3 text-orange-900">
            {t("connection.readOnly")}
          </p>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <h2 className="text-lg font-semibold text-gray-700 border-b pb-2">{t("register.clinicDetails")}</h2>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.clinicName")}</label>
            <input type="text" required minLength={2} maxLength={120} value={clinicName} onChange={(e) => setClinicName(e.target.value)} className="w-full border rounded-lg p-2" placeholder={t("register.clinicNamePlaceholder")} />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.phone")}</label>
            <input type="tel" required minLength={5} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full border rounded-lg p-2" placeholder="01xxxxxxxxx" />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.address")}</label>
            <input type="text" maxLength={240} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full border rounded-lg p-2" placeholder={t("register.addressPlaceholder")} />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.logo")}</label>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogoFile(e.target.files?.[0] || null)} className="w-full border rounded-lg p-2" />
          </div>

          <h2 className="text-lg font-semibold text-gray-700 border-b pb-2 mt-6">{t("register.ownerDetails")}</h2>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.fullName")}</label>
            <input type="text" required minLength={2} maxLength={120} value={adminName} onChange={(e) => setAdminName(e.target.value)} className="w-full border rounded-lg p-2" placeholder={t("register.namePlaceholder")} />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.username")}</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={30}
              value={username}
              onChange={(e) =>
                setUsername(
                  e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""),
                )
              }
              className="w-full border rounded-lg p-2"
              placeholder={t("register.usernamePlaceholder")}
              pattern="[A-Za-z0-9._-]{3,30}"
            />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("login.email")}</label>
            <input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="w-full border rounded-lg p-2" placeholder="email@example.com" />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("register.password")}</label>
            <input type="password" required minLength={10} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full border rounded-lg p-2" placeholder="********" />
          </div>
          <div>
            <label className="block text-gray-700 font-semibold mb-1">{t("users.confirmPassword")}</label>
            <input
              type="password"
              required
              minLength={10}
              maxLength={72}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full border rounded-lg p-2"
              placeholder="********"
            />
          </div>

          {errorMessage && (
            <p role="alert" className="text-sm text-red-700">{errorMessage}</p>
          )}
          <button type="submit" disabled={!isOnline || loading || isNavigating} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg mt-4 transition disabled:opacity-50">
            {loading ? t("register.loading") : t("register.submit")}
          </button>
        </form>
      </div>
    </div>
  );
}