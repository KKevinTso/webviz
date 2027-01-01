// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type StoredExtension = {|
  id: string,
  name: string,
  publisher: string,
  version: string,
  description: string,
  sourceCode: string,
  installedAt: number,
|};

const DB_NAME = "webviz-local-extensions";
const STORE = "extensions";
const memoryStore: Map<string, StoredExtension> = new Map();

function openDb(): Promise<?IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch (_error) {
      resolve(null);
    }
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadStoredExtensions(): Promise<StoredExtension[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryStore.values());
  }
  try {
    const tx = db.transaction(STORE, "readonly");
    const rows = await requestToPromise(tx.objectStore(STORE).getAll());
    return rows || [];
  } catch (_error) {
    return Array.from(memoryStore.values());
  }
}

export async function saveStoredExtension(extension: StoredExtension): Promise<void> {
  memoryStore.set(extension.id, extension);
  const db = await openDb();
  if (!db) {
    return;
  }
  const tx = db.transaction(STORE, "readwrite");
  await requestToPromise(tx.objectStore(STORE).put(extension));
}

export async function deleteStoredExtension(id: string): Promise<void> {
  memoryStore.delete(id);
  const db = await openDb();
  if (!db) {
    return;
  }
  const tx = db.transaction(STORE, "readwrite");
  await requestToPromise(tx.objectStore(STORE).delete(id));
}
