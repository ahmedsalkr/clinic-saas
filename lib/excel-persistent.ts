import * as XLSX from "xlsx";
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

const EXCEL_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CHANGE_EVENT = "persistent-excel-file-change";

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

export type PersistentExcelPermissionStatus =
  | "granted"
  | "prompt"
  | "denied"
  | "missing";

export interface PersistentExcelFileEvent {
  fileName: string;
  scopeKey: string;
  status:
    | "linked"
    | "unlinked"
    | "updated"
    | "error"
    | "missing"
    | "permission-prompt"
    | "permission-denied"
    | "resumed";
}

const fileHandles = new Map<string, PersistentFileHandle>();
const storedFileHandles = new Map<string, PersistentFileHandle>();
let mostRecentFileKey: string | null = null;

function getFileKey(fileName: string, scopeKey: string) {
  return `${scopeKey}\u0000${fileName}`;
}

function getFileHandleKey(fileName: string, scopeKey: string): FileHandleKey {
  const separator = scopeKey.indexOf(":");
  const clinicId =
    separator === -1 ? scopeKey : scopeKey.slice(0, separator);
  const userId =
    separator === -1 ? "default" : scopeKey.slice(separator + 1);
  const dataset = fileName.replace(/\.xlsx$/i, "");
  return { clinicId, userId, dataset };
}

function createWorkbook(data: readonly object[]) {
  const rows = data.map((record) =>
    Object.fromEntries(
      Object.entries(record).map(([key, value]) => [
        key,
        value !== null && typeof value === "object"
          ? JSON.stringify(value)
          : value,
      ]),
    ),
  );
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(rows),
    "Data",
  );
  return workbook;
}

function createWorkbookBlob(data: readonly object[]) {
  const workbook = createWorkbook(data);
  const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([bytes], { type: EXCEL_MIME_TYPE });
}

async function writeWorkbook(
  handle: PersistentFileHandle,
  data: readonly object[],
  handleKey: FileHandleKey,
) {
  if (!(await validateFileHandle(handle, handleKey))) {
    throw new PersistentFileHandleMissingError();
  }

  let writable: FileSystemWritableFileStream | undefined;
  try {
    writable = await handle.createWritable();
    await writable.write(createWorkbookBlob(data));
    await writable.close();
    await clearFileHandleRelinkRequired(handleKey);
  } catch (error) {
    try {
      await writable?.abort();
    } catch (abortError) {
      console.error("Unable to abort the persistent Excel file write.", abortError);
    }
    if (isInvalidFileHandleError(error)) {
      await deleteFileHandle(handleKey);
      await markFileHandleRelinkRequired(handleKey);
      throw new PersistentFileHandleMissingError();
    }
    throw error;
  }
}

function notifyFileChange(
  fileName: string,
  scopeKey: string,
  status: PersistentExcelFileEvent["status"],
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<PersistentExcelFileEvent>(CHANGE_EVENT, {
      detail: { fileName, scopeKey, status },
    }),
  );
}

function clearCachedFileHandle(key: string, fileName: string, scopeKey: string) {
  fileHandles.delete(key);
  storedFileHandles.delete(key);
  if (mostRecentFileKey === key) mostRecentFileKey = null;
  notifyFileChange(fileName, scopeKey, "missing");
}

export function supportsPersistentExcelFiles() {
  return (
    typeof window !== "undefined" &&
    typeof (window as FilePickerWindow).showSaveFilePicker === "function"
  );
}

export function subscribePersistentExcelFileChanges(
  listener: (event: PersistentExcelFileEvent) => void,
) {
  if (typeof window === "undefined") return () => {};
  const handleChange = (event: Event) => {
    listener((event as CustomEvent<PersistentExcelFileEvent>).detail);
  };
  window.addEventListener(CHANGE_EVENT, handleChange);
  return () => window.removeEventListener(CHANGE_EVENT, handleChange);
}

export function isPersistentExcelFileActive(
  fileName: string,
  scopeKey: string,
) {
  return fileHandles.has(getFileKey(fileName, scopeKey));
}

export function getPersistentExcelFileName(
  fileName: string,
  scopeKey: string,
) {
  const key = getFileKey(fileName, scopeKey);
  return (
    fileHandles.get(key)?.name ?? storedFileHandles.get(key)?.name ?? ""
  );
}

export async function restorePersistentExcelFile(
  fileName: string,
  scopeKey: string,
): Promise<PersistentExcelPermissionStatus> {
  if (!supportsPersistentExcelFiles()) return "missing";

  const key = getFileKey(fileName, scopeKey);
  const handleKey = getFileHandleKey(fileName, scopeKey);
  const handle = await getFileHandle(handleKey);
  if (!handle) {
    if (await isFileHandleRelinkRequired(handleKey)) {
      notifyFileChange(fileName, scopeKey, "missing");
    }
    return "missing";
  }

  const persistentHandle = handle;
  storedFileHandles.set(key, persistentHandle);
  let permission: PermissionState;
  try {
    permission =
      (await persistentHandle.queryPermission?.({ mode: "readwrite" })) ??
      "prompt";
  } catch (error) {
    if (!isInvalidFileHandleError(error)) throw error;
    await validateFileHandle(
      persistentHandle,
      getFileHandleKey(fileName, scopeKey),
    );
    clearCachedFileHandle(key, fileName, scopeKey);
    return "missing";
  }

  if (permission === "granted") {
    const isValid = await validateFileHandle(
      persistentHandle,
      getFileHandleKey(fileName, scopeKey),
    );
    if (!isValid) {
      clearCachedFileHandle(key, fileName, scopeKey);
      return "missing";
    }
    fileHandles.set(key, persistentHandle);
    mostRecentFileKey = key;
  } else {
    fileHandles.delete(key);
  }

  return permission;
}

