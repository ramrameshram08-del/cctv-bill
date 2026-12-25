import { openDB, type IDBPDatabase } from 'idb'

const DB_NAME = 'cctv-billing-offline'
const DB_VERSION = 1

export interface OfflineDraft {
  localId: string
  updatedAt: string
  payload: Record<string, unknown>
}

let dbPromise: Promise<IDBPDatabase> | null = null

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof indexedDB === 'undefined') return null
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('masters')) db.createObjectStore('masters')
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'localId' })
      },
    })
  }
  return dbPromise
}

export async function cacheMaster<T>(key: string, value: T): Promise<void> {
  const db = getDb()
  if (!db) return
  try {
    const conn = await db
    await conn.put('masters', { value, cachedAt: new Date().toISOString() }, key)
  } catch {
    // ignore storage quota errors gracefully
  }
}

export async function readCachedMaster<T>(key: string): Promise<T | null> {
  const db = getDb()
  if (!db) return null
  try {
    const conn = await db
    const entry = (await conn.get('masters', key)) as { value: T } | undefined
    return entry ? entry.value : null
  } catch {
    return null
  }
}

export async function saveOfflineDraft(draft: OfflineDraft): Promise<void> {
  const db = getDb()
  if (!db) return
  const conn = await db
  await conn.put('drafts', draft)
}

export async function listOfflineDrafts(): Promise<OfflineDraft[]> {
  const db = getDb()
  if (!db) return []
  const conn = await db
  return (await conn.getAll('drafts')) as OfflineDraft[]
}

export async function deleteOfflineDraft(localId: string): Promise<void> {
  const db = getDb()
  if (!db) return
  const conn = await db
  await conn.delete('drafts', localId)
}
