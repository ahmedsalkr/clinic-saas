const BACKUP_FORMAT = "clinic-local-backup";
const BACKUP_VERSION = 1;
export const MAX_CLINIC_BACKUP_SIZE = 100 * 1024 * 1024;
const clinicCollections = ["patients", "doctors", "expenses"] as const;
const clinicServiceTypes = ["service", "lab", "supply"] as const;

type JsonRecord = Record<string, unknown>;
type JsonKey = string | number | JsonKey[];

interface ClinicStorageEntry {
  key: string;
  value: string;
}

interface ClinicIndexSchema {
  name: string;
  keyPath: string | string[];
  unique: boolean;
  multiEntry: boolean;
}

interface ClinicObjectStoreSchema {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: ClinicIndexSchema[];
  entries: Array<{ key?: JsonKey; value: JsonRecord }>;
}

interface ClinicDatabaseBackup {
  name: string;
  version: number;
  stores: ClinicObjectStoreSchema[];
}

interface ClinicBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  clinicId: string;
  exportedAt: string;
  localStorage: ClinicStorageEntry[];
  indexedDB: ClinicDatabaseBackup[];
  indexedDbEnumerationAvailable: boolean;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isClinicId(value: unknown, clinicId: string) {
  return isRecord(value) && value.clinic_id === clinicId;
}

function isClinicStorageKey(key: string, clinicId: string) {
  const prefix = `clinic:${clinicId}:`;
  if (
    key === `${prefix}sync:outbox` ||
    key === `${prefix}sync:legacy-migration` ||
    key === `${prefix}services` ||
    key === `${prefix}pending-services` ||
    key === `${prefix}admin-users`
  ) {
    return true;
  }

  return clinicCollections.some(
    (collection) => key === `${prefix}records:${collection}`,
  );
}

function validateRecordArray(value: unknown, key: string, clinicId: string) {
  if (
    !Array.isArray(value) ||
    value.some(
      (record) =>
        !isRecord(record) ||
        (typeof record.clinic_id === "string" &&
          record.clinic_id !== clinicId),
    )
  ) {
    throw new Error(`Backup data for ${key} is invalid or belongs to another clinic.`);
  }
}

function validateService(value: unknown, clinicId: string) {
  return (
    isRecord(value) &&
    value.clinic_id === clinicId &&
    typeof value.id === "string" &&
    clinicServiceTypes.includes(value.type as (typeof clinicServiceTypes)[number]) &&
    typeof value.name === "string" &&
    typeof value.default_price === "number" &&
    Number.isFinite(value.default_price) &&
    value.default_price >= 0
  );
}

function validateClinicStorageValue(
  key: string,
  rawValue: string,
  clinicId: string,
) {
  const prefix = `clinic:${clinicId}:`;
  if (key === `${prefix}sync:legacy-migration`) {
    if (rawValue !== "pending" && rawValue !== "complete") {
      throw new Error("The clinic migration marker is invalid.");
    }
    return;
  }

  let value: unknown;
  try {
    value = JSON.parse(rawValue);
  } catch {
    throw new Error(`Backup data for ${key} is not valid JSON.`);
  }

  if (key.startsWith(`${prefix}records:`)) {
    validateRecordArray(value, key, clinicId);
    return;
  }
  if (key === `${prefix}services`) {
    if (!Array.isArray(value) || value.some((service) => !validateService(service, clinicId))) {
      throw new Error("The clinic service backup is invalid.");
    }
    return;
  }
  if (key === `${prefix}pending-services`) {
    if (
      !Array.isArray(value) ||
      value.some((change) => {
        if (!isRecord(change)) return true;
        if (
          "operation" in change &&
          change.operation !== "upsert" &&
          change.operation !== "delete"
        ) {
          return true;
        }
        if (change.operation === "delete") {
          return (
            typeof change.id !== "string" ||
            !clinicServiceTypes.includes(
              change.type as (typeof clinicServiceTypes)[number],
            ) ||
            typeof change.name !== "string"
          );
        }
        const service =
          change.operation === "upsert" ? change.service : change;
        return (
          !isRecord(service) ||
          !clinicServiceTypes.includes(
            service.type as (typeof clinicServiceTypes)[number],
          ) ||
          typeof service.name !== "string" ||
          typeof service.default_price !== "number" ||
          !Number.isFinite(service.default_price) ||
          service.default_price < 0 ||
          ("id" in service && typeof service.id !== "string")
        );
      })
    ) {
      throw new Error("The pending service backup is invalid.");
    }
    return;
  }
  if (key === `${prefix}sync:outbox`) {
    if (
      !Array.isArray(value) ||
      value.some(
        (change) =>
          !isRecord(change) ||
          !clinicCollections.includes(
            change.collection as (typeof clinicCollections)[number],
          ) ||
          typeof change.recordId !== "string" ||
          typeof change.updatedAt !== "number" ||
          !Number.isFinite(change.updatedAt) ||
          typeof change.deleted !== "boolean" ||
          (change.deleted
            ? change.payload !== null
            : !isRecord(change.payload) ||
              change.payload.id !== change.recordId ||
              (typeof change.payload.clinic_id === "string" &&
                change.payload.clinic_id !== clinicId)),
      )
    ) {
      throw new Error("The pending record backup is invalid.");
    }
    return;
  }
  if (key === `${prefix}admin-users`) {
    if (
      !Array.isArray(value) ||
      value.some(
        (user) =>
          !isRecord(user) ||
          typeof user.id !== "string" ||
          typeof user.username !== "string" ||
          typeof user.fullName !== "string" ||
          (user.role !== "admin" && user.role !== "employee") ||
          typeof user.active !== "boolean",
      )
    ) {
      throw new Error("The cached user backup is invalid.");
    }
    return;
  }

  throw new Error(`Backup key ${key} is not allowed.`);
}

