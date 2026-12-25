/**
 * What a till keeps in the browser: the products it can sell and the sales that the
 * server does not have yet. IndexedDB survives a restart of the computer.
 */
const DATABASE = "shoperp";
const VERSION = 1;
export type StoreName = "catalog" | "sales";

let opening: Promise<IDBDatabase> | null = null;

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("catalog", { keyPath: "id" });
      request.result.createObjectStore("sales", { keyPath: "ref" });
    };
    request.onsuccess = () => {
      // Another tab with a newer version of the app needs the old connection closed.
      request.result.onversionchange = () => {
        request.result.close();
        opening = null;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

/** Finishes when the data is really on the disk, not only when it was asked for. */
async function write(name: StoreName, change: (store: IDBObjectStore) => void) {
  const database = await open();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(name, "readwrite", { durability: "strict" });
    change(transaction.objectStore(name));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readRecord<T>(name: StoreName, key: string) {
  const database = await open();
  return settle<T | undefined>(database.transaction(name).objectStore(name).get(key));
}

export async function readAll<T>(name: StoreName) {
  const database = await open();
  return settle<T[]>(database.transaction(name).objectStore(name).getAll());
}

export const saveRecord = (name: StoreName, record: unknown) =>
  write(name, (store) => store.put(record));
export const deleteRecord = (name: StoreName, key: string) =>
  write(name, (store) => store.delete(key));
export const clearStore = (name: StoreName) => write(name, (store) => store.clear());
