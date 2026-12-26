// Recordings for the Practice page, kept in this browser (IndexedDB) and never uploaded: a song's mp3 stays on the device
// that added it. One recording per song, by the song's id. Next to it, what was found in it (where new sounds start, to
// find its beats from), so that is worked out once per recording.

const DB_NAME = "gruv-practice";
const RECORDINGS = "recordings";
const ANALYSES = "analyses";
/** An index of the recordings by owner: it reads the owners without the recordings themselves (megabytes each). */
const BY_OWNER = "owner";

export interface StoredRecording {
  trackId: string;
  name: string;
  type: string;
  size: number;
  data: ArrayBuffer;
  addedAt: number;
  /** The account whose song it is, so a song deleted on another device has its recording cleared here too (see tidyRecordings). */
  owner?: string;
}

/** What beats.ts found in a recording (its onset envelope), kept to find the beats again without going through it all. */
export interface StoredAnalysis {
  trackId: string;
  /** The addedAt of the recording it was made from: a recording added later has its own. */
  recording: number;
  /** ANALYSIS_VERSION when it was made: an older one is made again. */
  version: number;
  fps: number;
  start: number;
  all: Float32Array;
  low: Float32Array;
}

/** Largest file taken: a few minutes of audio becomes a lot of memory once it is decoded to play. */
export const MAX_RECORDING_BYTES = 40 * 1024 * 1024;

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser can't keep recordings."));
    const req = indexedDB.open(DB_NAME, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      const recordings = db.objectStoreNames.contains(RECORDINGS)
        ? req.transaction!.objectStore(RECORDINGS)
        : db.createObjectStore(RECORDINGS, { keyPath: "trackId" });
      if (!recordings.indexNames.contains(BY_OWNER)) recordings.createIndex(BY_OWNER, "owner");
      if (!db.objectStoreNames.contains(ANALYSES)) db.createObjectStore(ANALYSES, { keyPath: "trackId" });
    };
    req.onsuccess = () => {
      const db = req.result;
      // A newer version of the app in another tab needs it: let go, and open it again next time.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error("Couldn't open the recordings on this device."));
  });
  opening.catch(() => {
    opening = null; // try again next time
  });
  return opening;
}

function request<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        const req = run(tx);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error ?? req.error ?? new Error("Couldn't reach the recordings on this device."));
        tx.onabort = () => reject(tx.error ?? new Error("Couldn't save the recording on this device."));
      }),
  );
}

export async function getRecording(trackId: string): Promise<StoredRecording | null> {
  return (await request<StoredRecording | undefined>([RECORDINGS], "readonly", (tx) => tx.objectStore(RECORDINGS).get(trackId))) ?? null;
}

export async function putRecording(recording: StoredRecording): Promise<void> {
  await request([RECORDINGS], "readwrite", (tx) => tx.objectStore(RECORDINGS).put(recording));
  // Ask the browser not to clear these when the phone runs low on space (it may say no; then they can still be cleared).
  void navigator.storage?.persist?.().catch(() => false);
}

/** Remove a song's recording, and what was found in it. */
export async function deleteRecording(trackId: string): Promise<void> {
  await request([RECORDINGS, ANALYSES], "readwrite", (tx) => {
    tx.objectStore(ANALYSES).delete(trackId);
    return tx.objectStore(RECORDINGS).delete(trackId);
  });
}

export async function getAnalysis(trackId: string): Promise<StoredAnalysis | null> {
  return (await request<StoredAnalysis | undefined>([ANALYSES], "readonly", (tx) => tx.objectStore(ANALYSES).get(trackId))) ?? null;
}

export async function putAnalysis(analysis: StoredAnalysis): Promise<void> {
  await request([ANALYSES], "readwrite", (tx) => tx.objectStore(ANALYSES).put(analysis));
}

/**
 * Clear what an account keeps on this device for songs it no longer has (deleted on another device), given the songs
 * it has now. Another account's recordings on the same browser are left alone. A recording kept before owners were
 * written down gets its owner here when it is one of the account's songs; one that isn't stays, as it can't be told apart.
 */
export async function tidyRecordings(owner: string, songs: ReadonlySet<string>): Promise<void> {
  const db = await open();
  // First the keys alone (no recordings are read): which are this account's, and which have no owner yet.
  const { mine, all } = await new Promise<{ mine: string[]; all: string[] }>((resolve, reject) => {
    const tx = db.transaction([RECORDINGS], "readonly");
    const store = tx.objectStore(RECORDINGS);
    const ownedReq = store.index(BY_OWNER).getAllKeys(IDBKeyRange.only(owner));
    const allReq = store.getAllKeys();
    tx.oncomplete = () => resolve({ mine: ownedReq.result.map(String), all: allReq.result.map(String) });
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  const owned = new Set(mine);
  const gone = mine.filter((id) => !songs.has(id));
  const unowned = all.filter((id) => !owned.has(id) && songs.has(id));
  const analyses = (await request<IDBValidKey[]>([ANALYSES], "readonly", (tx) => tx.objectStore(ANALYSES).getAllKeys())).map(String);
  const recorded = new Set(all);
  const stray = analyses.filter((id) => !recorded.has(id) || gone.includes(id));
  if (!gone.length && !unowned.length && !stray.length) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([RECORDINGS, ANALYSES], "readwrite");
    const recordings = tx.objectStore(RECORDINGS);
    for (const id of gone) recordings.delete(id);
    for (const id of stray) tx.objectStore(ANALYSES).delete(id);
    for (const id of unowned) {
      const get = recordings.get(id);
      get.onsuccess = () => {
        const r = get.result as StoredRecording | undefined;
        if (r && !r.owner) recordings.put({ ...r, owner });
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Keep a copy of a song's recording (and what was found in it) for a copy of the song, so its marks can be practised
 * right away. Nothing happens when the song has no recording on this device.
 */
export async function copyRecording(fromTrackId: string, toTrackId: string, owner?: string): Promise<boolean> {
  const db = await open();
  const copied = await new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction([RECORDINGS, ANALYSES], "readwrite");
    const recordings = tx.objectStore(RECORDINGS);
    const analyses = tx.objectStore(ANALYSES);
    let done = false;
    const getRecording = recordings.get(fromTrackId);
    getRecording.onsuccess = () => {
      const r = getRecording.result as StoredRecording | undefined;
      if (!r) return;
      done = true;
      recordings.put({ ...r, trackId: toTrackId, owner: owner ?? r.owner });
      const getAnalysis = analyses.get(fromTrackId);
      getAnalysis.onsuccess = () => {
        const a = getAnalysis.result as StoredAnalysis | undefined;
        if (a) analyses.put({ ...a, trackId: toTrackId });
      };
    };
    tx.oncomplete = () => resolve(done);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  if (copied) void navigator.storage?.persist?.().catch(() => false);
  return copied;
}