function isJsonKey(value: unknown): value is JsonKey {
  if (typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return Array.isArray(value) && value.every(isJsonKey);
}

function hasKeyPathValue(value: JsonRecord, keyPath: string | string[]) {
  const paths = Array.isArray(keyPath) ? keyPath : [keyPath];
  return paths.every((path) => {
    let current: unknown = value;
    for (const part of path.split(".")) {
      if (!isRecord(current) || !(part in current)) return false;
      current = current[part];
    }
    return isJsonKey(current);
  });
}

function canStoreInlineValue(
  value: JsonRecord,
  keyPath: string | string[],
  autoIncrement: boolean,
) {
  if (Array.isArray(keyPath)) return hasKeyPathValue(value, keyPath);

  let current: unknown = value;
  for (const part of keyPath.split(".")) {
    if (!isRecord(current) || !(part in current)) return autoIncrement;
    current = current[part];
  }
  return isJsonKey(current);
}

function parseKeyPath(value: IDBObjectStore["keyPath"] | IDBIndex["keyPath"]) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((part) => typeof part === "string")) {
    return [...value];
  }
  if (value === null) return null;
  throw new Error("An IndexedDB key path cannot be included in the backup.");
}

function serializeRecord(value: unknown): JsonRecord {
  if (!isRecord(value) || typeof value.clinic_id !== "string") {
    throw new Error("An IndexedDB record is not clinic-scoped.");
  }
  const serialized = JSON.stringify(value);
  if (!serialized) throw new Error("An IndexedDB record could not be serialized.");
  const parsed: unknown = JSON.parse(serialized);
  if (!isRecord(parsed)) throw new Error("An IndexedDB record is invalid.");
  return parsed;
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("An IndexedDB request failed."));
  });
}

function transactionComplete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("An IndexedDB transaction failed."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("An IndexedDB transaction was aborted."));
  });
}

function listIndexedDbDatabases():
  | Promise<Array<{ name: string; version: number }>>
  | null {
  const listDatabases = Reflect.get(indexedDB, "databases");
  if (typeof listDatabases !== "function") return null;
  return Promise.resolve(listDatabases.call(indexedDB)).then((result: unknown) => {
    if (!Array.isArray(result)) {
      throw new Error("The browser returned an invalid IndexedDB database list.");
    }
    return result.flatMap((item): Array<{ name: string; version: number }> => {
      if (
        !isRecord(item) ||
        typeof item.name !== "string" ||
        typeof item.version !== "number"
      ) {
        return [];
      }
      return [{ name: item.name, version: item.version }];
    });
  });
}

function openDatabase(name: string, version?: number, schema?: ClinicObjectStoreSchema[]) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = version === undefined
      ? indexedDB.open(name)
      : indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      if (!schema) return;
      const database = request.result;
      const transaction = request.transaction;
      if (!transaction) {
        request.onerror = () =>
          reject(new Error("Unable to initialize the IndexedDB backup."));
        return;
      }
      try {
        for (const storeSchema of schema) {
          const store = database.objectStoreNames.contains(storeSchema.name)
            ? transaction.objectStore(storeSchema.name)
            : database.createObjectStore(storeSchema.name, {
                keyPath: storeSchema.keyPath ?? undefined,
                autoIncrement: storeSchema.autoIncrement,
              });
          for (const index of storeSchema.indexes) {
            if (!store.indexNames.contains(index.name)) {
              store.createIndex(index.name, index.keyPath, {
                unique: index.unique,
                multiEntry: index.multiEntry,
              });
            }
          }
        }
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Unable to open an IndexedDB database."));
    request.onblocked = () =>
      reject(new Error("Close other app tabs before restoring this backup."));
  });
}

