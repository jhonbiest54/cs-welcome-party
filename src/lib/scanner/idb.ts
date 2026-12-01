export interface ManifestItem {
  tokenSha256: string;
  regId: string;
  name: string;
  cnic?: string | null;
  program: string;
  semester: number;
  section: string;
  checkedIn: boolean;
  checkedInAt: string | null;
}

export interface PendingScanItem {
  clientScanId: string;
  passHash: string;
  mode: "CHECKIN" | "INSPECT";
  scannedAt: string;
}

const DB_NAME = "awkum-gate-scanner-db";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("manifest")) {
        db.createObjectStore("manifest", { keyPath: "tokenSha256" });
      }
      if (!db.objectStoreNames.contains("pending_scans")) {
        db.createObjectStore("pending_scans", { keyPath: "clientScanId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function sha256HexClient(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getManifestCount(): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("manifest", "readonly");
    const req = tx.objectStore("manifest").count();
    req.onsuccess = () => resolve(req.result ?? 0);
    req.onerror = () => reject(req.error);
  });
}

export async function saveManifest(items: ManifestItem[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("manifest", "readwrite");
    const store = tx.objectStore("manifest");
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function lookupManifestByPassHash(
  passHash: string
): Promise<ManifestItem | null> {
  const tokenSha256 = await sha256HexClient(passHash.trim().toLowerCase());
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("manifest", "readonly");
    const req = tx.objectStore("manifest").get(tokenSha256);
    req.onsuccess = () => resolve((req.result as ManifestItem) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function lookupManifestByRegId(
  regId: string
): Promise<ManifestItem | null> {
  const clean = regId.trim().toUpperCase();
  const digitsOnly = regId.replace(/\D/g, "");
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("manifest", "readonly");
    const req = tx.objectStore("manifest").getAll();
    req.onsuccess = () => {
      const items = (req.result as ManifestItem[]) ?? [];
      resolve(
        items.find((it) => {
          if (
            it.regId.toUpperCase() === clean ||
            (/^\d{4,6}$/.test(clean) && it.regId.toUpperCase().endsWith(`-${clean}`))
          ) {
            return true;
          }
          if (digitsOnly.length === 13 && it.cnic) {
            return it.cnic.replace(/\D/g, "") === digitsOnly;
          }
          return false;
        }) ?? null
      );
    };
    req.onerror = () => reject(req.error);
  });
}

export async function markManifestCheckedIn(
  tokenSha256: string,
  scannedAt: string
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("manifest", "readwrite");
    const store = tx.objectStore("manifest");
    const getReq = store.get(tokenSha256);
    getReq.onsuccess = () => {
      const existing = getReq.result as ManifestItem | undefined;
      if (existing) {
        existing.checkedIn = true;
        existing.checkedInAt = scannedAt;
        store.put(existing);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function queuePendingScan(item: PendingScanItem): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("pending_scans", "readwrite");
    tx.objectStore("pending_scans").put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listPendingScans(): Promise<PendingScanItem[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("pending_scans", "readonly");
    const req = tx.objectStore("pending_scans").getAll();
    req.onsuccess = () => resolve((req.result as PendingScanItem[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function removePendingScans(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("pending_scans", "readwrite");
    const store = tx.objectStore("pending_scans");
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
