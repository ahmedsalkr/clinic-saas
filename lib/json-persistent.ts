import {
  clearFileHandleRelinkRequired,
  deleteFileHandle,
  getFileHandle,
  isFileHandleRelinkRequired,
  isInvalidFileHandleError,
  isPersistentFileHandleMissingError,
  markFileHandleRelinkRequired,
  PersistentFileHandleMissingError,
  saveFileHandle,
  validateFileHandle,
  type FileHandleKey,
  type PersistentFileHandle,
} from "@/lib/file-handle-store";

const JSON_MIME_TYPE = "application/json;charset=utf-8";
const CHANGE_EVENT = "persistent-json-file-change";
const DATASET = "backup-json";

interface SaveFilePickerOptions {
  suggestedName: string;
  types: Array<{
    description: string;
    accept: Record<string, string[]>;
  }>;
  excludeAcceptAllOption: boolean;
}

interface FilePickerWindow extends Window {
  showSaveFilePicker?: (
    options: SaveFilePickerOptions,
  ) => Promise<PersistentFileHandle>;
}

export type JsonPermissionStatus =
  | "granted"
  | "prompt"
  | "denied"
  | "missing";

export interface PersistentJsonFileEvent {
  clinicId: string;
  userId: string;
  status:
    | "linked"
    | "updated"
    | "unlinked"
    | "resumed"
    | "permission-prompt"
    | "permission-denied"
    | "error"
    | "missing";
}

const activeHandles = new Map<string, PersistentFileHandle>();
const storedHandles = new Map<string, PersistentFileHandle>();
const writeQueues = new Map<string, Promise<void>>();

function getHandleKey(clinicId: string, userId: string) {
  return { clinicId, userId, dataset: DATASET };
}

function getScopeKey(clinicId: string, userId: string) {
  return JSON.stringify([clinicId, userId]);
}

function notifyFileChange(
  clinicId: string,
  userId: string,
  status: PersistentJsonFileEvent["status"],
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<PersistentJsonFileEvent>(CHANGE_EVENT, {
      detail: { clinicId, userId, status },
    }),
  );
}

async function writeJsonFile(
  handle: PersistentFileHandle,
  data: string,
  handleKey: FileHandleKey,
) {
  if (!(await validateFileHandle(handle, handleKey))) {
    throw new PersistentFileHandleMissingError();
  }

  let writable: FileSystemWritableFileStream | undefined;
  try {
    writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    await clearFileHandleRelinkRequired(handleKey);
  } catch (error) {
    try {
      await writable?.abort();
    } catch (abortError) {
      console.error("Unable to abort the persistent JSON file write.", abortError);
    }
    if (isInvalidFileHandleError(error)) {
      await deleteFileHandle(handleKey);
      await markFileHandleRelinkRequired(handleKey);
      throw new PersistentFileHandleMissingError();
    }
    throw error;
  }
}

function clearCachedFileHandle(key: string, clinicId: string, userId: string) {
  activeHandles.delete(key);
  storedHandles.delete(key);
  notifyFileChange(clinicId, userId, "missing");
}

export function supportsPersistentJsonFiles() {
  return (
    typeof window !== "undefined" &&
    typeof (window as FilePickerWindow).showSaveFilePicker === "function"
  );
}

export function subscribePersistentJsonFileChanges(
  listener: (event: PersistentJsonFileEvent) => void,
) {
  if (typeof window === "undefined") return () => {};
  const handleChange = (event: Event) => {
    listener((event as CustomEvent<PersistentJsonFileEvent>).detail);
  };
  window.addEventListener(CHANGE_EVENT, handleChange);
  return () => window.removeEventListener(CHANGE_EVENT, handleChange);
}

export function getLinkedJsonFileName(clinicId: string, userId: string) {
  const key = getScopeKey(clinicId, userId);
  return activeHandles.get(key)?.name ?? storedHandles.get(key)?.name ?? "";
}

export async function restoreJsonPermission(
  clinicId: string,
  userId: string,
): Promise<JsonPermissionStatus> {
  if (!supportsPersistentJsonFiles()) return "missing";

  const key = getScopeKey(clinicId, userId);
  const handleKey = getHandleKey(clinicId, userId);
  const handle = await getFileHandle(handleKey);
  if (!handle) {
    if (await isFileHandleRelinkRequired(handleKey)) {
      notifyFileChange(clinicId, userId, "missing");
    }
    return "missing";
  }

  storedHandles.set(key, handle);
  let permission: PermissionState;
  try {
    permission =
      (await handle.queryPermission?.({ mode: "readwrite" })) ?? "prompt";
  } catch (error) {
    if (!isInvalidFileHandleError(error)) throw error;
    await validateFileHandle(handle, getHandleKey(clinicId, userId));
    clearCachedFileHandle(key, clinicId, userId);
    return "missing";
  }
  if (permission === "granted") {
    const isValid = await validateFileHandle(
      handle,
      getHandleKey(clinicId, userId),
    );
    if (!isValid) {
      clearCachedFileHandle(key, clinicId, userId);
      return "missing";
    }
    activeHandles.set(key, handle);
  } else {
    activeHandles.delete(key);
  }
  return permission;
}

