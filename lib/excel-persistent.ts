import * as XLSX from "xlsx";

const EXCEL_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CHANGE_EVENT = "persistent-excel-file-change";

interface WritableFile {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort?: () => Promise<void>;
}

interface PersistentFileHandle {
  name: string;
  createWritable(): Promise<WritableFile>;
}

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

export interface PersistentExcelFileEvent {
  fileName: string;
  scopeKey: string;
  status: "linked" | "unlinked" | "updated" | "error";
}

const fileHandles = new Map<string, PersistentFileHandle>();
let mostRecentFileKey: string | null = null;

function getFileKey(fileName: string, scopeKey: string) {
  return `${scopeKey}\u0000${fileName}`;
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
) {
  const writable = await handle.createWritable();
  try {
    await writable.write(createWorkbookBlob(data));
    await writable.close();
  } catch (error) {
    await writable.abort?.();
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
  return fileHandles.get(getFileKey(fileName, scopeKey))?.name ?? "";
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
  await writeWorkbook(handle, data);

  const key = getFileKey(fileName, scopeKey);
  fileHandles.set(key, handle);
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
    await writeWorkbook(handle, data);
    const [activeScope, activeName] = key.split("\u0000");
    if (activeName && activeScope) {
      notifyFileChange(activeName, activeScope, "updated");
    }
    return true;
  } catch (error) {
    const [activeScope, activeName] = key.split("\u0000");
    if (activeName && activeScope) {
      notifyFileChange(activeName, activeScope, "error");
    }
    throw error;
  }
}

export function unlinkPersistentExcelFile(
  fileName: string,
  scopeKey: string,
) {
  const key = getFileKey(fileName, scopeKey);
  const wasLinked = fileHandles.delete(key);
  if (mostRecentFileKey === key) mostRecentFileKey = null;
  if (wasLinked) notifyFileChange(fileName, scopeKey, "unlinked");
  return wasLinked;
}