function objectStoreSchema(store: IDBObjectStore): ClinicObjectStoreSchema {
  return {
    name: store.name,
    keyPath: parseKeyPath(store.keyPath),
    autoIncrement: store.autoIncrement,
    indexes: Array.from(store.indexNames, (name) => {
      const index = store.index(name);
      const keyPath = parseKeyPath(index.keyPath);
      if (keyPath === null) throw new Error("An IndexedDB index has an invalid key path.");
      return {
        name: index.name,
        keyPath,
        unique: index.unique,
        multiEntry: index.multiEntry,
      };
    }),
    entries: [],
  };
}

async function exportClinicIndexedDb(clinicId: string) {
  const databaseInfos = listIndexedDbDatabases();
  if (!databaseInfos) {
    return { databases: [] as ClinicDatabaseBackup[], available: false };
  }

  const databases: ClinicDatabaseBackup[] = [];
  for (const info of await databaseInfos) {
    const database = await openDatabase(info.name);
    try {
      const stores: ClinicObjectStoreSchema[] = [];
      for (const storeName of Array.from(database.objectStoreNames)) {
        const transaction = database.transaction(storeName, "readonly");
        const done = transactionComplete(transaction);
        void done.catch(() => {});
        const store = transaction.objectStore(storeName);
        const schema = objectStoreSchema(store);
        const [values, keys] = await Promise.all([
          requestResult(store.getAll()),
          requestResult(store.getAllKeys()),
        ]);
        await done;

        schema.entries = values.flatMap((value, index) => {
          if (!isClinicId(value, clinicId)) return [];
          const entry = { value: serializeRecord(value) };
          if (schema.keyPath === null) {
            const key = keys[index];
            if (!isJsonKey(key)) {
              throw new Error("An IndexedDB record key cannot be included in the backup.");
            }
            return [{ ...entry, key }];
          }
          return [entry];
        });
        if (schema.entries.length > 0) stores.push(schema);
      }
      if (stores.length > 0) {
        databases.push({
          name: database.name,
          version: database.version,
          stores,
        });
      }
    } finally {
      database.close();
    }
  }

  return { databases, available: true };
}

export async function createClinicBackup(clinicId: string) {
  if (!clinicId || typeof window === "undefined") {
    throw new Error("Sign in to a clinic before exporting local data.");
  }

  const localStorageEntries: ClinicStorageEntry[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key || !isClinicStorageKey(key, clinicId)) continue;
    const value = localStorage.getItem(key);
    if (value === null) continue;
    validateClinicStorageValue(key, value, clinicId);
    localStorageEntries.push({ key, value });
  }

  const indexedDb = await exportClinicIndexedDb(clinicId);
  const backup: ClinicBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    clinicId,
    exportedAt: new Date().toISOString(),
    localStorage: localStorageEntries,
    indexedDB: indexedDb.databases,
    indexedDbEnumerationAvailable: indexedDb.available,
  };

  const content = JSON.stringify(backup, null, 2);
  if (new Blob([content]).size > MAX_CLINIC_BACKUP_SIZE) {
    throw new Error("The backup exceeds the 100 MB size limit.");
  }
  return {
    content,
    indexedDbEnumerationAvailable: indexedDb.available,
  };
}

function isKeyPath(value: unknown): value is string | string[] | null {
  return (
    value === null ||
    typeof value === "string" ||
    (Array.isArray(value) && value.every((part) => typeof part === "string"))
  );
}