export async function resumePermission(
  clinicId: string,
  userId: string,
): Promise<JsonPermissionStatus> {
  const key = getScopeKey(clinicId, userId);
  let handle = storedHandles.get(key);
  if (!handle) {
    const handleKey = getHandleKey(clinicId, userId);
    const storedHandle = await getFileHandle(handleKey);
    if (!storedHandle) {
      if (await isFileHandleRelinkRequired(handleKey)) {
        notifyFileChange(clinicId, userId, "missing");
      }
      return "missing";
    }
    handle = storedHandle;
    storedHandles.set(key, handle);
  }

  if (!handle.requestPermission) {
    throw new Error("This browser cannot request file access permission.");
  }

  let permission: PermissionState;
  try {
    permission = await handle.requestPermission({ mode: "readwrite" });
  } catch (error) {
    if (!isInvalidFileHandleError(error)) throw error;
    await validateFileHandle(handle, getHandleKey(clinicId, userId));
    clearCachedFileHandle(key, clinicId, userId);
    return "missing";
  }
  if (permission === "granted") {
    const isValid = await validateFileHandle(
      handle,
      getHandleKey(clinicId, userId),
    );
    if (!isValid) {
      clearCachedFileHandle(key, clinicId, userId);
      return "missing";
    }
    activeHandles.set(key, handle);
    notifyFileChange(clinicId, userId, "resumed");
  } else {
    activeHandles.delete(key);
    notifyFileChange(
      clinicId,
      userId,
      permission === "denied" ? "permission-denied" : "permission-prompt",
    );
  }
  return permission;
}

export function downloadJsonFile(
  data: string,
  fileName = "clinic-backup.json",
) {
  if (typeof window === "undefined") {
    throw new Error("JSON backups can only be downloaded in a browser.");
  }

  const url = URL.createObjectURL(new Blob([data], { type: JSON_MIME_TYPE }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function pickAndSaveJsonFile(
  data: string | (() => Promise<string>),
  clinicId: string,
  userId: string,
  fileName = "clinic-backup.json",
) {
  if (typeof window === "undefined") {
    throw new Error("JSON backups can only be saved in a browser.");
  }

  const picker = (window as FilePickerWindow).showSaveFilePicker;
  if (typeof picker !== "function") {
    const content = typeof data === "string" ? data : await data();
    downloadJsonFile(content, fileName);
    return { supported: false, fileName };
  }

  const handlePromise = picker.call(window, {
    suggestedName: fileName,
    types: [
      {
        description: "JSON backup",
        accept: { "application/json": [".json"] },
      },
    ],
    excludeAcceptAllOption: true,
  });

  const handle = await handlePromise;
  const content = typeof data === "string" ? data : await data();
  await saveFileHandle(getHandleKey(clinicId, userId), handle);
  const key = getScopeKey(clinicId, userId);
  try {
    await writeJsonFile(handle, content, getHandleKey(clinicId, userId));
  } catch (error) {
    if (isPersistentFileHandleMissingError(error)) {
      clearCachedFileHandle(key, clinicId, userId);
    }
    throw error;
  }

  activeHandles.set(key, handle);
  storedHandles.set(key, handle);
  notifyFileChange(clinicId, userId, "linked");
  return { supported: true, fileName: handle.name };
}

export async function updatePersistentJsonFile(
  data: string,
  clinicId: string,
  userId: string,
) {
  const key = getScopeKey(clinicId, userId);
  const handle = activeHandles.get(key);
  if (!handle) return false;

  const previousWrite = writeQueues.get(key);
  const nextWrite = (previousWrite ?? Promise.resolve())
    .catch(() => {})
    .then(() =>
      writeJsonFile(handle, data, getHandleKey(clinicId, userId)),
    );
  writeQueues.set(key, nextWrite);

  try {
    await nextWrite;
    notifyFileChange(clinicId, userId, "updated");
    return true;
  } catch (error) {
    if (isPersistentFileHandleMissingError(error)) {
      clearCachedFileHandle(key, clinicId, userId);
    } else {
      notifyFileChange(clinicId, userId, "error");
    }
    throw error;
  } finally {
    if (writeQueues.get(key) === nextWrite) writeQueues.delete(key);
  }
}

export async function unlinkJsonFile(clinicId: string, userId: string) {
  const key = getScopeKey(clinicId, userId);
  await deleteFileHandle(getHandleKey(clinicId, userId));
  await clearFileHandleRelinkRequired(getHandleKey(clinicId, userId));
  const wasLinked = activeHandles.has(key) || storedHandles.has(key);
  activeHandles.delete(key);
  storedHandles.delete(key);
  if (wasLinked) notifyFileChange(clinicId, userId, "unlinked");
  return wasLinked;
}
