import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  updateDoc,
  serverTimestamp, 
  WriteBatch,
  getDoc
} from 'firebase/firestore';
import { db } from './firebase';
import { useDataStore } from './dataStore';

export type TrashCategory = 
  | 'sales' 
  | 'quotations' 
  | 'products' 
  | 'customers' 
  | 'vendors' 
  | 'inventoryLogs' 
  | 'serialNumbers';

export interface TrashRecord {
  id: string;
  originalId: string;
  collectionName: TrashCategory;
  itemType: string;
  title: string;
  subtitle?: string;
  data: any;
  storeId: string;
  deletedAt?: any;
  deletedAtIso: string;
  deletedBy?: {
    uid?: string;
    email?: string;
    name?: string;
    role?: string;
  };
  meta?: {
    referenceNo?: string;
    amount?: number;
    customerName?: string;
    vendorName?: string;
    quantity?: number;
    itemsCount?: number;
    [key: string]: any;
  };
}

export interface MoveToTrashParams {
  collectionName: TrashCategory;
  originalId: string;
  data: any;
  title: string;
  subtitle?: string;
  itemType?: string;
  storeId: string;
  user?: {
    uid?: string;
    email?: string;
    name?: string;
    role?: string;
  } | null;
  meta?: Record<string, any>;
  batch?: WriteBatch;
}

const LOCAL_STORAGE_TRASH_KEY = 'app_trash_local_backup';

export const getFriendlyCategoryName = (category: TrashCategory): string => {
  switch (category) {
    case 'sales':
      return 'Sales Invoice';
    case 'quotations':
      return 'Quotation';
    case 'products':
      return 'Product';
    case 'customers':
      return 'Customer';
    case 'vendors':
      return 'Vendor';
    case 'inventoryLogs':
      return 'Inventory Log';
    case 'serialNumbers':
      return 'Serial Number';
    default:
      return 'Item';
  }
};

/**
 * Clean data before saving to Firestore (remove undefined and circular refs)
 */
function sanitizeForFirestore(obj: any): any {
  if (obj === undefined) return null;
  if (obj === null) return null;
  if (typeof obj !== 'object') return obj;

  // Handle Date
  if (obj instanceof Date) return obj.toISOString();

  // Handle Firestore Timestamp like objects
  if (typeof obj.toMillis === 'function') {
    return obj.toMillis();
  }

  if (Array.isArray(obj)) {
    return obj.map(sanitizeForFirestore);
  }

  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = sanitizeForFirestore(value);
    }
  }
  return cleaned;
}

/**
 * Save backup to localStorage
 */
function saveToLocalTrashBackup(record: TrashRecord) {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_TRASH_KEY);
    let list: TrashRecord[] = [];
    if (raw) {
      list = JSON.parse(raw);
      if (!Array.isArray(list)) list = [];
    }
    // Remove if already exists with same id
    list = list.filter(item => item.id !== record.id);
    list.unshift(record);
    // Keep max 500 items in local storage
    if (list.length > 500) {
      list = list.slice(0, 500);
    }
    localStorage.setItem(LOCAL_STORAGE_TRASH_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn('Failed to save trash record to local storage:', err);
  }
}

/**
 * Remove from localStorage backup
 */
function removeFromLocalTrashBackup(trashId: string) {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_TRASH_KEY);
    if (!raw) return;
    let list: TrashRecord[] = JSON.parse(raw);
    if (Array.isArray(list)) {
      list = list.filter(item => item.id !== trashId);
      localStorage.setItem(LOCAL_STORAGE_TRASH_KEY, JSON.stringify(list));
    }
  } catch {}
}

/**
 * Move a deleted document into the Trash collection
 */
export async function moveToTrash(params: MoveToTrashParams): Promise<string> {
  const {
    collectionName,
    originalId,
    data,
    title,
    subtitle = '',
    itemType = getFriendlyCategoryName(collectionName),
    storeId,
    user,
    meta = {},
    batch
  } = params;

  const nowIso = new Date().toISOString();
  // Generate a predictable trash document ID or a new doc reference
  const trashDocRef = doc(collection(db, 'trash'));
  const trashId = trashDocRef.id;

  const cleanData = sanitizeForFirestore(data);

  const trashPayload: TrashRecord = {
    id: trashId,
    originalId: String(originalId || cleanData?.id || ''),
    collectionName,
    itemType,
    title: String(title || originalId || 'Untitled Record'),
    subtitle: String(subtitle || ''),
    data: cleanData,
    storeId: String(storeId || 'default-store'),
    deletedAt: serverTimestamp(),
    deletedAtIso: nowIso,
    deletedBy: {
      uid: user?.uid || '',
      email: user?.email || '',
      name: user?.name || user?.email || 'User',
      role: user?.role || ''
    },
    meta: sanitizeForFirestore(meta)
  };

    // Save to local storage immediately so it can never be lost
  saveToLocalTrashBackup(trashPayload);

  // If part of an atomic batch
  if (batch) {
    batch.set(trashDocRef, trashPayload);
  } else {
    try {
      await setDoc(trashDocRef, trashPayload);
    } catch (err) {
      console.warn('Could not write trash doc to Firestore, saved to local cache:', err);
    }
  }

  // Delete original document from Firestore
  try {
    await deleteDoc(doc(db, collectionName, originalId));
  } catch (err) {
    console.warn(`Could not deleteDoc from ${collectionName}:`, err);
    try {
      await updateDoc(doc(db, collectionName, originalId), {
        isDeleted: true,
        deletedAt: serverTimestamp()
      });
    } catch {}
  }

  // Remove from active collections in useDataStore immediately
  try {
    const state = useDataStore.getState();
    const currentTrash = state.trash || [];
    const updatedTrash = [trashPayload, ...currentTrash.filter(t => t.id !== trashId)];

    const patch: any = {
      trash: updatedTrash
    };

    if (collectionName === 'sales') {
      const invNo = meta?.referenceNo || data?.invoiceNo;
      patch.sales = (state.sales || []).filter(s => s.id !== originalId && (!invNo || s.invoiceNo !== invNo));
      try {
        const raw = localStorage.getItem('app_offline_sales_backup');
        if (raw) {
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            const updated = list.filter((b: any) => b.id !== originalId && (!invNo || b.invoiceNo !== invNo));
            localStorage.setItem('app_offline_sales_backup', JSON.stringify(updated));
          }
        }
      } catch {}
    } else if (collectionName === 'products') {
      patch.products = (state.products || []).filter(p => p.id !== originalId);
    } else if (collectionName === 'customers') {
      patch.customers = (state.customers || []).filter(c => c.id !== originalId);
    } else if (collectionName === 'vendors') {
      patch.vendors = (state.vendors || []).filter(v => v.id !== originalId);
    } else if (collectionName === 'quotations') {
      const qNo = meta?.referenceNo || data?.quotationNo;
      patch.quotations = (state.quotations || []).filter(q => q.id !== originalId && (!qNo || q.quotationNo !== qNo));
    } else if (collectionName === 'inventoryLogs') {
      patch.inventoryLogs = (state.inventoryLogs || []).filter(l => l.id !== originalId);
    } else if (collectionName === 'serialNumbers') {
      const sn = meta?.serialNumber || data?.serialNumber;
      patch.allSerials = (state.allSerials || []).filter(s => s.id !== originalId && (!sn || s.serialNumber !== sn));
    }

    useDataStore.setState(patch);
  } catch (err) {
    console.warn('Error updating useDataStore state in moveToTrash:', err);
  }

  return trashId;
}

