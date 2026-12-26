"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cacheProfile,
  getCurrentProfile,
} from "@/lib/auth";
import { navigateTo } from "@/lib/navigation";
import { useSafeNavigation } from "@/lib/use-safe-navigation";
import { useOnlineStatus } from "@/lib/use-online-status";
import { getSupabaseClient } from "@/lib/supabase";
import {
  useLanguage,
  useTranslations,
} from "@/components/LanguageProvider";

interface User {
  id: string;
  username: string;
  fullName: string;
  role: "admin" | "employee";
  active: boolean;
}

interface UsersResponse {
  users?: User[];
  error?: string;
}

function cachedUsersKey(clinicId: string) {
  return `clinic:${clinicId}:admin-users`;
}

function isTransientUserLoadError(error: unknown) {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;

  const status = Reflect.get(error, "status");
  const name = Reflect.get(error, "name");
  return (
    name === "FetchError" ||
    name === "AuthRetryableFetchError" ||
    (typeof status === "number" &&
      (status === 408 || status === 425 || status === 429 || status >= 500))
  );
}

function readCachedUsers(clinicId: string): User[] | null {
  const cached = localStorage.getItem(cachedUsersKey(clinicId));
  if (!cached) return null;

  const parsed: unknown = JSON.parse(cached);
  if (
    !Array.isArray(parsed) ||
    parsed.some(
      (user) =>
        !user ||
        typeof user !== "object" ||
        typeof user.id !== "string" ||
        typeof user.username !== "string" ||
        typeof user.fullName !== "string" ||
        (user.role !== "admin" && user.role !== "employee") ||
        typeof user.active !== "boolean",
    )
  ) {
    throw new Error("The cached clinic user list is invalid.");
  }
  return parsed as User[];
}