function validateStoreSchema(value: unknown): value is ClinicObjectStoreSchema {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    value.name.length === 0 ||
    value.name.length > 128 ||
    !isKeyPath(value.keyPath) ||
    typeof value.autoIncrement !== "boolean" ||
    !Array.isArray(value.indexes) ||
    !Array.isArray(value.entries)
  ) {
    return false;
  }
  const keyPath = value.keyPath;
  const autoIncrement = value.autoIncrement;
  return (
    value.indexes.every(
      (index) =>
        isRecord(index) &&
        typeof index.name === "string" &&
        (typeof index.keyPath === "string" ||
          (Array.isArray(index.keyPath) &&
            index.keyPath.every((part) => typeof part === "string"))) &&
        typeof index.unique === "boolean" &&
        typeof index.multiEntry === "boolean",
    ) &&
    value.entries.every(
      (entry) =>
        isRecord(entry) &&
        isRecord(entry.value) &&
        (keyPath === null
          ? isJsonKey(entry.key)
          : entry.key === undefined &&
            canStoreInlineValue(
              entry.value,
              keyPath,
              autoIncrement,
            )),
    )
  );
}

function validateBackup(value: unknown, clinicId: string): ClinicBackup {
  if (
    !isRecord(value) ||
    value.format !== BACKUP_FORMAT ||
    value.version !== BACKUP_VERSION ||
    value.clinicId !== clinicId ||
    typeof value.exportedAt !== "string" ||
    !Array.isArray(value.localStorage) ||
    !Array.isArray(value.indexedDB) ||
    typeof value.indexedDbEnumerationAvailable !== "boolean"
  ) {
    throw new Error("This backup is invalid or belongs to another clinic.");
  }

  const seenKeys = new Set<string>();
  const localStorageEntries: ClinicStorageEntry[] = value.localStorage.map(
    (entry) => {
      if (
        !isRecord(entry) ||
        typeof entry.key !== "string" ||
        typeof entry.value !== "string" ||
        !isClinicStorageKey(entry.key, clinicId) ||
        seenKeys.has(entry.key)
      ) {
        throw new Error("The backup contains an invalid or duplicate local data key.");
      }
      seenKeys.add(entry.key);
      validateClinicStorageValue(entry.key, entry.value, clinicId);
      return { key: entry.key, value: entry.value };
    },
  );

  if (value.indexedDB.length > 20) {
    throw new Error("The backup contains too many IndexedDB databases.");
  }
  const seenDatabases = new Set<string>();
  const databases: ClinicDatabaseBackup[] = value.indexedDB.map((database) => {
    if (
      !isRecord(database) ||
      typeof database.name !== "string" ||
      database.name.length === 0 ||
      database.name.length > 128 ||
      seenDatabases.has(database.name) ||
      typeof database.version !== "number" ||
      !Number.isInteger(database.version) ||
      database.version < 1 ||
      database.version > 100000 ||
      !Array.isArray(database.stores) ||
      database.stores.length === 0 ||
      database.stores.length > 100 ||
      !database.stores.every(validateStoreSchema)
    ) {
      throw new Error("The backup contains an invalid IndexedDB database definition.");
    }
    seenDatabases.add(database.name);
    const storeNames = new Set<string>();
    for (const store of database.stores) {
      if (
        storeNames.has(store.name) ||
        store.indexes.length > 100 ||
        store.entries.some((entry) => entry.value.clinic_id !== clinicId)
      ) {
        throw new Error("The IndexedDB backup contains invalid or cross-clinic data.");
      }
      storeNames.add(store.name);
    }
    return {
      name: database.name,
      version: database.version,
      stores: database.stores,
    };
  });

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    clinicId,
    exportedAt: value.exportedAt,
    localStorage: localStorageEntries,
    indexedDB: databases,
    indexedDbEnumerationAvailable: value.indexedDbEnumerationAvailable,
  };
}

function storeSchemaMatches(
  store: IDBObjectStore,
  schema: ClinicObjectStoreSchema,
) {
  const keyPath = parseKeyPath(store.keyPath);
  return (
    JSON.stringify(keyPath) === JSON.stringify(schema.keyPath) &&
    store.autoIncrement === schema.autoIncrement
  );
}

