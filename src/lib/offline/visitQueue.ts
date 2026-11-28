// Device-side queue of visit events (Fase 13), in IndexedDB so it survives a
// reload or the app being closed while offline. Browser-only; the ordering and
// reconciliation rules live in the pure module (@/lib/fieldService/visit).

import type { VisitEvent } from "@/lib/fieldService";

const DB_NAME = "pool-mind-offline";
const STORE = "visit-events";

type Stored = VisitEvent & { seq: number };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("visitId", "visitId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

let counter = 0;

export async function enqueueVisitEvent(event: VisitEvent): Promise<void> {
  // seq keeps insertion order even when two events share a millisecond
  const stored: Stored = { ...event, seq: Date.now() * 1000 + (counter++ % 1000) };
  await tx("readwrite", (s) => s.put(stored));
}

export async function getQueuedVisitEvents(visitId: string): Promise<VisitEvent[]> {
  const rows = (await tx<Stored[]>("readonly", (s) => s.index("visitId").getAll(visitId))) ?? [];
  return rows.sort((a, b) => a.seq - b.seq).map((row) => {
    const event: Partial<Stored> = { ...row };
    delete event.seq;
    return event as VisitEvent;
  });
}

export async function removeVisitEvents(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx("readwrite", (s) => {
    for (const id of ids) s.delete(id);
  });
}

export function isQueueSupported(): boolean {
  return typeof indexedDB !== "undefined";
}
