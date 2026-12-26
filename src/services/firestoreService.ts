import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  getDocsFromServer,
  getDocFromServer,
  onSnapshot,
  query,
  where,
  Unsubscribe,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  User,
  Client,
  Trainer,
  PackageDefinition,
  ClientPackage,
  SessionBooking,
  SessionTransaction,
  PaymentRecord,
  SubscriptionRecord,
  SavedCard,
  AuditLogItem,
  SystemSettings,
  NotificationItem,
  DashboardSlide,
  PromoCode,
} from '../types';

export function handleFirestoreError(error: unknown, operationContext: string) {
  const err = error as { code?: string; message?: string; name?: string };
  const msg = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
  const code = typeof err?.code === 'string' ? err.code.toLowerCase() : '';
  if (
    err?.name === 'AbortError' ||
    err?.code === 'cancelled' ||
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('aborted') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('offline mode') ||
    msg.includes('@firebase/firestore')
  ) {
    // Ignore benign stream aborts, offline notices, and transient network reconnects
    return;
  }
  console.warn(`Firestore notice during [${operationContext}]:`, err?.message || error);
}

/**
 * Recursively strips any keys with value `undefined` from objects and arrays,
 * because Firestore setDoc/updateDoc throws on `undefined` values.
 * Uses a WeakSet and depth limit to prevent infinite recursion on circular structures.
 */
export function removeUndefinedFields<T>(obj: T, seen = new WeakSet<object>(), depth = 0): T {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj;
  if (depth > 25) return obj;

  // Protect against circular references
  if (seen.has(obj as object)) {
    return obj;
  }
  seen.add(obj as object);

  if (Array.isArray(obj)) {
    return obj.map((item) => removeUndefinedFields(item, seen, depth + 1)) as any;
  }

  // Skip React elements, DOM nodes, or window/document objects
  if ((obj as any).$$typeof || (obj as any).nodeType !== undefined) {
    return obj;
  }

  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = removeUndefinedFields(value, seen, depth + 1);
    }
  }
  return cleaned as T;
}

// Subscribe to any collection with real-time updates
export function subscribeCollection<T extends { id: string }>(
  collectionName: string,
  callback: (items: T[]) => void
): Unsubscribe {
  try {
    const colRef = collection(db, collectionName);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items = snapshot.docs.map((docSnap) => ({
          ...docSnap.data(),
          id: docSnap.id,
        })) as T[];
        callback(items);
      },
      (error) => {
        handleFirestoreError(error, `subscribeCollection:${collectionName}`);
      }
    );
  } catch (error) {
    handleFirestoreError(error, `subscribeCollectionInit:${collectionName}`);
    return () => {};
  }
}

// Single document subscriber
export function subscribeDocument<T>(
  collectionName: string,
  docId: string,
  callback: (item: T | null) => void
): Unsubscribe {
  try {
    const docRef = doc(db, collectionName, docId);
    return onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          callback(docSnap.data() as T);
        } else {
          callback(null);
        }
      },
      (error) => {
        handleFirestoreError(error, `subscribeDocument:${collectionName}/${docId}`);
      }
    );
  } catch (error) {
    handleFirestoreError(error, `subscribeDocumentInit:${collectionName}/${docId}`);
    return () => {};
  }
}

// Save or overwrite a document
export async function setDocument<T extends Record<string, any>>(
  collectionName: string,
  docId: string,
  data: T
): Promise<void> {
  try {
    const docRef = doc(db, collectionName, docId);
    const cleaned = removeUndefinedFields({ ...data, id: docId });
    await setDoc(docRef, cleaned, { merge: true });
  } catch (error) {
    handleFirestoreError(error, `setDocument:${collectionName}/${docId}`);
  }
}

// Update specific fields of a document
export async function updateDocument<T extends Record<string, any>>(
  collectionName: string,
  docId: string,
  updates: Partial<T>
): Promise<void> {
  try {
    const docRef = doc(db, collectionName, docId);
    const cleaned = removeUndefinedFields(updates);
    await updateDoc(docRef, cleaned as any);
  } catch (error) {
    handleFirestoreError(error, `updateDocument:${collectionName}/${docId}`);
  }
}

// Delete a document
export async function deleteDocument(
  collectionName: string,
  docId: string
): Promise<void> {
  try {
    const docRef = doc(db, collectionName, docId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, `deleteDocument:${collectionName}/${docId}`);
  }
}

// Query Firestore document IDs matching a specific field value
export async function findDocIdsByField(
  collectionName: string,
  field: string,
  value: string
): Promise<string[]> {
  if (!collectionName || !field || !value) return [];
  try {
    const q = query(collection(db, collectionName), where(field, '==', value));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((docSnap) => docSnap.id);
  } catch (error) {
    handleFirestoreError(error, `findDocIdsByField:${collectionName}.${field}`);
    return [];
  }
}