async function openDatabaseForRestore(schema: ClinicDatabaseBackup) {
  let database = await openDatabase(schema.name);
  let needsUpgrade = false;
  try {
    for (const storeSchema of schema.stores) {
      if (!database.objectStoreNames.contains(storeSchema.name)) {
        needsUpgrade = true;
        continue;
      }
      const transaction = database.transaction(storeSchema.name, "readonly");
      const done = transactionComplete(transaction);
      void done.catch(() => {});
      const store = transaction.objectStore(storeSchema.name);
      if (!storeSchemaMatches(store, storeSchema)) {
        await done;
        throw new Error(`IndexedDB store ${storeSchema.name} has an incompatible schema.`);
      }
      for (const indexSchema of storeSchema.indexes) {
        if (!store.indexNames.contains(indexSchema.name)) {
          needsUpgrade = true;
          continue;
        }
        const index = store.index(indexSchema.name);
        if (
          JSON.stringify(parseKeyPath(index.keyPath)) !==
            JSON.stringify(indexSchema.keyPath) ||
          index.unique !== indexSchema.unique ||
          index.multiEntry !== indexSchema.multiEntry
        ) {
          await done;
          throw new Error(`IndexedDB index ${indexSchema.name} has an incompatible schema.`);
        }
      }
      await done;
    }
    if (needsUpgrade) {
      const nextVersion = database.version + 1;
      database.close();
      database = await openDatabase(schema.name, nextVersion, schema.stores);
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

async function restoreIndexedDbDatabase(
  databaseBackup: ClinicDatabaseBackup,
  clinicId: string,
) {
  const database = await openDatabaseForRestore(databaseBackup);
  try {
    const keysToDelete = new Map<string, IDBValidKey[]>();
    for (const storeSchema of databaseBackup.stores) {
      const transaction = database.transaction(storeSchema.name, "readonly");
      const done = transactionComplete(transaction);
      void done.catch(() => {});
      const store = transaction.objectStore(storeSchema.name);
      const [values, keys] = await Promise.all([
        requestResult(store.getAll()),
        requestResult(store.getAllKeys()),
      ]);
      await done;
      keysToDelete.set(
        storeSchema.name,
        keys.filter((_, index) => isClinicId(values[index], clinicId)),
      );
    }

    const transaction = database.transaction(
      databaseBackup.stores.map((store) => store.name),
      "readwrite",
    );
    const done = transactionComplete(transaction);
    void done.catch(() => {});
    for (const storeSchema of databaseBackup.stores) {
      const store = transaction.objectStore(storeSchema.name);
      for (const key of keysToDelete.get(storeSchema.name) ?? []) {
        store.delete(key);
      }
      for (const entry of storeSchema.entries) {
        if (storeSchema.keyPath === null) {
          if (entry.key === undefined) {
            throw new Error("An IndexedDB backup entry is missing its record key.");
          }
          store.put(entry.value, entry.key as IDBValidKey);
        } else {
          store.put(entry.value);
        }
      }
    }
    await done;
  } finally {
    database.close();
  }
}

export async function restoreClinicBackup(content: string, clinicId: string) {
  if (!clinicId || typeof window === "undefined") {
    throw new Error("Sign in to a clinic before importing local data.");
  }
  if (new Blob([content]).size > MAX_CLINIC_BACKUP_SIZE) {
    throw new Error("The backup file exceeds the 100 MB size limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }
  const backup = validateBackup(parsed, clinicId);

  for (const database of backup.indexedDB) {
    await restoreIndexedDbDatabase(database, clinicId);
  }

  const importedKeys = new Set(backup.localStorage.map((entry) => entry.key));
  const currentKeys: string[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key && isClinicStorageKey(key, clinicId)) currentKeys.push(key);
  }
  const previousValues = new Map(
    currentKeys.map((key) => [key, localStorage.getItem(key) ?? ""]),
  );
  try {
    for (const key of currentKeys) {
      if (!importedKeys.has(key)) localStorage.removeItem(key);
    }
    for (const entry of backup.localStorage) {
      localStorage.setItem(entry.key, entry.value);
    }
  } catch (error) {
    for (const key of currentKeys) localStorage.removeItem(key);
    for (const entry of backup.localStorage) {
      if (!previousValues.has(entry.key)) localStorage.removeItem(entry.key);
    }
    for (const [key, value] of previousValues) {
      localStorage.setItem(key, value);
    }
    throw error;
  }

  window.dispatchEvent(new Event("clinic-data-updated"));
  window.dispatchEvent(new Event("clinic-sync-needed"));
}

export async function requestPersistentStorage() {
  if (typeof navigator === "undefined") return;
  if (!navigator.storage) {
    console.info("Persistent browser storage is not supported.");
    return;
  }

  try {
    const storageManager = navigator.storage;
    if (
      typeof storageManager.persist !== "function" ||
      typeof storageManager.persisted !== "function"
    ) {
      console.info("Persistent browser storage is not supported.");
      return;
    }

    const alreadyPersistent = await storageManager.persisted();
    const persistent = alreadyPersistent || (await storageManager.persist());
    console.info(
      persistent
        ? "Persistent browser storage is enabled."
        : "Persistent browser storage was not granted.",
    );
  } catch (error) {
    console.warn("Unable to request persistent browser storage.", error);
  }
}
