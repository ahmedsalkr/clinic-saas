export interface FileHandleKey {
  clinicId: string;
  userId: string;
  dataset: string;
}

export interface PersistentFileHandle extends FileSystemFileHandle {
  queryPermission?: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
  getFile: () => Promise<File>;
  requestPermission?: (
    descriptor: { mode: "readwrite" },
  ) => Promise<PermissionState>;
}

interface StoredFileHandle extends FileHandleKey {
  id: string;
  handle: PersistentFileHandle;
}

const DATABASE_NAME = "clinic-file-handles";
const DATABASE_VERSION = 2;
const STORE_NAME = "handles";
const RELINK_STORE_NAME = "relink-required";

function getRecordId({ clinicId, userId, dataset }: FileHandleKey) {
  return JSON.stringify([clinicId, userId, dataset]);
}

export class PersistentFileHandleMissingError extends Error {
  constructor() {
    super("The linked file is missing or access was revoked. Re-link the file.");
    this.name = "PersistentFileHandleMissingError";
  }
}

export function isPersistentFileHandleMissingError(error: unknown) {
  return error instanceof PersistentFileHandleMissingError;
}

export function isInvalidFileHandleError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const name = Reflect.get(error, "name");
  return name === "NotFoundError" || name === "NotAllowedError";
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available."));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
      if (!request.result.objectStoreNames.contains(RELINK_STORE_NAME)) {
        request.result.createObjectStore(RELINK_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onerror = () => {
      reject(request.error ?? new Error("Unable to open the file handle store."));
    };
    request.onblocked = () => {
      reject(new Error("The file handle store upgrade is blocked."));
    };
    request.onsuccess = () => resolve(request.result);
  });
}

function transactionCompletion(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => {
      reject(transaction.error ?? new Error("The file handle transaction failed."));
    };
    transaction.onabort = () => {
      reject(transaction.error ?? new Error("The file handle transaction was aborted."));
    };
  });
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      reject(request.error ?? new Error("The file handle request failed."));
    };
  });
}

export async function saveFileHandle(
  key: FileHandleKey,
  handle: PersistentFileHandle,
) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({
      ...key,
      id: getRecordId(key),
      handle,
    } satisfies StoredFileHandle);
    const completed = transactionCompletion(transaction);
    await completed;
  } finally {
    database.close();
  }
}

export async function getFileHandle(
  key: FileHandleKey,
): Promise<PersistentFileHandle | undefined> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const recordRequest = requestResult<StoredFileHandle | undefined>(
      transaction.objectStore(STORE_NAME).get(getRecordId(key)),
    );
    const completed = transactionCompletion(transaction);
    const [record] = await Promise.all([recordRequest, completed]);
    return record?.handle;
  } finally {
    database.close();
  }
}

export async function deleteFileHandle(key: FileHandleKey) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(getRecordId(key));
    const completed = transactionCompletion(transaction);
    await completed;
  } finally {
    database.close();
  }
}

export async function isFileHandleRelinkRequired(key: FileHandleKey) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(RELINK_STORE_NAME, "readonly");
    const markerRequest = requestResult<{ id: string } | undefined>(
      transaction.objectStore(RELINK_STORE_NAME).get(getRecordId(key)),
    );
    const completed = transactionCompletion(transaction);
    const [marker] = await Promise.all([markerRequest, completed]);
    return marker !== undefined;
  } finally {
    database.close();
  }
}

export async function markFileHandleRelinkRequired(key: FileHandleKey) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(RELINK_STORE_NAME, "readwrite");
    transaction.objectStore(RELINK_STORE_NAME).put({ id: getRecordId(key) });
    const completed = transactionCompletion(transaction);
    await completed;
  } finally {
    database.close();
  }
}

export async function clearFileHandleRelinkRequired(key: FileHandleKey) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(RELINK_STORE_NAME, "readwrite");
    transaction.objectStore(RELINK_STORE_NAME).delete(getRecordId(key));
    const completed = transactionCompletion(transaction);
    await completed;
  } finally {
    database.close();
  }
}

export async function validateFileHandle(
  handle: PersistentFileHandle,
  key: FileHandleKey,
): Promise<boolean> {
  try {
    await handle.getFile();
    const permission = await handle.queryPermission?.({ mode: "readwrite" });
    if (permission === "granted") return true;
  } catch (error) {
    if (!isInvalidFileHandleError(error)) throw error;
  }

  await deleteFileHandle(key);
  await markFileHandleRelinkRequired(key);
  return false;
}