export async function resumePersistentExcelFile(
  fileName: string,
  scopeKey: string,
): Promise<PersistentExcelPermissionStatus> {
  const key = getFileKey(fileName, scopeKey);
  let handle = storedFileHandles.get(key);
  if (!handle) {
    const handleKey = getFileHandleKey(fileName, scopeKey);
    const storedHandle = await getFileHandle(handleKey);
    if (!storedHandle) {
      if (await isFileHandleRelinkRequired(handleKey)) {
        notifyFileChange(fileName, scopeKey, "missing");
      }
      return "missing";
    }
    handle = storedHandle;
    storedFileHandles.set(key, handle);
  }

  if (!handle.requestPermission) {
    throw new Error("This browser cannot request file access permission.");
  }

  let permission: PermissionState;
  try {
    permission = await handle.requestPermission({ mode: "readwrite" });
  } catch (error) {
    if (!isInvalidFileHandleError(error)) throw error;
    await validateFileHandle(handle, getFileHandleKey(fileName, scopeKey));
    clearCachedFileHandle(key, fileName, scopeKey);
    return "missing";
  }
  if (permission === "granted") {
    const isValid = await validateFileHandle(
      handle,
      getFileHandleKey(fileName, scopeKey),
    );
    if (!isValid) {
      clearCachedFileHandle(key, fileName, scopeKey);
      return "missing";
    }
    fileHandles.set(key, handle);
    mostRecentFileKey = key;
    notifyFileChange(fileName, scopeKey, "resumed");
  } else {
    fileHandles.delete(key);
    notifyFileChange(
      fileName,
      scopeKey,
      permission === "denied" ? "permission-denied" : "permission-prompt",
    );
  }

  return permission;
}

export function downloadExcelFile(
  data: readonly object[],
  fileName: string,
) {
  XLSX.writeFile(createWorkbook(data), fileName);
}

export async function pickAndSaveExcelFile(
  data: readonly object[],
  fileName: string,
  scopeKey = "default",
) {
  if (typeof window === "undefined") {
    throw new Error("Excel files can only be saved in a browser.");
  }

  const picker = (window as FilePickerWindow).showSaveFilePicker;
  if (typeof picker !== "function") {
    downloadExcelFile(data, fileName);
    return { supported: false, fileName };
  }

  const handle = await picker.call(window, {
    suggestedName: fileName,
    types: [
      {
        description: "Excel workbook",
        accept: { [EXCEL_MIME_TYPE]: [".xlsx"] },
      },
    ],
    excludeAcceptAllOption: true,
  });
  await saveFileHandle(getFileHandleKey(fileName, scopeKey), handle);
  const key = getFileKey(fileName, scopeKey);
  const handleKey = getFileHandleKey(fileName, scopeKey);
  try {
    await writeWorkbook(handle, data, handleKey);
  } catch (error) {
    if (isPersistentFileHandleMissingError(error)) {
      clearCachedFileHandle(key, fileName, scopeKey);
    }
    throw error;
  }

  fileHandles.set(key, handle);
  storedFileHandles.set(key, handle);
  mostRecentFileKey = key;
  notifyFileChange(fileName, scopeKey, "linked");
  return { supported: true, fileName: handle.name };
}

export async function updatePersistentExcelFile(
  data: readonly object[],
  fileName?: string,
  scopeKey = "default",
) {
  const key =
    fileName === undefined ? mostRecentFileKey : getFileKey(fileName, scopeKey);
  const handle = key ? fileHandles.get(key) : undefined;
  if (!key || !handle) {
    downloadExcelFile(data, fileName ?? "data.xlsx");
    return false;
  }

  try {
    const [activeScope, activeName] = key.split("\u0000");
    if (!activeName || !activeScope) {
      throw new Error("The persistent Excel file scope is invalid.");
    }
    await writeWorkbook(
      handle,
      data,
      getFileHandleKey(activeName, activeScope),
    );
    notifyFileChange(activeName, activeScope, "updated");
    return true;
  } catch (error) {
    const [activeScope, activeName] = key.split("\u0000");
    if (activeName && activeScope) {
      if (isPersistentFileHandleMissingError(error)) {
        clearCachedFileHandle(key, activeName, activeScope);
      } else {
        notifyFileChange(activeName, activeScope, "error");
      }
    }
    throw error;
  }
}

export async function unlinkPersistentExcelFile(
  fileName: string,
  scopeKey: string,
) {
  const key = getFileKey(fileName, scopeKey);
  const handleKey = getFileHandleKey(fileName, scopeKey);
  await deleteFileHandle(handleKey);
  await clearFileHandleRelinkRequired(handleKey);
  const wasLinked = fileHandles.delete(key) || storedFileHandles.has(key);
  storedFileHandles.delete(key);
  if (mostRecentFileKey === key) mostRecentFileKey = null;
  if (wasLinked) notifyFileChange(fileName, scopeKey, "unlinked");
  return wasLinked;
}