/**
 * Restore an item from Trash back to its original collection
 */
export async function restoreFromTrash(record: TrashRecord): Promise<{ success: boolean; message: string }> {
  try {
    const { collectionName, originalId, data, id: trashId, storeId } = record;
    if (!collectionName || !originalId) {
      throw new Error('Invalid trash record: missing collection name or original ID');
    }

    // Reconstruct item payload
    const itemData = {
      ...data,
      id: originalId,
      storeId: storeId || data.storeId || 'default-store',
      isDeleted: false,
      restoredAt: new Date().toISOString()
    };

    const targetDocRef = doc(db, collectionName, originalId);

    // Save restored record back to its target collection
    await setDoc(targetDocRef, itemData, { merge: true });

    // Remove from trash in Firestore
    try {
      await deleteDoc(doc(db, 'trash', trashId));
    } catch (trashErr) {
      console.warn('Could not remove trash doc after restore:', trashErr);
    }

    // Remove from local storage trash
    removeFromLocalTrashBackup(trashId);

    // Optimistically update dataStore
    try {
      const state = useDataStore.getState();
      // Remove from trash
      const updatedTrash = (state.trash || []).filter(t => t.id !== trashId);
      
      // Add back to respective collection array
      const patch: any = { trash: updatedTrash };
      if (collectionName === 'sales') {
        patch.sales = [itemData, ...state.sales.filter(s => s.id !== originalId)];
      } else if (collectionName === 'quotations') {
        patch.quotations = [itemData, ...state.quotations.filter(q => q.id !== originalId)];
      } else if (collectionName === 'products') {
        patch.products = [itemData, ...state.products.filter(p => p.id !== originalId)];
      } else if (collectionName === 'customers') {
        patch.customers = [itemData, ...state.customers.filter(c => c.id !== originalId)];
      } else if (collectionName === 'vendors') {
        patch.vendors = [itemData, ...state.vendors.filter(v => v.id !== originalId)];
      } else if (collectionName === 'serialNumbers') {
        patch.allSerials = [itemData, ...state.allSerials.filter(s => s.id !== originalId)];
      } else if (collectionName === 'inventoryLogs') {
        patch.inventoryLogs = [itemData, ...state.inventoryLogs.filter(l => l.id !== originalId)];
      }
      useDataStore.setState(patch);
    } catch {}

    return {
      success: true,
      message: `${record.itemType || 'Item'} "${record.title}" restored successfully!`
    };
  } catch (err: any) {
    console.error('Error restoring from trash:', err);
    return {
      success: false,
      message: err.message || 'Failed to restore item from trash'
    };
  }
}

/**
 * Permanently delete an item from Trash
 */
export async function permanentlyDeleteFromTrash(trashId: string): Promise<boolean> {
  try {
    try {
      await deleteDoc(doc(db, 'trash', trashId));
    } catch (err) {
      console.warn('Firestore delete error for trash id:', trashId, err);
    }

    removeFromLocalTrashBackup(trashId);

    try {
      const currentTrash = useDataStore.getState().trash || [];
      useDataStore.setState({
        trash: currentTrash.filter(t => t.id !== trashId)
      });
    } catch {}

    return true;
  } catch (err) {
    console.error('Error permanently deleting trash record:', err);
    return false;
  }
}

/**
 * Empty all trash items for a store (or filtered by category)
 */
export async function emptyTrash(storeId: string, category?: TrashCategory): Promise<number> {
  const currentTrash = useDataStore.getState().trash || [];
  const itemsToDelete = category 
    ? currentTrash.filter(t => t.collectionName === category) 
    : currentTrash;

  let count = 0;
  for (const item of itemsToDelete) {
    try {
      await permanentlyDeleteFromTrash(item.id);
      count++;
    } catch {}
  }
  return count;
}
