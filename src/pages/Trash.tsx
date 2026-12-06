import React, { useState, useMemo } from 'react';
import { 
  Trash2, 
  RotateCcw, 
  Search, 
  Filter, 
  AlertTriangle, 
  CheckCircle2, 
  Eye, 
  Clock, 
  User, 
  ShoppingCart, 
  FileText, 
  Package, 
  Users, 
  Building2, 
  Archive, 
  Hash, 
  Calendar, 
  DollarSign,
  X,
  RefreshCw,
  Layers,
  ArrowRight
} from 'lucide-react';
import { toast } from 'react-toastify';
import { useAuth } from '../contexts/AuthContext';
import { useDataStore } from '../lib/dataStore';
import { 
  TrashRecord, 
  TrashCategory, 
  restoreFromTrash, 
  permanentlyDeleteFromTrash, 
  emptyTrash 
} from '../lib/trashService';
import { Pagination } from '../components/Pagination';

export default function Trash() {
  const { user, storeId, isSuperAdmin } = useAuth();
  const effectiveStoreId = storeId || useDataStore.getState().storeId || localStorage.getItem('app_store_id') || 'default-store';

  const rawTrash = useDataStore((s) => s.trash) as TrashRecord[];
  const trashLoaded = useDataStore((s) => s.trashLoaded);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | TrashCategory>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [viewingRecord, setViewingRecord] = useState<TrashRecord | null>(null);
  const [recordToDeletePermanently, setRecordToDeletePermanently] = useState<TrashRecord | null>(null);
  const [showEmptyTrashConfirm, setShowEmptyTrashConfirm] = useState(false);
  const [processingAction, setProcessingAction] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(() => {
    const saved = localStorage.getItem('pos_per_page_trash');
    return saved ? Number(saved) : 25;
  });

  const handleItemsPerPageChange = (val: number) => {
    setItemsPerPage(val);
    localStorage.setItem('pos_per_page_trash', String(val));
    setCurrentPage(1);
  };

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: rawTrash.length,
      sales: 0,
      quotations: 0,
      products: 0,
      customers: 0,
      vendors: 0,
      inventoryLogs: 0,
      serialNumbers: 0
    };
    rawTrash.forEach((item) => {
      if (counts[item.collectionName] !== undefined) {
        counts[item.collectionName]++;
      }
    });
    return counts;
  }, [rawTrash]);

  // Total invoice value in trash
  const totalTrashedSalesValue = useMemo(() => {
    return rawTrash
      .filter(item => item.collectionName === 'sales')
      .reduce((sum, item) => sum + (Number(item.meta?.amount || item.data?.total || 0)), 0);
  }, [rawTrash]);

  // Filtered Trash Items
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawTrash.filter((item) => {
      // Category filter
      if (selectedCategory !== 'all') {
        if (selectedCategory === 'inventoryLogs') {
          if (item.collectionName !== 'inventoryLogs' && item.collectionName !== 'serialNumbers') {
            return false;
          }
        } else if (item.collectionName !== selectedCategory) {
          return false;
        }
      }

      // Search query
      if (!q) return true;

      const titleMatch = (item.title || '').toLowerCase().includes(q);
      const subtitleMatch = (item.subtitle || '').toLowerCase().includes(q);
      const typeMatch = (item.itemType || '').toLowerCase().includes(q);
      const refMatch = (item.meta?.referenceNo || '').toLowerCase().includes(q);
      const custMatch = (item.meta?.customerName || '').toLowerCase().includes(q);
      const vendMatch = (item.meta?.vendorName || '').toLowerCase().includes(q);
      const byMatch = (item.deletedBy?.name || item.deletedBy?.email || '').toLowerCase().includes(q);

      return titleMatch || subtitleMatch || typeMatch || refMatch || custMatch || vendMatch || byMatch;
    });
  }, [rawTrash, selectedCategory, searchQuery]);

  // Paginated items
  const paginatedItems = useMemo(() => {
    if (itemsPerPage === -1) return filteredItems;
    const start = (currentPage - 1) * itemsPerPage;
    return filteredItems.slice(start, start + itemsPerPage);
  }, [filteredItems, currentPage, itemsPerPage]);

  // Handle single item restore
  const handleRestoreItem = async (record: TrashRecord) => {
    setProcessingAction(true);
    try {
      const res = await restoreFromTrash(record);
      if (res.success) {
        toast.success(res.message);
        setSelectedIds(prev => prev.filter(id => id !== record.id));
        if (viewingRecord?.id === record.id) {
          setViewingRecord(null);
        }
      } else {
        toast.error(res.message);
      }
    } catch (err: any) {
      toast.error(`Restore error: ${err.message || 'Unknown error'}`);
    } finally {
      setProcessingAction(false);
    }
  };

  // Handle single item permanent delete
  const handleConfirmPermanentDelete = async () => {
    if (!recordToDeletePermanently) return;
    setProcessingAction(true);
    try {
      const success = await permanentlyDeleteFromTrash(recordToDeletePermanently.id);
      if (success) {
        toast.success(`"${recordToDeletePermanently.title}" permanently removed from trash`);
        setSelectedIds(prev => prev.filter(id => id !== recordToDeletePermanently.id));
        if (viewingRecord?.id === recordToDeletePermanently.id) {
          setViewingRecord(null);
        }
      } else {
        toast.error('Failed to permanently delete item');
      }
    } catch (err: any) {
      toast.error('Error permanently deleting item');
    } finally {
      setRecordToDeletePermanently(null);
      setProcessingAction(false);
    }
  };

  // Handle bulk restore
  const handleBulkRestore = async () => {
    if (selectedIds.length === 0) return;
    setProcessingAction(true);
    let successCount = 0;
    try {
      for (const id of selectedIds) {
        const item = rawTrash.find(t => t.id === id);
        if (item) {
          const res = await restoreFromTrash(item);
          if (res.success) successCount++;
        }
      }
      toast.success(`Successfully restored ${successCount} of ${selectedIds.length} items`);
      setSelectedIds([]);
    } catch (err: any) {
      toast.error('Error during bulk restore');
    } finally {
      setProcessingAction(false);
    }
  };

  // Handle bulk permanent delete
  const handleBulkPermanentDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Are you sure you want to permanently delete ${selectedIds.length} items? This cannot be undone.`)) {
      return;
    }
    setProcessingAction(true);
    let successCount = 0;
    try {
      for (const id of selectedIds) {
        const success = await permanentlyDeleteFromTrash(id);
        if (success) successCount++;
      }
      toast.success(`Permanently deleted ${successCount} items`);
      setSelectedIds([]);
    } catch (err: any) {
      toast.error('Error during bulk deletion');
    } finally {
      setProcessingAction(false);
    }
  };

  // Handle empty trash
  const handleConfirmEmptyTrash = async () => {
    setProcessingAction(true);
    try {
      const count = await emptyTrash(effectiveStoreId, selectedCategory === 'all' ? undefined : selectedCategory);
      toast.success(`Trash cleared: ${count} items permanently deleted`);
      setShowEmptyTrashConfirm(false);
      setSelectedIds([]);
    } catch (err: any) {
      toast.error('Failed to empty trash');
    } finally {
      setProcessingAction(false);
    }
  };

  // Toggle selection
  const handleToggleSelectAll = () => {
    if (selectedIds.length === paginatedItems.length && paginatedItems.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedItems.map(i => i.id));
    }
  };

  const handleToggleSelectItem = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const formatDeletedDate = (isoOrStamp: any) => {
    try {
      if (!isoOrStamp) return 'Unknown date';
      const date = new Date(isoOrStamp);
      if (isNaN(date.getTime())) return 'Recently';
      return date.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return 'Recently';
    }
  };

  const getCategoryBadge = (category: TrashCategory) => {
    switch (category) {
      case 'sales':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
            <ShoppingCart className="w-3 h-3 text-blue-600" /> Sales Invoice
          </span>
        );
      case 'quotations':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
            <FileText className="w-3 h-3 text-purple-600" /> Quotation
          </span>
        );
      case 'products':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
            <Package className="w-3 h-3 text-amber-600" /> Product
          </span>
        );
      case 'customers':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
            <Users className="w-3 h-3 text-emerald-700" /> Customer
          </span>
        );
      case 'vendors':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-cyan-100 text-cyan-800 border border-cyan-200">
            <Building2 className="w-3 h-3 text-cyan-600" /> Vendor
          </span>
        );
      case 'inventoryLogs':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
            <Archive className="w-3 h-3 text-rose-600" /> Inventory Log
          </span>
        );
      case 'serialNumbers':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
            <Hash className="w-3 h-3 text-indigo-600" /> Serial Number
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 text-slate-800 border border-slate-200">
            Record
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/70 backdrop-blur-md p-6 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900">Trash & Data Recovery</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Recover mistakenly deleted Sales Invoices, Quotations, Products, Customers, Vendors, and Inventory records.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          {rawTrash.length > 0 && (
            <button
              onClick={() => setShowEmptyTrashConfirm(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-2xs"
            >
              <Trash2 className="w-4 h-4 text-rose-600" />
              Empty Trash
            </button>
          )}
        </div>
      </div>

      {/* Metrics Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total in Trash</span>
            <Trash2 className="w-4 h-4 text-slate-400" />
          </div>
          <p className="text-2xl font-black text-slate-900 mt-1">{rawTrash.length}</p>
          <span className="text-[10px] text-slate-400">Available to restore</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-blue-600">
            <span className="text-[11px] font-bold uppercase tracking-wider">Sales Invoices</span>
            <ShoppingCart className="w-4 h-4 text-blue-500" />
          </div>
          <p className="text-2xl font-black text-blue-900 mt-1">{categoryCounts.sales || 0}</p>
          <span className="text-[10px] text-slate-400">
            PKR {totalTrashedSalesValue.toLocaleString()} value
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-purple-600">
            <span className="text-[11px] font-bold uppercase tracking-wider">Quotations</span>
            <FileText className="w-4 h-4 text-purple-500" />
          </div>
          <p className="text-2xl font-black text-purple-900 mt-1">{categoryCounts.quotations || 0}</p>
          <span className="text-[10px] text-slate-400">Quotation drafts</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-amber-600">
            <span className="text-[11px] font-bold uppercase tracking-wider">Products & Stock</span>
            <Package className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-black text-amber-900 mt-1">
            {(categoryCounts.products || 0) + (categoryCounts.inventoryLogs || 0) + (categoryCounts.serialNumbers || 0)}
          </p>
          <span className="text-[10px] text-slate-400">Products, logs & serials</span>
        </div>
      </div>

      {/* Filter Tabs & Search Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3.5">
          {/* Category Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
            <button
              onClick={() => { setSelectedCategory('all'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'all'
                  ? 'bg-[#0a382c] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              All Items
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                selectedCategory === 'all' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                {categoryCounts.all}
              </span>
            </button>

            <button
              onClick={() => { setSelectedCategory('sales'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'sales'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Sales ({categoryCounts.sales || 0})
            </button>

            <button
              onClick={() => { setSelectedCategory('quotations'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'quotations'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Quotations ({categoryCounts.quotations || 0})
            </button>

            <button
              onClick={() => { setSelectedCategory('products'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'products'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Products ({categoryCounts.products || 0})
            </button>

            <button
              onClick={() => { setSelectedCategory('customers'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'customers'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Customers ({categoryCounts.customers || 0})
            </button>

            <button
              onClick={() => { setSelectedCategory('vendors'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'vendors'
                  ? 'bg-cyan-700 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Vendors ({categoryCounts.vendors || 0})
            </button>

            <button
              onClick={() => { setSelectedCategory('inventoryLogs'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'inventoryLogs'
                  ? 'bg-rose-700 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              Inventory & Serials ({(categoryCounts.inventoryLogs || 0) + (categoryCounts.serialNumbers || 0)})
            </button>
          </div>

          {/* Search Box */}
          <div className="relative min-w-[240px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search deleted records..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              className="w-full pl-9 pr-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0a382c] transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Bulk Action Bar (when items selected) */}
        {selectedIds.length > 0 && (
          <div className="bg-emerald-50 px-4 py-2.5 border-b border-emerald-200/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-emerald-900">
                {selectedIds.length} item{selectedIds.length > 1 ? 's' : ''} selected
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleBulkRestore}
                disabled={processingAction}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0a382c] hover:bg-[#0d4a3b] text-white text-xs font-bold rounded-lg transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Selected
              </button>
              <button
                onClick={handleBulkPermanentDelete}
                disabled={processingAction}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Permanently
              </button>
            </div>
          </div>
        )}

        {/* Trashed Items List Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={paginatedItems.length > 0 && selectedIds.length === paginatedItems.length}
                    onChange={handleToggleSelectAll}
                    className="rounded border-slate-300 text-[#0a382c] focus:ring-[#0a382c]"
                  />
                </th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Deleted Item</th>
                <th className="py-3 px-3">Summary / Value</th>
                <th className="py-3 px-3">Deleted On</th>
                <th className="py-3 px-3">Deleted By</th>
                <th className="py-3 px-4 text-right">Recovery Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
              {paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                      <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600 mb-3 border border-emerald-100">
                        <CheckCircle2 className="w-7 h-7" />
                      </div>
                      <h3 className="text-base font-bold text-slate-900">
                        {rawTrash.length === 0 ? 'Trash is Empty' : 'No records match your filter'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {rawTrash.length === 0 
                          ? 'Any mistakenly deleted Sales Invoices, Quotations, Products, or Customers will appear here for 1-click recovery.'
                          : 'Try selecting a different category or clearing the search query.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedItems.map((record) => {
                  const isSelected = selectedIds.includes(record.id);
                  return (
                    <tr
                      key={record.id}
                      className={`hover:bg-slate-50/80 transition-colors ${isSelected ? 'bg-emerald-50/40' : ''}`}
                    >
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectItem(record.id)}
                          className="rounded border-slate-300 text-[#0a382c] focus:ring-[#0a382c]"
                        />
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        {getCategoryBadge(record.collectionName)}
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">
                          {record.title}
                        </div>
                        {record.subtitle && (
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">
                            {record.subtitle}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        {record.meta?.amount !== undefined ? (
                          <span className="font-mono font-bold text-slate-900">
                            PKR {Number(record.meta.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        ) : record.meta?.quantity !== undefined ? (
                          <span className="font-semibold text-slate-700">
                            Qty: {record.meta.quantity}
                          </span>
                        ) : record.meta?.itemsCount !== undefined ? (
                          <span className="font-semibold text-slate-700">
                            {record.meta.itemsCount} items
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap text-slate-500 text-[11px]">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{formatDeletedDate(record.deletedAtIso || record.deletedAt)}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap text-slate-600 text-[11px]">
                        <div className="flex items-center gap-1 truncate max-w-[140px]" title={record.deletedBy?.email || record.deletedBy?.name || 'User'}>
                          <User className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{record.deletedBy?.name || record.deletedBy?.email || 'User'}</span>
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setViewingRecord(record)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Inspect details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleRestoreItem(record)}
                            disabled={processingAction}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                            title="Restore back to active records"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>

                          <button
                            onClick={() => setRecordToDeletePermanently(record)}
                            disabled={processingAction}
                            className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete permanently"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredItems.length > 0 && (
          <div className="p-4 border-t border-slate-100">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredItems.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={handleItemsPerPageChange}
            />
          </div>
        )}
      </div>

      {/* View Detail Modal */}
      {viewingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-slate-800 rounded-lg">
                  <Archive className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">{viewingRecord.title}</h3>
                  <p className="text-[11px] text-slate-400">{viewingRecord.itemType} • Original ID: {viewingRecord.originalId}</p>
                </div>
              </div>
              <button
                onClick={() => setViewingRecord(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Category</span>
                  <div className="mt-0.5">{getCategoryBadge(viewingRecord.collectionName)}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Deleted Date</span>
                  <span className="font-semibold text-slate-800 mt-0.5 block">{formatDeletedDate(viewingRecord.deletedAtIso || viewingRecord.deletedAt)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Deleted By</span>
                  <span className="font-semibold text-slate-800 mt-0.5 block">{viewingRecord.deletedBy?.name || viewingRecord.deletedBy?.email || 'User'}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Store ID</span>
                  <span className="font-mono text-slate-600 mt-0.5 block">{viewingRecord.storeId}</span>
                </div>
              </div>

              {/* Specific previews based on collection */}
              {viewingRecord.collectionName === 'sales' && viewingRecord.data?.items && (
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Invoice Items ({viewingRecord.data.items.length})</h4>
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 text-[10px] text-slate-500 font-bold uppercase border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">Product</th>
                          <th className="py-2 px-3">Qty</th>
                          <th className="py-2 px-3">Unit Price</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {viewingRecord.data.items.map((item: any, i: number) => (
                          <tr key={i}>
                            <td className="py-2 px-3 font-medium text-slate-800">
                              {item.productName || item.name}
                              {item.serialNumber && (
                                <div className="text-[10px] font-mono text-slate-500">SN: {item.serialNumber}</div>
                              )}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-700">{item.quantity}</td>
                            <td className="py-2 px-3 text-slate-700">PKR {Number(item.salePrice || item.price || 0).toLocaleString()}</td>
                            <td className="py-2 px-3 text-right font-bold text-slate-900">
                              PKR {(Number(item.quantity || 1) * Number(item.salePrice || item.price || 0)).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-2 text-right">
                    <span className="text-xs font-bold text-slate-700">Total Invoice Amount: </span>
                    <span className="text-sm font-black text-[#0a382c]">PKR {Number(viewingRecord.data.total || 0).toLocaleString()}</span>
                  </div>
                </div>
              )}

              {/* Raw JSON payload preview */}
              <div>
                <h4 className="font-bold text-slate-900 mb-1 flex items-center justify-between">
                  <span>Record Data</span>
                  <span className="text-[10px] text-slate-400 font-normal">JSON snapshot preserved</span>
                </h4>
                <pre className="bg-slate-900 text-emerald-300 p-3.5 rounded-xl font-mono text-[11px] overflow-x-auto max-h-56 leading-relaxed">
                  {JSON.stringify(viewingRecord.data, null, 2)}
                </pre>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setRecordToDeletePermanently(viewingRecord)}
                className="px-3.5 py-2 text-rose-600 hover:bg-rose-50 rounded-xl font-bold transition-colors cursor-pointer"
              >
                Delete Permanently
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingRecord(null)}
                  className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => handleRestoreItem(viewingRecord)}
                  disabled={processingAction}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl font-bold transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  Restore Record
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Permanent Delete Modal */}
      {recordToDeletePermanently && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mb-4 border border-rose-100">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Permanently Delete Record?</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Are you sure you want to permanently delete <strong className="text-slate-900">"{recordToDeletePermanently.title}"</strong>? 
              This item will be destroyed forever and cannot be recovered again.
            </p>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRecordToDeletePermanently(null)}
                className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPermanentDelete}
                disabled={processingAction}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                Delete Forever
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Empty Trash Modal */}
      {showEmptyTrashConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mb-4 border border-rose-100">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Empty Trash?</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              This will permanently destroy all {rawTrash.length} records currently in the trash.
              Once emptied, these records cannot be recovered.
            </p>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowEmptyTrashConfirm(false)}
                className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmEmptyTrash}
                disabled={processingAction}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                Empty Everything
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
