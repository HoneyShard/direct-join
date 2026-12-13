const DATABASE_NAME = "raptor-executor";
const DATABASE_VERSION = 1;
const STORE_NAME = "scripts";
const LEGACY_KEY_PREFIX = "raptor-executor-script-";

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
    if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(STORE_NAME)) {
                    database.createObjectStore(STORE_NAME);
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    return databasePromise;
}

async function readFromDatabase(port: number): Promise<string | undefined> {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const request = database
            .transaction(STORE_NAME, "readonly")
            .objectStore(STORE_NAME)
            .get(String(port));

        request.onsuccess = () => resolve(request.result as string | undefined);
        request.onerror = () => reject(request.error);
    });
}

async function writeToDatabase(port: number, script: string): Promise<void> {
    const database = await openDatabase();

    await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put(script, String(port));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

/** Loads a port's script, migrating older localStorage entries on first use. */
export async function loadScript(port: number): Promise<string> {
    try {
        const stored = await readFromDatabase(port);
        if (stored !== undefined) return stored;
    } catch {
        // Fall through to the legacy localStorage copy.
    }

    const legacy = (() => {
        try {
            return localStorage.getItem(`${LEGACY_KEY_PREFIX}${port}`);
        } catch {
            return null;
        }
    })();
    if (legacy === null) return "";

    await saveScript(port, legacy);
    try {
        localStorage.removeItem(`${LEGACY_KEY_PREFIX}${port}`);
    } catch {
        // The script is already safely stored in IndexedDB.
    }
    return legacy;
}

/** IndexedDB has a much larger quota than localStorage and won't block typing. */
export async function saveScript(port: number, script: string): Promise<void> {
    try {
        await writeToDatabase(port, script);
        return;
    } catch {
        // Fall back to localStorage when IndexedDB is unavailable.
    }

    try {
        localStorage.setItem(`${LEGACY_KEY_PREFIX}${port}`, script);
    } catch {
        // Storage can be full; execution itself should still work.
    }
}