// Delete multiple documents across collections in chunked atomic batches
export async function deleteDocumentsBatch(
  targets: Array<{ collectionName: string; docId: string }>
): Promise<number> {
  const uniqueMap = new Map<string, { collectionName: string; docId: string }>();
  for (const target of targets) {
    if (target.collectionName && target.docId) {
      uniqueMap.set(`${target.collectionName}::${target.docId}`, target);
    }
  }
  const uniqueTargets = Array.from(uniqueMap.values());
  if (uniqueTargets.length === 0) return 0;

  const CHUNK_SIZE = 450;
  let deletedCount = 0;

  for (let i = 0; i < uniqueTargets.length; i += CHUNK_SIZE) {
    const chunk = uniqueTargets.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const { collectionName, docId } of chunk) {
        batch.delete(doc(db, collectionName, docId));
      }
      await batch.commit();
      deletedCount += chunk.length;
    } catch (error) {
      handleFirestoreError(error, `deleteDocumentsBatch:chunk_${i}`);
      const err = error as { code?: string };
      if (err?.code === 'permission-denied') {
        throw error;
      }
      for (const { collectionName, docId } of chunk) {
        try {
          await deleteDoc(doc(db, collectionName, docId));
          deletedCount += 1;
        } catch (singleErr) {
          handleFirestoreError(singleErr, `deleteDocumentsBatchFallback:${collectionName}/${docId}`);
        }
      }
    }
  }

  return deletedCount;
}

// Seed initial dataset to Firestore if collection is empty
export async function seedCollectionIfEmpty<T extends { id: string }>(
  collectionName: string,
  initialItems: T[]
): Promise<void> {
  if (!initialItems || initialItems.length === 0) return;
  try {
    const colRef = collection(db, collectionName);
    const existing = await getDocs(colRef);
    if (existing.empty) {
      const batch = writeBatch(db);
      for (const item of initialItems) {
        const itemDocRef = doc(db, collectionName, item.id);
        batch.set(itemDocRef, removeUndefinedFields(item));
      }
      await batch.commit();
      console.log(`Seeded ${initialItems.length} documents into Firestore collection: ${collectionName}`);
    }
  } catch (error) {
    handleFirestoreError(error, `seedCollectionIfEmpty:${collectionName}`);
  }
}

// Seed settings document if missing
export async function seedSettingsIfEmpty(defaultSettings: SystemSettings): Promise<void> {
  try {
    const docRef = doc(db, 'settings', 'global');
    const snap = await getDocs(collection(db, 'settings'));
    if (snap.empty) {
      await setDoc(docRef, removeUndefinedFields(defaultSettings));
      console.log('Seeded global system settings into Firestore');
    }
  } catch (error) {
    handleFirestoreError(error, 'seedSettingsIfEmpty');
  }
}

/**
 * Directly fetch all documents in a collection from the Firestore server,
 * explicitly bypassing any local cache (IndexedDB/memory).
 */
export async function fetchCollectionFromServer<T extends { id: string }>(
  collectionName: string
): Promise<T[]> {
  try {
    const colRef = collection(db, collectionName);
    const snapshot = await getDocsFromServer(colRef);
    return snapshot.docs.map((docSnap) => ({
      ...docSnap.data(),
      id: docSnap.id,
    })) as T[];
  } catch (error) {
    // If direct server fetch hits transient offline/unavailable, fallback seamlessly to local getDocs
    try {
      const snap = await getDocs(collection(db, collectionName));
      return snap.docs.map((docSnap) => ({
        ...docSnap.data(),
        id: docSnap.id,
      })) as T[];
    } catch (fallbackError) {
      handleFirestoreError(fallbackError || error, `fetchCollectionFromServer:${collectionName}`);
      return [];
    }
  }
}

/**
 * Directly fetch a specific document from the Firestore server, bypassing cache.
 */
export async function fetchDocumentFromServer<T>(
  collectionName: string,
  docId: string
): Promise<T | null> {
  try {
    const docRef = doc(db, collectionName, docId);
    const snap = await getDocFromServer(docRef);
    if (snap.exists()) {
      return { ...snap.data(), id: snap.id } as unknown as T;
    }
    return null;
  } catch (error) {
    try {
      const docRef = doc(db, collectionName, docId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return { ...snap.data(), id: snap.id } as unknown as T;
      }
      return null;
    } catch (fallbackError) {
      handleFirestoreError(fallbackError || error, `fetchDocumentFromServer:${collectionName}/${docId}`);
      return null;
    }
  }
}