export default function UsersPage() {
  const router = useRouter();
  const { isNavigating, navigate } = useSafeNavigation();
  const t = useTranslations();
  const { direction } = useLanguage();
  const isOnline = useOnlineStatus();
  const [users, setUsers] = useState<User[]>([]);
  const [clinicId, setClinicId] = useState("");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadUsers = useCallback(async (clinicId: string) => {
    if (!navigator.onLine) {
      const cachedUsers = readCachedUsers(clinicId);
      setUsers(cachedUsers ?? []);
      if (!cachedUsers) setErrorMessage(t("users.offlineCacheMiss"));
      return;
    }

    try {
      const { data, error: sessionError } =
        await getSupabaseClient().auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error(t("users.sessionExpired"));

      const response = await fetch("/api/admin/users", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        if (response.status >= 500) {
          const cachedUsers = readCachedUsers(clinicId);
          if (cachedUsers) {
            setUsers(cachedUsers);
            return;
          }
        }
        const result = (await response.json()) as UsersResponse;
        throw new Error(result.error || t("users.loadError"));
      }
      const result = (await response.json()) as UsersResponse;
      const nextUsers = result.users ?? [];
      setUsers(nextUsers);
      setErrorMessage("");
      localStorage.setItem(cachedUsersKey(clinicId), JSON.stringify(nextUsers));
      window.dispatchEvent(new Event("clinic-local-data-changed"));
    } catch (error) {
      if (isTransientUserLoadError(error)) {
        const cachedUsers = readCachedUsers(clinicId);
        if (cachedUsers) {
          setUsers(cachedUsers);
          return;
        }
      }
      throw error;
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    getCurrentProfile()
      .then(async (profile) => {
        if (!active) return;
        if (!profile || profile.role !== "admin") {
          alert(t("users.permissionDenied"));
          navigateTo("/", () => router.replace("/"));
          return;
        }
        cacheProfile(profile);
        setClinicId(profile.clinicId);
        try {
          await loadUsers(profile.clinicId);
        } catch (error) {
          if (active) {
            setErrorMessage(
              error instanceof Error ? error.message : t("users.loadError"),
            );
          }
        } finally {
          if (active) setIsLoading(false);
        }
      })
      .catch((error: unknown) => {
        console.error("Unable to load the signed-in user.", error);
        if (active) setProfileError(t("common.authCheckFailed"));
      });

    return () => {
      active = false;
    };
  }, [loadUsers, router, t]);

  const handleAddUser = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!navigator.onLine) {
      setErrorMessage(t("connection.readOnly"));
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage(t("users.passwordMismatch"));
      return;
    }
    if (!username.trim() || !fullName.trim() || password.length < 10) {
      setErrorMessage(t("users.requiredFields"));
      return;
    }

    setErrorMessage("");
    setIsSaving(true);
    try {
      const { data, error: sessionError } =
        await getSupabaseClient().auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error(t("users.sessionExpired"));

      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username, fullName, password }),
      });
      const result = (await response.json()) as UsersResponse;
      if (!response.ok) {
        throw new Error(result.error || t("users.invitationError"));
      }

      await loadUsers(clinicId);
      setUsername("");
      setFullName("");
      setPassword("");
      setConfirmPassword("");
      alert(t("users.created"));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("users.invitationError"),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const deleteUser = async (user: User) => {
    if (!navigator.onLine) {
      setErrorMessage(t("connection.readOnly"));
      return;
    }
    if (
      !confirm(`${t("users.deleteConfirm")} ${user.fullName || user.username}?`)
    ) {
      return;
    }

    setErrorMessage("");
    try {
      const { data, error: sessionError } =
        await getSupabaseClient().auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error(t("users.sessionExpired"));

      const response = await fetch(
        `/api/admin/users?id=${encodeURIComponent(user.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      const result = (await response.json()) as UsersResponse;
      if (!response.ok) {
        throw new Error(result.error || t("users.deleteError"));
      }
      setUsers((currentUsers) =>
        currentUsers.filter((currentUser) => currentUser.id !== user.id),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("users.deleteError"),
      );
    }
  };

  if (profileError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6">
        <div className="rounded-xl bg-white p-6 text-center shadow">
          <p role="alert" className="mb-4 text-red-700">
            {profileError}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white"
          >
            {t("common.retry")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <div dir={direction} className="min-h-screen bg-gray-100 p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm">
          <h1 className="text-2xl font-bold text-gray-800">
            {t("users.title")}
          </h1>
          <button
            type="button"
            disabled={isNavigating}
            onClick={() => navigate("/")}
            aria-label={t("users.backHome")}
            className="min-h-10 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 transition-transform hover:bg-blue-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-900/60"
          >
            {t("users.backHome")}
          </button>
        </div>

        {errorMessage && (
          <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">
            {errorMessage}
          </p>
        )}
        {!isOnline && (
          <p role="status" className="rounded-lg bg-orange-100 p-3 text-orange-900">
            {t("connection.readOnly")}
          </p>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="h-fit rounded-xl bg-white p-6 shadow-md">
            <h2 className="mb-4 text-xl font-bold">{t("users.createTitle")}</h2>
            <form onSubmit={handleAddUser}>
              <fieldset
                disabled={!isOnline}
                className="space-y-4 disabled:opacity-70"
              >
              <div>
                <label className="mb-1 block font-semibold text-gray-700">
                  {t("users.fullName")}
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className="w-full rounded-lg border p-2"
                  autoComplete="name"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-gray-700">
                  {t("users.username")}
                </label>
                <input
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[A-Za-z0-9._\x2d]+"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="w-full rounded-lg border p-2"
                  autoComplete="off"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-gray-700">
                  {t("users.password")}
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-lg border p-2"
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-gray-700">
                  {t("users.confirmPassword")}
                </label>
                <input
                  type="password"
                  required
                  placeholder={t("users.confirmPasswordPlaceholder")}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  className="w-full rounded-lg border p-2"
                  autoComplete="new-password"
                />
              </div>
              <button
                type="submit"
                disabled={!isOnline || isSaving || isLoading}
                className="w-full rounded-lg bg-blue-600 py-2 font-bold text-white disabled:opacity-50"
              >
                {isSaving ? t("users.creating") : t("users.create")}
              </button>
              </fieldset>
            </form>
          </div>

          <div className="rounded-xl bg-white p-6 shadow-md md:col-span-2">
            <h2 className="mb-1 text-xl font-bold">{t("users.listTitle")}</h2>
            <p className="mb-4 text-sm text-gray-600">
              {t("users.count")} {users.length}
            </p>
            {isLoading ? (
              <p>{t("users.loading")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="border-b p-3">{t("users.nameColumn")}</th>
                      <th className="border-b p-3">{t("users.usernameColumn")}</th>
                      <th className="border-b p-3">{t("users.role")}</th>
                      <th className="border-b p-3">{t("users.status")}</th>
                      <th className="border-b p-3">{t("users.actionsColumn")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id} className="border-b hover:bg-gray-50">
                        <td className="p-3 font-semibold">{user.fullName}</td>
                        <td className="p-3 text-gray-600">{user.username}</td>
                        <td className="p-3">
                          {user.role === "admin"
                            ? t("users.admin")
                            : t("users.employee")}
                        </td>
                        <td className="p-3">
                          {user.active
                            ? t("users.active")
                            : t("users.inactive")}
                        </td>
                        <td className="p-3">
                          {user.role === "employee" && (
                            <button
                              disabled={!isOnline}
                              onClick={() => void deleteUser(user)}
                              className="text-red-500 hover:underline"
                            >
                              {t("users.delete")}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {users.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-gray-500">
                          {t("users.noUsers")}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
