import React, { useState, useEffect, useRef } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  getDoc,
  getDocs,
  writeBatch, 
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { 
  PackagePlus, 
  ArrowLeft, 
  Search, 
  X, 
  Barcode, 
  Camera,
  Plus, 
  Trash2, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles, 
  Building2, 
  FileText, 
  Hash, 
  Check, 
  Package,
  Layers,
  Info,
  Scale,
  Ruler,
  Boxes,
  DollarSign,
  Calculator,
  CreditCard,
  Wallet,
  Receipt,
  Zap,
  ShieldAlert,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';
import BarcodeScannerModal, { playScanBeep } from '../components/BarcodeScannerModal';

export interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  modelNumber: string;
  productType?: 'Serials' | 'Without Serials' | string;
  unit?: string;
  purchasePrice?: number;
  salePrice?: number;
  stock?: number;
  vendorId?: string | null;
  vendorName?: string | null;
}

export interface Vendor {
  id: string;
  name?: string;
  companyName: string;
  contactPerson?: string;
  mobile?: string;
  phone?: string;
  email?: string;
  city?: string;
  balance?: number;
  totalPurchases?: number;
  totalPaid?: number;
  remainingAmount?: number;
  lastPaymentDate?: any;
  lastPurchaseDate?: any;
}

export interface BankAccount {
  bankName: string;
  accountNumber: string;
  accountTitle?: string;
  openingBalance?: number;
  balance?: number;
}

export interface StoreSerialNumber {
  id: string;
  productId: string;
  productName?: string;
  serialNumber: string;
  status: 'Available' | 'Sold';
}

interface AddInventoryStockProps {
  onBack: () => void;
  initialProduct?: Product | null;
}

// Unit helper functions
export const isPieceUnit = (unit?: string): boolean => {
  if (!unit) return true;
  const u = unit.trim().toLowerCase();
  return u === 'piece' || u === 'pieces' || u === 'pcs' || u === 'pc';
};

// Check if a product uses Serial Numbers or Manual Stock Intake based on Product Type
export const isProductWithSerials = (product?: Product | null): boolean => {
  if (!product) return true;
  if (product.productType) {
    const pt = product.productType.trim().toLowerCase();
    if (pt === 'without serials' || pt === 'without serial' || pt === 'without_serials') {
      return false;
    }
    if (pt === 'serials' || pt === 'serial' || pt === 'with serials' || pt === 'with serial') {
      return true;
    }
  }
  // Fallback for legacy products
  return isPieceUnit(product.unit);
};

export const getUnitDisplayName = (unit?: string): string => {
  if (!unit) return 'Piece';
  const u = unit.trim().toLowerCase();
  if (u === 'piece' || u === 'pieces' || u === 'pcs' || u === 'pc') return 'Piece';
  if (u === 'meter' || u === 'mtr' || u === 'm') return 'Meter';
  if (u === 'kilogram' || u === 'kg' || u === 'kgs') return 'Kilogram';
  if (u === 'liter' || u === 'litre' || u === 'ltr' || u === 'l') return 'Liter';
  if (u === 'dozen' || u === 'dzn') return 'Dozen';
  if (u === 'carton' || u === 'ctn') return 'Carton';
  if (u === 'packet' || u === 'pk' || u === 'pkt') return 'Packet';
  if (u === 'box') return 'Box';
  if (u === 'set') return 'Set';
  if (u === 'roll') return 'Roll';
  if (u === 'foot' || u === 'ft') return 'Foot';
  if (u === 'yard' || u === 'yd') return 'Yard';
  return unit.trim();
};

export default function AddInventoryStock({ onBack, initialProduct }: AddInventoryStockProps) {
  const { storeId } = useAuth();

  // Data sources
  const [products, setProducts] = useState<Product[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [allStoreSerials, setAllStoreSerials] = useState<StoreSerialNumber[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Selected product & batch fields
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(initialProduct || null);
  const [productSearch, setProductSearch] = useState('');
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const [purchasePriceInput, setPurchasePriceInput] = useState<number>(0);
  const [salePriceInput, setSalePriceInput] = useState<number>(0);
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [showExistingSerials, setShowExistingSerials] = useState(false);

  // Vendor payment & settlement state
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [paymentDone, setPaymentDone] = useState<number | ''>('');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'Online'>('Cash');
  const [selectedBankAccNumber, setSelectedBankAccNumber] = useState<string>('');
  const [paymentNotes, setPaymentNotes] = useState<string>('');

  // Serial numbers management
  const [serialNumbersList, setSerialNumbersList] = useState<string[]>([]);
  const [forceAddedSerials, setForceAddedSerials] = useState<Set<string>>(new Set());
  const [inputMode, setInputMode] = useState<'single' | 'bulk' | 'sequence'>('single');

  // Force Add & Audit Modal state
  const [showForceAddModal, setShowForceAddModal] = useState(false);
  const [auditSerialTarget, setAuditSerialTarget] = useState('');
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditDetails, setAuditDetails] = useState<{
    serial: string;
    inStock: { found: boolean; status?: string; productName?: string; isAvailable: boolean };
    inSales: { found: boolean; details: string[] };
    inReturns: { found: boolean; details: string[] };
    inQuotations: { found: boolean; details: string[] };
  } | null>(null);
  
  // Single scan mode
  const [singleSerial, setSingleSerial] = useState('');
  const [singleSerialWarning, setSingleSerialWarning] = useState<string | null>(null);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const singleInputRef = useRef<HTMLInputElement>(null);

  // Bulk mode
  const [bulkInput, setBulkInput] = useState('');

  // Sequence generator mode
  const [seqPrefix, setSeqPrefix] = useState('SN-');
  const [seqStart, setSeqStart] = useState('1001');
  const [seqCount, setSeqCount] = useState('10');

  // Manual quantity intake (for non-piece products: meter, kg, liter, etc.)
  const [manualQuantity, setManualQuantity] = useState<number | ''>('');
  const manualQuantityInputRef = useRef<HTMLInputElement>(null);

  // Search filter inside added list
  const [listFilter, setListFilter] = useState('');
  const [saving, setSaving] = useState(false);

  const productDropdownRef = useRef<HTMLDivElement>(null);

  // 1. Fetch Products
  useEffect(() => {
    if (!storeId) return;

    const q = query(collection(db, 'products'), where('storeId', '==', storeId));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data: Product[] = [];
      snapshot.forEach((docSnap) => {
        data.push({ id: docSnap.id, ...docSnap.data() } as Product);
      });
      data.sort((a, b) => a.name.localeCompare(b.name));
      setProducts(data);
      setLoadingData(false);

      // If initial product was provided, sync its up-to-date state
      if (initialProduct) {
        const found = data.find(p => p.id === initialProduct.id);
        if (found) {
          setSelectedProduct(found);
          setPurchasePriceInput(found.purchasePrice || 0);
          setSalePriceInput(found.salePrice || 0);
        }
      }
    }, (error) => {
      console.error('Error fetching products:', error);
      setLoadingData(false);
    });

    return () => unsubscribe();
  }, [storeId]);

  // 2. Fetch Vendors
  useEffect(() => {
    if (!storeId) return;

    const q = query(collection(db, 'vendors'), where('storeId', '==', storeId));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data: Vendor[] = [];
      snapshot.forEach((docSnap) => {
        data.push({ id: docSnap.id, ...docSnap.data() } as Vendor);
      });
      data.sort((a, b) => a.companyName.localeCompare(b.companyName));
      setVendors(data);
    }, (error) => {
      console.error('Error fetching vendors:', error);
    });

    return () => unsubscribe();
  }, [storeId]);

  // 3. Fetch Serial Numbers for duplicate detection & verification
  useEffect(() => {
    if (!storeId) return;

    const q = query(collection(db, 'serialNumbers'), where('storeId', '==', storeId));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data: StoreSerialNumber[] = [];
      snapshot.forEach((docSnap) => {
        data.push({ id: docSnap.id, ...docSnap.data() } as StoreSerialNumber);
      });
      setAllStoreSerials(data);
    }, (error) => {
      console.error('Error fetching serial numbers:', error);
    });

    return () => unsubscribe();
  }, [storeId]);

  // 4. Fetch Store Bank Accounts
  useEffect(() => {
    if (!storeId) return;

    const storeRef = doc(db, 'stores', storeId);
    const unsubscribe = onSnapshot(storeRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.bankAccounts)) {
          const loadedAccounts: BankAccount[] = data.bankAccounts.map((item: any) => {
            if (typeof item === 'string') {
              return { bankName: 'Bank', accountNumber: item, openingBalance: 0, balance: 0 };
            }
            const opBal = typeof item.openingBalance === 'number' ? item.openingBalance : (parseFloat(item.openingBalance) || 0);
            const curBal = typeof item.balance === 'number' ? item.balance : (parseFloat(item.balance) || opBal);
            return {
              bankName: item.bankName || 'Bank',
              accountNumber: item.accountNumber || '',
              accountTitle: item.accountTitle || '',
              openingBalance: opBal,
              balance: curBal
            };
          });
          setBankAccounts(loadedAccounts);
          if (loadedAccounts.length > 0 && !selectedBankAccNumber) {
            setSelectedBankAccNumber(loadedAccounts[0].accountNumber);
          }
        }
      }
    }, (error) => {
      console.error('Error fetching store details:', error);
    });

    return () => unsubscribe();
  }, [storeId]);

  // Handle clicking outside product dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (productDropdownRef.current && !productDropdownRef.current.contains(event.target as Node)) {
        setIsProductDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // When a product is selected, initialize pricing
  const handleSelectProduct = (product: Product) => {
    setSelectedProduct(product);
    setPurchasePriceInput(product.purchasePrice || 0);
    setSalePriceInput(product.salePrice || 0);
    setIsProductDropdownOpen(false);
    setProductSearch('');
    setManualQuantity('');
    setSerialNumbersList([]);

    // Automatically focus the appropriate input based on product type
    setTimeout(() => {
      if (isProductWithSerials(product)) {
        singleInputRef.current?.focus();
      } else {
        manualQuantityInputRef.current?.focus();
      }
    }, 150);
  };

  // Check if a serial already exists in current batch or Firestore
  const checkDuplicateSerial = (serial: string): { isDup: boolean; reason?: string; existingDoc?: StoreSerialNumber } => {
    const trimmed = serial.trim().toLowerCase();
    if (!trimmed) return { isDup: true, reason: 'Empty serial number' };

    // In current addition batch
    if (serialNumbersList.some(s => s.toLowerCase() === trimmed)) {
      return { isDup: true, reason: 'Already in current batch' };
    }

    // In store's Firestore serialNumbers collection
    const existing = allStoreSerials.find(s => s.serialNumber.toLowerCase() === trimmed);
    if (existing) {
      if (existing.productId === selectedProduct?.id) {
        return { isDup: true, reason: `Already registered for this product (${existing.status || 'Available'})`, existingDoc: existing };
      } else {
        return { isDup: true, reason: `Already assigned to another product (${existing.productName || 'Unknown'})`, existingDoc: existing };
      }
    }

    return { isDup: false };
  };

  // Audit a serial across store database, sales invoices, return records, and quotations
  const runSerialAudit = async (snToAudit: string) => {
    const cleanSn = snToAudit.trim();
    if (!cleanSn || !storeId) return;

    setIsAuditing(true);
    try {
      // 1. Check Store Serial Database (allStoreSerials)
      const existingInDb = allStoreSerials.find(s => s.serialNumber.toLowerCase() === cleanSn.toLowerCase());
      const stockInfo = {
        found: !!existingInDb,
        status: existingInDb?.status || 'Unknown',
        productName: existingInDb?.productName || (existingInDb?.productId === selectedProduct?.id ? selectedProduct?.name : 'Another Product'),
        isAvailable: existingInDb?.status === 'Available'
      };

      // 2. Check Sales Invoices and Return Records
      const salesQuery = query(collection(db, 'sales'), where('storeId', '==', storeId));
      const salesSnap = await getDocs(salesQuery);
      const matchedSales: string[] = [];
      const matchedReturns: string[] = [];

      salesSnap.forEach(docSnap => {
        const saleData = docSnap.data();
        const invoiceNo = saleData.invoiceNo || docSnap.id;
        const customer = saleData.customerName || 'Customer';
        const dateStr = saleData.createdAt?.toDate ? saleData.createdAt.toDate().toLocaleDateString() : '';

        const items = Array.isArray(saleData.items) ? saleData.items : [];
        for (const item of items) {
          const serialsInItem = Array.isArray(item.selectedSerials) ? item.selectedSerials : [];
          if (serialsInItem.some((s: string) => s && s.toLowerCase() === cleanSn.toLowerCase())) {
            matchedSales.push(`Invoice #${invoiceNo} (${customer}${dateStr ? `, ${dateStr}` : ''})`);
          }
          if (item.returnQuantity && item.returnQuantity > 0) {
            const retSerials = Array.isArray(item.returnedSerials) ? item.returnedSerials : [];
            if (retSerials.some((s: string) => s && s.toLowerCase() === cleanSn.toLowerCase())) {
              matchedReturns.push(`Return in Invoice #${invoiceNo} (${dateStr})`);
            }
          }
        }
      });

      // 3. Check Quotations
      const quotesQuery = query(collection(db, 'quotations'), where('storeId', '==', storeId));
      const quotesSnap = await getDocs(quotesQuery);
      const matchedQuotes: string[] = [];

      quotesSnap.forEach(docSnap => {
        const quoteData = docSnap.data();
        const quoteNo = quoteData.quotationNo || docSnap.id;
        const customer = quoteData.customerName || 'Customer';
        const dateStr = quoteData.createdAt?.toDate ? quoteData.createdAt.toDate().toLocaleDateString() : '';

        const items = Array.isArray(quoteData.items) ? quoteData.items : [];
        for (const item of items) {
          const serialsInItem = Array.isArray(item.selectedSerials) ? item.selectedSerials : [];
          if (serialsInItem.some((s: string) => s && s.toLowerCase() === cleanSn.toLowerCase())) {
            matchedQuotes.push(`Quotation #${quoteNo} (${customer}${dateStr ? `, ${dateStr}` : ''})`);
          }
        }
      });

      setAuditDetails({
        serial: cleanSn,
        inStock: stockInfo,
        inSales: { found: matchedSales.length > 0, details: matchedSales },
        inReturns: { found: matchedReturns.length > 0, details: matchedReturns },
        inQuotations: { found: matchedQuotes.length > 0, details: matchedQuotes }
      });
    } catch (err) {
      console.error('Audit serial error:', err);
      toast.error('Could not complete serial audit check');
    } finally {
      setIsAuditing(false);
    }
  };

  // Force Add a serial number into the intake list, bypassing duplicate check
  const handleForceAddSerial = (snToForce: string) => {
    const trimmed = snToForce.trim();
    if (!trimmed) return;

    if (!selectedProduct) {
      playScanBeep('error');
      toast.warning('Please select a product first');
      return;
    }

    if (serialNumbersList.some(s => s.toLowerCase() === trimmed.toLowerCase())) {
      playScanBeep('error');
      toast.warning(`Serial "${trimmed}" is already in the current intake list.`);
      return;
    }

    playScanBeep('success');
    setSerialNumbersList(prev => [trimmed, ...prev]);
    setForceAddedSerials(prev => {
      const next = new Set(prev);
      next.add(trimmed);
      return next;
    });

    toast.success(`Serial "${trimmed}" force-added to inventory stock!`);

    // Reset single input & warning & modal
    setSingleSerial('');
    setSingleSerialWarning(null);
    setShowForceAddModal(false);
    setAuditSerialTarget('');
    setAuditDetails(null);

    setTimeout(() => {
      singleInputRef.current?.focus();
    }, 50);
  };

  // Real-time check on single serial input
  const handleSingleSerialChange = (val: string) => {
    setSingleSerial(val);
    if (!val.trim()) {
      setSingleSerialWarning(null);
      return;
    }
    const check = checkDuplicateSerial(val);
    if (check.isDup && check.reason) {
      setSingleSerialWarning(check.reason);
    } else {
      setSingleSerialWarning(null);
    }
  };

  // Add single serial via hardware barcode scanner or input
  const handleAddSingleSerial = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = singleSerial.trim();
    if (!trimmed) return;

    if (!selectedProduct) {
      playScanBeep('error');
      toast.warning('Please select a product first');
      return;
    }

    const check = checkDuplicateSerial(trimmed);
    if (check.isDup) {
      playScanBeep('error');
      if (check.reason?.includes('Already registered') || check.reason?.includes('Already assigned')) {
        toast.error(`Cannot add: ${check.reason}. Click "Force Add" or "Add Stock Manually by Force" to override.`);
        setSingleSerialWarning(check.reason);
      } else {
        toast.error(`Cannot add: ${check.reason}`);
      }
      return;
    }

    playScanBeep('success');
    setSerialNumbersList(prev => [trimmed, ...prev]);
    setSingleSerial('');
    setSingleSerialWarning(null);
    toast.success(`Serial ${trimmed} added`);

    // Keep input focused for continuous scanning with USB/Bluetooth barcode guns
    singleInputRef.current?.focus();
  };

  // Handle serial scanned via device camera
  const handleCameraScan = (scannedText: string): boolean => {
    if (!selectedProduct) {
      playScanBeep('error');
      toast.warning('Please select a product first');
      return false;
    }

    const trimmed = scannedText.trim();
    if (!trimmed) return false;

    const check = checkDuplicateSerial(trimmed);
    if (check.isDup) {
      playScanBeep('error');
      setSingleSerial(trimmed);
      if (check.reason) setSingleSerialWarning(check.reason);
      toast.error(`Cannot add "${trimmed}": ${check.reason}. Use "Force Add" button to add stock manually by force.`);
      return false;
    }

    playScanBeep('success');
    setSerialNumbersList(prev => [trimmed, ...prev]);
    toast.success(`Scanned serial "${trimmed}" added!`);
    return true;
  };

  // Add bulk serials from paste
  const handleAddBulkSerials = () => {
    if (!selectedProduct) {
      toast.warning('Please select a product first');
      return;
    }

    if (!bulkInput.trim()) {
      toast.warning('Please paste serial numbers into the box');
      return;
    }

    // Split by newlines, commas, semicolons, tabs, or spaces
    const candidates = bulkInput
      .split(/[\r\n,;\t]+/)
      .map(s => s.trim())
      .filter(Boolean);

    if (candidates.length === 0) {
      toast.warning('No valid serial numbers found in text');
      return;
    }

    const validSerials: string[] = [];
    let duplicateCount = 0;

    candidates.forEach(candidate => {
      // Check duplicate against currently accumulated list and batch
      const alreadyInPending = validSerials.some(s => s.toLowerCase() === candidate.toLowerCase()) ||
        serialNumbersList.some(s => s.toLowerCase() === candidate.toLowerCase());
      
      const existsInStore = allStoreSerials.some(s => s.serialNumber.toLowerCase() === candidate.toLowerCase());

      if (alreadyInPending || existsInStore) {
        duplicateCount++;
      } else {
        validSerials.push(candidate);
      }
    });

    if (validSerials.length > 0) {
      setSerialNumbersList(prev => [...validSerials, ...prev]);
      setBulkInput('');
      toast.success(
        `Added ${validSerials.length} serial numbers${duplicateCount > 0 ? ` (${duplicateCount} duplicates skipped)` : ''}`
      );
    } else {
      toast.warning(`All ${candidates.length} serial numbers were duplicates and skipped`);
    }
  };

  // Generate sequence serials
  const handleGenerateSequence = () => {
    if (!selectedProduct) {
      toast.warning('Please select a product first');
      return;
    }

    const startNum = parseInt(seqStart, 10);
    const count = parseInt(seqCount, 10);

    if (isNaN(startNum) || isNaN(count) || count <= 0) {
      toast.error('Please enter valid starting number and count');
      return;
    }

    if (count > 200) {
      toast.warning('Maximum 200 sequential serials can be generated at once');
      return;
    }

    const padLength = seqStart.length;
    const generated: string[] = [];
    let duplicateCount = 0;

    for (let i = 0; i < count; i++) {
      const numStr = String(startNum + i).padStart(padLength, '0');
      const serial = `${seqPrefix.trim()}${numStr}`;
      
      const alreadyInPending = generated.some(s => s.toLowerCase() === serial.toLowerCase()) ||
        serialNumbersList.some(s => s.toLowerCase() === serial.toLowerCase());
      
      const existsInStore = allStoreSerials.some(s => s.serialNumber.toLowerCase() === serial.toLowerCase());

      if (alreadyInPending || existsInStore) {
        duplicateCount++;
      } else {
        generated.push(serial);
      }
    }

    if (generated.length > 0) {
      setSerialNumbersList(prev => [...generated, ...prev]);
      toast.success(
        `Generated ${generated.length} serials${duplicateCount > 0 ? ` (${duplicateCount} duplicates skipped)` : ''}`
      );
    } else {
      toast.warning('All generated serials already exist in the store');
    }
  };

  // Remove one serial
  const handleRemoveSerial = (indexToRemove: number) => {
    const snToRemove = serialNumbersList[indexToRemove];
    setSerialNumbersList(prev => prev.filter((_, i) => i !== indexToRemove));
    if (snToRemove) {
      setForceAddedSerials(prev => {
        const next = new Set(prev);
        next.delete(snToRemove);
        return next;
      });
    }
  };

  // Clear all entered serials
  const handleClearAllSerials = () => {
    if (serialNumbersList.length === 0) return;
    if (window.confirm('Clear all entered serial numbers for this batch?')) {
      setSerialNumbersList([]);
      setForceAddedSerials(new Set());
      toast.info('Cleared serial numbers list');
    }
  };

  // Final Submit to add inventory stock
  const handleSubmitStock = async () => {
    if (!selectedProduct) {
      toast.error('Please select a product');
      return;
    }

    if (!storeId) {
      toast.error('Store ID not found. Please re-login.');
      return;
    }

    const isSerialized = isProductWithSerials(selectedProduct);
    const unitName = getUnitDisplayName(selectedProduct.unit);
    const unitDisplay = selectedProduct.unit || unitName;

    if (isSerialized) {
      if (serialNumbersList.length === 0) {
        toast.error('Please add at least one serial number to increment stock');
        return;
      }
    } else {
      const numQty = typeof manualQuantity === 'number' ? manualQuantity : parseFloat(manualQuantity as string);
      if (isNaN(numQty) || numQty <= 0) {
        toast.error(`Please enter a valid quantity greater than 0 ${unitDisplay} to add stock`);
        return;
      }
    }

    setSaving(true);
    const quantityAdded = isSerialized 
      ? serialNumbersList.length 
      : (typeof manualQuantity === 'number' ? manualQuantity : parseFloat(manualQuantity as string));
    const previousStock = selectedProduct.stock || 0;
    const newStock = previousStock + quantityAdded;
    const selectedVendor = vendors.find(v => v.id === selectedVendorId);

    // Vendor Financials & Payment Record Calculations
    const totalBatchCost = Number((quantityAdded * purchasePriceInput).toFixed(2));
    const enteredPaymentDone = paymentDone === '' ? 0 : (typeof paymentDone === 'number' ? paymentDone : (parseFloat(paymentDone) || 0));
    const actualPaymentDone = Number(enteredPaymentDone.toFixed(2));
    const actualRemaining = Math.max(0, Number((totalBatchCost - actualPaymentDone).toFixed(2)));
    const matchedBank = bankAccounts.find(b => b.accountNumber === selectedBankAccNumber);

    const applyVendorPaymentToBatch = async (batchInstance: any) => {
      if (!selectedVendor || !selectedVendorId) return;

      const vendorRef = doc(db, 'vendors', selectedVendorId);
      const prevBal = typeof selectedVendor.balance === 'number' ? selectedVendor.balance : (parseFloat(selectedVendor.balance as any) || 0);
      const prevPurchases = typeof selectedVendor.totalPurchases === 'number' ? selectedVendor.totalPurchases : 0;
      const prevPaid = typeof selectedVendor.totalPaid === 'number' ? selectedVendor.totalPaid : 0;
      const prevRemaining = typeof selectedVendor.remainingAmount === 'number' ? selectedVendor.remainingAmount : prevBal;

      const newTotalPurchases = Number((prevPurchases + totalBatchCost).toFixed(2));
      const newTotalPaid = Number((prevPaid + actualPaymentDone).toFixed(2));
      const newRemainingAmount = Number((prevRemaining + actualRemaining).toFixed(2));
      const newBalance = Number((prevBal + actualRemaining).toFixed(2));

      // 1. Update vendor document with updated payment done, remaining amount, and balances
      batchInstance.update(vendorRef, {
        balance: newBalance,
        remainingAmount: newRemainingAmount,
        totalPurchases: newTotalPurchases,
        totalPaid: newTotalPaid,
        lastPaymentAmount: actualPaymentDone,
        lastPaymentDate: serverTimestamp(),
        lastPurchaseCost: totalBatchCost,
        lastPurchaseDate: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      // 2. Vendor payment record in vendor subcollection
      const vendorPaymentSubRef = doc(collection(db, 'vendors', selectedVendorId, 'payments'));
      batchInstance.set(vendorPaymentSubRef, {
        storeId,
        vendorId: selectedVendorId,
        vendorName: selectedVendor.companyName || selectedVendor.name || '',
        type: 'Stock Purchase',
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        productBrand: selectedProduct.brand,
        productModelNumber: selectedProduct.modelNumber,
        quantity: quantityAdded,
        unit: unitDisplay,
        purchasePrice: purchasePriceInput,
        totalAmount: totalBatchCost,
        paymentDone: actualPaymentDone,
        remainingAmount: actualRemaining,
        paymentStatus: actualRemaining === 0 ? 'Paid' : (actualPaymentDone > 0 ? 'Partially Paid' : 'Pending'),
        paymentMode: actualPaymentDone > 0 ? paymentMode : 'Credit',
        bankAccountNumber: (actualPaymentDone > 0 && paymentMode === 'Online' && selectedBankAccNumber) ? selectedBankAccNumber : null,
        bankName: (actualPaymentDone > 0 && paymentMode === 'Online' && matchedBank) ? matchedBank.bankName : null,
        referenceNumber: referenceNumber.trim() || null,
        notes: paymentNotes.trim() || null,
        date: new Date().toISOString(),
        createdAt: serverTimestamp()
      });

      // 3. Top-level vendorPayments record for store-wide auditing
      const vendorPaymentTopRef = doc(collection(db, 'vendorPayments'));
      batchInstance.set(vendorPaymentTopRef, {
        storeId,
        vendorId: selectedVendorId,
        vendorName: selectedVendor.companyName || selectedVendor.name || '',
        type: 'Stock Purchase',
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        productBrand: selectedProduct.brand,
        productModelNumber: selectedProduct.modelNumber,
        quantity: quantityAdded,
        unit: unitDisplay,
        purchasePrice: purchasePriceInput,
        totalAmount: totalBatchCost,
        paymentDone: actualPaymentDone,
        remainingAmount: actualRemaining,
        paymentStatus: actualRemaining === 0 ? 'Paid' : (actualPaymentDone > 0 ? 'Partially Paid' : 'Pending'),
        paymentMode: actualPaymentDone > 0 ? paymentMode : 'Credit',
        bankAccountNumber: (actualPaymentDone > 0 && paymentMode === 'Online' && selectedBankAccNumber) ? selectedBankAccNumber : null,
        bankName: (actualPaymentDone > 0 && paymentMode === 'Online' && matchedBank) ? matchedBank.bankName : null,
        referenceNumber: referenceNumber.trim() || null,
        notes: paymentNotes.trim() || null,
        date: new Date().toISOString(),
        createdAt: serverTimestamp()
      });

      // 4. Deduct from store bank account if online payment done
      if (storeId && actualPaymentDone > 0 && paymentMode === 'Online' && selectedBankAccNumber) {
        const storeRef = doc(db, 'stores', storeId);
        const storeSnap = await getDoc(storeRef);
        if (storeSnap.exists()) {
          const storeData = storeSnap.data();
          let currentAccounts = Array.isArray(storeData.bankAccounts) ? [...storeData.bankAccounts] : [];
          let bankChanged = false;
          currentAccounts = currentAccounts.map((acc: any) => {
            if (acc.accountNumber === selectedBankAccNumber) {
              bankChanged = true;
              const curBal = typeof acc.balance === 'number' ? acc.balance : (parseFloat(acc.balance) || 0);
              return {
                ...acc,
                balance: Number((curBal - actualPaymentDone).toFixed(2))
              };
            }
            return acc;
          });
          if (bankChanged) {
            batchInstance.update(storeRef, {
              bankAccounts: currentAccounts,
              updatedAt: serverTimestamp()
            });
          }
        }
      }
    };

    try {
      if (isSerialized) {
        // Execute in batches of 400 to respect Firestore 500 limit
        const chunkSize = 400;
        for (let i = 0; i < serialNumbersList.length; i += chunkSize) {
          const chunk = serialNumbersList.slice(i, i + chunkSize);
          const batch = writeBatch(db);

          chunk.forEach(sn => {
            const existingDoc = allStoreSerials.find(s => s.serialNumber.toLowerCase() === sn.toLowerCase());
            const isForced = forceAddedSerials.has(sn);

            const vendorDisplayName = selectedVendor ? (selectedVendor.companyName || selectedVendor.name || null) : null;

            if (existingDoc && existingDoc.id) {
              const serialDocRef = doc(db, 'serialNumbers', existingDoc.id);
              batch.set(serialDocRef, {
                productId: selectedProduct.id,
                productName: selectedProduct.name,
                productBrand: selectedProduct.brand,
                productModelNumber: selectedProduct.modelNumber,
                storeId,
                serialNumber: sn,
                status: 'Available',
                purchasePrice: purchasePriceInput,
                salePrice: salePriceInput,
                vendorId: selectedVendorId || null,
                vendorName: vendorDisplayName,
                referenceNumber: referenceNumber.trim() || null,
                forcedRestock: isForced,
                updatedAt: serverTimestamp()
              }, { merge: true });
            } else {
              const serialDocRef = doc(collection(db, 'serialNumbers'));
              batch.set(serialDocRef, {
                productId: selectedProduct.id,
                productName: selectedProduct.name,
                productBrand: selectedProduct.brand,
                productModelNumber: selectedProduct.modelNumber,
                storeId,
                serialNumber: sn,
                status: 'Available',
                purchasePrice: purchasePriceInput,
                salePrice: salePriceInput,
                vendorId: selectedVendorId || null,
                vendorName: vendorDisplayName,
                referenceNumber: referenceNumber.trim() || null,
                forcedRestock: isForced,
                createdAt: serverTimestamp()
              });
            }
          });

          // In first batch, also update product doc, vendor balance & payments, and add inventory log
          if (i === 0) {
            const productRef = doc(db, 'products', selectedProduct.id);
            const vendorDisplayName = selectedVendor ? (selectedVendor.companyName || selectedVendor.name || null) : null;
            const currentVendorIds: string[] = Array.isArray((selectedProduct as any).vendorIds)
              ? [...(selectedProduct as any).vendorIds]
              : ((selectedProduct as any).vendorId ? [(selectedProduct as any).vendorId] : []);
            if (selectedVendorId && !currentVendorIds.includes(selectedVendorId)) {
              currentVendorIds.push(selectedVendorId);
            }
            const currentVendorNames: string[] = Array.isArray((selectedProduct as any).vendorNames)
              ? [...(selectedProduct as any).vendorNames]
              : ((selectedProduct as any).vendorName ? [(selectedProduct as any).vendorName] : []);
            if (vendorDisplayName && !currentVendorNames.includes(vendorDisplayName)) {
              currentVendorNames.push(vendorDisplayName);
            }

            batch.update(productRef, {
              stock: newStock,
              purchasePrice: purchasePriceInput,
              salePrice: salePriceInput,
              ...(selectedVendorId ? { 
                vendorId: selectedVendorId, 
                vendorName: vendorDisplayName,
                vendorIds: currentVendorIds,
                vendorNames: currentVendorNames
              } : {}),
              updatedAt: serverTimestamp()
            });

            await applyVendorPaymentToBatch(batch);

            const logRef = doc(collection(db, 'inventoryLogs'));
            batch.set(logRef, {
              storeId,
              productId: selectedProduct.id,
              productName: selectedProduct.name,
              productBrand: selectedProduct.brand,
              productModelNumber: selectedProduct.modelNumber,
              unit: unitDisplay,
              quantityAdded,
              serialNumbers: serialNumbersList,
              isManualStock: false,
              previousStock,
              newStock,
              purchasePrice: purchasePriceInput,
              salePrice: salePriceInput,
              vendorId: selectedVendorId || null,
              vendorName: vendorDisplayName,
              referenceNumber: referenceNumber.trim() || null,
              totalCost: totalBatchCost,
              paymentDone: actualPaymentDone,
              remainingAmount: actualRemaining,
              paymentStatus: actualRemaining === 0 ? 'Paid' : (actualPaymentDone > 0 ? 'Partially Paid' : 'Pending'),
              paymentMode: actualPaymentDone > 0 ? paymentMode : 'Credit',
              bankAccountNumber: (actualPaymentDone > 0 && paymentMode === 'Online' && selectedBankAccNumber) ? selectedBankAccNumber : null,
              bankName: (actualPaymentDone > 0 && paymentMode === 'Online' && matchedBank) ? matchedBank.bankName : null,
              paymentNotes: paymentNotes.trim() || null,
              createdAt: serverTimestamp()
            });
          }

          await batch.commit();
        }

        if (selectedVendor) {
          toast.success(`Successfully added ${quantityAdded} serialized units to ${selectedProduct.name}! Vendor ${selectedVendor.companyName}: Payment Done PKR ${actualPaymentDone.toLocaleString()}, Remaining PKR ${actualRemaining.toLocaleString()}`);
        } else {
          toast.success(`Successfully added ${quantityAdded} serialized units to ${selectedProduct.name}!`);
        }
      } else {
        // Direct manual quantity stock intake for non-piece units (meter, kg, liter, etc.)
        const batch = writeBatch(db);
        const productRef = doc(db, 'products', selectedProduct.id);
        const vendorDisplayName = selectedVendor ? (selectedVendor.companyName || selectedVendor.name || null) : null;
        const currentVendorIds: string[] = Array.isArray((selectedProduct as any).vendorIds)
          ? [...(selectedProduct as any).vendorIds]
          : ((selectedProduct as any).vendorId ? [(selectedProduct as any).vendorId] : []);
        if (selectedVendorId && !currentVendorIds.includes(selectedVendorId)) {
          currentVendorIds.push(selectedVendorId);
        }
        const currentVendorNames: string[] = Array.isArray((selectedProduct as any).vendorNames)
          ? [...(selectedProduct as any).vendorNames]
          : ((selectedProduct as any).vendorName ? [(selectedProduct as any).vendorName] : []);
        if (vendorDisplayName && !currentVendorNames.includes(vendorDisplayName)) {
          currentVendorNames.push(vendorDisplayName);
        }

        batch.update(productRef, {
          stock: newStock,
          purchasePrice: purchasePriceInput,
          salePrice: salePriceInput,
          ...(selectedVendorId ? { 
            vendorId: selectedVendorId, 
            vendorName: vendorDisplayName,
            vendorIds: currentVendorIds,
            vendorNames: currentVendorNames
          } : {}),
          updatedAt: serverTimestamp()
        });

        await applyVendorPaymentToBatch(batch);

        const logRef = doc(collection(db, 'inventoryLogs'));
        batch.set(logRef, {
          storeId,
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          productBrand: selectedProduct.brand,
          productModelNumber: selectedProduct.modelNumber,
          unit: unitDisplay,
          quantityAdded,
          serialNumbers: [],
          isManualStock: true,
          previousStock,
          newStock,
          purchasePrice: purchasePriceInput,
          salePrice: salePriceInput,
          vendorId: selectedVendorId || null,
          vendorName: selectedVendor?.companyName || null,
          referenceNumber: referenceNumber.trim() || null,
          totalCost: totalBatchCost,
          paymentDone: actualPaymentDone,
          remainingAmount: actualRemaining,
          paymentStatus: actualRemaining === 0 ? 'Paid' : (actualPaymentDone > 0 ? 'Partially Paid' : 'Pending'),
          paymentMode: actualPaymentDone > 0 ? paymentMode : 'Credit',
          bankAccountNumber: (actualPaymentDone > 0 && paymentMode === 'Online' && selectedBankAccNumber) ? selectedBankAccNumber : null,
          bankName: (actualPaymentDone > 0 && paymentMode === 'Online' && matchedBank) ? matchedBank.bankName : null,
          paymentNotes: paymentNotes.trim() || null,
          createdAt: serverTimestamp()
        });

        await batch.commit();
        if (selectedVendor) {
          toast.success(`Successfully added ${quantityAdded} ${unitDisplay} to ${selectedProduct.name}! Vendor ${selectedVendor.companyName}: Payment Done PKR ${actualPaymentDone.toLocaleString()}, Remaining PKR ${actualRemaining.toLocaleString()}`);
        } else {
          toast.success(`Successfully added ${quantityAdded} ${unitDisplay} to ${selectedProduct.name}! (Cost: PKR ${(quantityAdded * purchasePriceInput).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`);
        }
      }

      onBack();
    } catch (error: any) {
      console.error('Error adding inventory stock:', error);
      toast.error(`Failed to add stock: ${error?.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  // Filter products for search
  const filteredProducts = products.filter(p => {
    const q = productSearch.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.modelNumber.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  // Filter serials list inside review
  const displayedSerials = serialNumbersList.filter(s => 
    s.toLowerCase().includes(listFilter.toLowerCase())
  );

  // Existing serials for selected product
  const existingProductSerials = selectedProduct 
    ? allStoreSerials.filter(s => s.productId === selectedProduct.id && s.status === 'Available')
    : [];

  const isSerialized = isProductWithSerials(selectedProduct);
  const unitName = selectedProduct ? getUnitDisplayName(selectedProduct.unit) : 'Piece';
  const unitDisplay = selectedProduct?.unit || unitName;
  const numManualQty = typeof manualQuantity === 'number' ? manualQuantity : (parseFloat(manualQuantity as string) || 0);
  const quantityToAdd = isSerialized ? serialNumbersList.length : numManualQty;
  const currentStock = selectedProduct?.stock || 0;
  const newStockTotal = currentStock + quantityToAdd;

  // Selected Vendor & Payment Record Calculations
  const selectedVendor = vendors.find(v => v.id === selectedVendorId);
  const totalBatchCost = Number((quantityToAdd * purchasePriceInput).toFixed(2));
  const enteredPaymentDone = paymentDone === '' ? 0 : (typeof paymentDone === 'number' ? paymentDone : (parseFloat(paymentDone) || 0));
  const remainingAmount = Math.max(0, Number((totalBatchCost - enteredPaymentDone).toFixed(2)));
  const currentVendorBalance = selectedVendor 
    ? (selectedVendor.remainingAmount !== undefined ? selectedVendor.remainingAmount : (selectedVendor.balance || 0)) 
    : 0;
  const updatedVendorBalance = currentVendorBalance + remainingAmount;
  const matchedBank = bankAccounts.find(b => b.accountNumber === selectedBankAccNumber);

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-200">
      {/* Full-Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="h-12 w-12 rounded-xl bg-emerald-50 border border-emerald-100 text-[#0a382c] flex items-center justify-center shadow-xs">
            {selectedProduct && !isSerialized ? (
              unitName === 'Meter' || unitName === 'Foot' || unitName === 'Yard' ? (
                <Ruler className="w-6 h-6" />
              ) : unitName === 'Kilogram' ? (
                <Scale className="w-6 h-6" />
              ) : (
                <Boxes className="w-6 h-6" />
              )
            ) : (
              <PackagePlus className="w-6 h-6" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                Add Inventory Stock
              </h1>
              <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                !selectedProduct 
                  ? 'bg-emerald-100 text-[#0a382c]' 
                  : isSerialized 
                    ? 'bg-emerald-100 text-[#0a382c]' 
                    : 'bg-amber-100 text-amber-900'
              }`}>
                {!selectedProduct 
                  ? 'Stock Intake' 
                  : isSerialized 
                    ? 'Product Type: Serials • Register Serial Numbers' 
                    : `Product Type: Without Serials • Manual Stock Intake (${unitDisplay})`}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {!selectedProduct 
                ? 'Select a product and add incoming stock' 
                : isSerialized 
                  ? 'Product Type: With Serials. Add incoming stock using Register Serial Numbers with unique serial tags.' 
                  : `Product Type: Without Serials. Add incoming stock using Manual Stock Intake in ${unitDisplay}. Serial numbers are not required.`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 rounded-xl border border-slate-200 transition-colors shadow-xs text-xs font-bold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Inventory
          </button>
          
          <button
            type="button"
            onClick={handleSubmitStock}
            disabled={saving || !selectedProduct || (isSerialized ? serialNumbersList.length === 0 : numManualQty <= 0)}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl shadow-md shadow-emerald-950/15 text-xs font-black transition-all disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
            ) : (
              <>
                <Check className="w-4 h-4" />
                {isSerialized 
                  ? `Confirm & Add Stock (${serialNumbersList.length} Serials)` 
                  : `Confirm & Add Stock (${numManualQty > 0 ? numManualQty : 0} ${unitDisplay})`}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Product Selection, Pricing, Vendor & Batch Overview (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          
          {/* Card 1: Product Selection */}
          <div className="glass-panel p-5 rounded-2xl bg-white space-y-4">
            <div className="flex items-center justify-between border-b border-slate-150 pb-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#0a382c]" />
                <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  1. Select Product
                </h2>
              </div>
              {selectedProduct && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProduct(null);
                    setSerialNumbersList([]);
                    setManualQuantity('');
                  }}
                  className="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                >
                  Change Product
                </button>
              )}
            </div>

            {!selectedProduct ? (
              <div className="relative" ref={productDropdownRef}>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Search Product Catalog <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Type name, brand, model, or category..."
                    className="glass-input block w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-semibold text-slate-800"
                    value={productSearch}
                    onChange={(e) => {
                      setProductSearch(e.target.value);
                      setIsProductDropdownOpen(true);
                    }}
                    onFocus={() => setIsProductDropdownOpen(true)}
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                </div>

                {isProductDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl divide-y divide-slate-100 z-50 animate-in fade-in duration-100">
                    {loadingData ? (
                      <div className="p-4 text-center text-xs text-slate-400">Loading catalog...</div>
                    ) : filteredProducts.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        No matching products found.
                      </div>
                    ) : (
                      filteredProducts.map((prod) => (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => handleSelectProduct(prod)}
                          className="w-full text-left p-3 hover:bg-emerald-50/40 transition-colors flex flex-col gap-1 cursor-pointer"
                        >
                          <div className="flex justify-between items-start">
                            <span className="font-extrabold text-xs text-slate-900">
                              {prod.brand} {prod.modelNumber}
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isProductWithSerials(prod) ? (
                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-emerald-50 text-[#0a382c] border border-emerald-200 flex items-center gap-1">
                                  <Barcode className="w-2.5 h-2.5" /> Serials
                                </span>
                              ) : (
                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
                                  <Boxes className="w-2.5 h-2.5" /> Without Serials
                                </span>
                              )}
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                                {prod.unit || 'Piece'}
                              </span>
                              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                Stock: {prod.stock || 0}
                              </span>
                            </div>
                          </div>
                          <span className="text-xs text-slate-600 font-medium truncate">{prod.name}</span>
                          <div className="flex items-center gap-3 text-[10px] text-slate-400 font-mono mt-0.5">
                            <span>Cat: {prod.category}</span>
                            <span>•</span>
                            <span>Cost: PKR {(prod.purchasePrice || 0).toLocaleString()} / {prod.unit || 'Piece'}</span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Selected Product Highlight Card */
              <div className="p-4 rounded-xl bg-[#f8faf9] border border-emerald-150/80 space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#0a382c] bg-emerald-100 px-2 py-0.5 rounded">
                        {selectedProduct.category}
                      </span>
                      {isSerialized ? (
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                          <Barcode className="w-3 h-3" /> Type: With Serials
                        </span>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 flex items-center gap-1">
                          <Boxes className="w-3 h-3" /> Type: Without Serials
                        </span>
                      )}
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                        Unit: {unitDisplay}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-slate-900 mt-1.5">
                      {selectedProduct.brand} {selectedProduct.modelNumber}
                    </h3>
                    <p className="text-xs text-slate-600 font-medium mt-0.5">
                      {selectedProduct.name}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Stock</span>
                    <div className="text-lg font-black text-[#0a382c]">
                      {selectedProduct.stock || 0} {unitDisplay}
                    </div>
                  </div>
                </div>

                {isSerialized ? (
                  <>
                    {/* Registered Serials Info Box for Pieces */}
                    <div className="pt-2 border-t border-emerald-100 flex justify-between items-center text-xs">
                      <span className="text-slate-600 font-medium flex items-center gap-1.5">
                        <Hash className="w-3.5 h-3.5 text-[#0a382c]" />
                        Registered Serials Available: <strong>{existingProductSerials.length}</strong>
                      </span>
                      {existingProductSerials.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowExistingSerials(!showExistingSerials)}
                          className="text-[11px] font-bold text-[#0a382c] hover:underline cursor-pointer"
                        >
                          {showExistingSerials ? 'Hide' : 'View Serials'}
                        </button>
                      )}
                    </div>

                    {showExistingSerials && existingProductSerials.length > 0 && (
                      <div className="p-2.5 bg-white rounded-lg border border-slate-200 max-h-36 overflow-y-auto space-y-1 animate-in fade-in duration-150">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Existing Available Serials:</p>
                        <div className="flex flex-wrap gap-1">
                          {existingProductSerials.map((s) => (
                            <span key={s.id} className="font-mono text-[11px] bg-slate-100 border border-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-semibold">
                              {s.serialNumber}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  /* Informational Callout for Non-Serialized Units */
                  <div className="pt-2.5 border-t border-amber-200/80 flex flex-col gap-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-700 font-bold flex items-center gap-1.5">
                        <Boxes className="w-3.5 h-3.5 text-amber-700" />
                        Tracking Unit: <span className="text-slate-900 font-black">{unitName} ({unitDisplay})</span>
                      </span>
                      <span className="text-[10px] font-black uppercase bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                        Manual Stock Intake
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Product Type is <strong>Without Serials</strong>. Stock is added directly as a numerical quantity using Manual Stock Intake. Serial numbers are not required.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Card 2: Batch Pricing & Vendor Reference */}
          <div className="glass-panel p-5 rounded-2xl bg-white space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-150 pb-3">
              <Building2 className="w-4 h-4 text-[#0a382c]" />
              <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                2. Pricing & Vendor Details
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="purchasePrice" className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Purchase Price (per {unitName}) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    id="purchasePrice"
                    required
                    min="0"
                    step="any"
                    placeholder={`0.00 / ${unitDisplay}`}
                    className="glass-input block w-full rounded-xl py-2 pl-3 pr-16 text-xs font-bold text-slate-800"
                    value={purchasePriceInput || ''}
                    onChange={(e) => setPurchasePriceInput(Math.max(0, parseFloat(e.target.value) || 0))}
                  />
                  <div className="absolute right-2.5 top-2 text-[10px] font-black uppercase text-slate-400 pointer-events-none">
                    PKR / {unitDisplay}
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Cost per {unitName.toLowerCase()} from supplier
                </p>
              </div>

              <div>
                <label htmlFor="salePrice" className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Sale Price (per {unitName}) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    id="salePrice"
                    required
                    min="0"
                    step="any"
                    placeholder={`0.00 / ${unitDisplay}`}
                    className="glass-input block w-full rounded-xl py-2 pl-3 pr-16 text-xs font-bold text-slate-800"
                    value={salePriceInput || ''}
                    onChange={(e) => setSalePriceInput(Math.max(0, parseFloat(e.target.value) || 0))}
                  />
                  <div className="absolute right-2.5 top-2 text-[10px] font-black uppercase text-[#0a382c] pointer-events-none">
                    PKR / {unitDisplay}
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Retail selling price per {unitName.toLowerCase()}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="vendorSelect" className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Supplier / Vendor (Optional)
                </label>
                <select
                  id="vendorSelect"
                  className="glass-input block w-full rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                  value={selectedVendorId}
                  onChange={(e) => setSelectedVendorId(e.target.value)}
                >
                  <option value="">Direct / No Vendor Specified</option>
                  {vendors.map(v => (
                    <option key={v.id} value={v.id}>{v.companyName}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="referenceNumber" className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Invoice / GRN Ref (Optional)
                </label>
                <input
                  type="text"
                  id="referenceNumber"
                  placeholder="e.g. PO-2026-081"
                  className="glass-input block w-full rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </div>
            </div>

            {/* Vendor Payment & Settlement Panel */}
            {selectedVendor && (
              <div className="mt-4 pt-4 border-t border-slate-200/80 space-y-3.5 bg-emerald-50/40 -mx-5 -mb-5 p-5 rounded-b-2xl border-emerald-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#0a382c]" />
                    <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                      Vendor Payment & Settlement
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-600">
                    Supplier: <strong className="text-slate-900">{selectedVendor.companyName || selectedVendor.name}</strong>
                  </span>
                </div>

                {/* Vendor Existing Balance Record */}
                <div className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs shadow-2xs">
                  <span className="text-slate-600 font-medium">Previous Balance / Payable:</span>
                  <span className={`font-mono font-black ${
                    currentVendorBalance > 0 ? 'text-amber-700' : 'text-slate-700'
                  }`}>
                    PKR {currentVendorBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                {/* Cost Breakdown & Payment Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Total Batch Intake Cost */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Batch Cost</span>
                    <span className="text-sm font-black font-mono text-slate-900 block">
                      PKR {totalBatchCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-[10px] text-slate-400 block truncate">
                      {quantityToAdd} {unitDisplay} × PKR {purchasePriceInput.toFixed(2)}
                    </span>
                  </div>

                  {/* Payment Done (Amount Paid Now) */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1 shadow-2xs sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <label htmlFor="paymentDoneInput" className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                        Payment Done (Amount Paid)
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPaymentDone(totalBatchCost)}
                          className="px-1.5 py-0.5 text-[9px] font-bold bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded cursor-pointer transition-colors"
                        >
                          Full Paid
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentDone(Number((totalBatchCost / 2).toFixed(2)))}
                          className="px-1.5 py-0.5 text-[9px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 rounded cursor-pointer transition-colors"
                        >
                          50%
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentDone(0)}
                          className="px-1.5 py-0.5 text-[9px] font-bold bg-rose-100 hover:bg-rose-200 text-rose-900 rounded cursor-pointer transition-colors"
                        >
                          Unpaid (Credit)
                        </button>
                      </div>
                    </div>
                    <div className="relative mt-1">
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">PKR</span>
                      <input
                        type="number"
                        id="paymentDoneInput"
                        min="0"
                        max={totalBatchCost}
                        step="any"
                        placeholder="0.00"
                        value={paymentDone}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPaymentDone(val === '' ? '' : Math.max(0, parseFloat(val) || 0));
                        }}
                        className="glass-input block w-full rounded-lg py-1.5 pl-11 pr-3 text-xs font-bold text-emerald-950"
                      />
                    </div>
                  </div>
                </div>

                {/* Remaining Amount Stat Box & Visual Status */}
                <div className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                  remainingAmount === 0 && totalBatchCost > 0
                    ? 'bg-emerald-100/70 border-emerald-300 text-emerald-950'
                    : enteredPaymentDone > 0
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-rose-50 border-rose-300 text-rose-950'
                }`}>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider block opacity-75">
                      Remaining Amount (Balance Due)
                    </span>
                    <span className="text-base font-black font-mono">
                      PKR {remainingAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                      remainingAmount === 0 && totalBatchCost > 0
                        ? 'bg-emerald-200 text-emerald-900'
                        : enteredPaymentDone > 0
                          ? 'bg-amber-200 text-amber-900'
                          : 'bg-rose-200 text-rose-900'
                    }`}>
                      {remainingAmount === 0 && totalBatchCost > 0
                        ? '✓ Fully Paid'
                        : enteredPaymentDone > 0
                          ? `Partial Payment (${((enteredPaymentDone / (totalBatchCost || 1)) * 100).toFixed(0)}%)`
                          : 'Unpaid / On Credit'}
                    </span>
                    <p className="text-[10px] opacity-75 mt-0.5">
                      {remainingAmount > 0
                        ? `PKR ${remainingAmount.toFixed(2)} will be added to vendor balance`
                        : 'Batch cost completely settled'}
                    </p>
                  </div>
                </div>

                {/* Payment Method & Bank selection (if paymentDone > 0) */}
                {enteredPaymentDone > 0 && (
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-3 shadow-2xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700">Payment Paid Via:</span>
                      <div className="flex items-center gap-3 text-xs font-semibold">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="paymentMode"
                            value="Cash"
                            checked={paymentMode === 'Cash'}
                            onChange={() => setPaymentMode('Cash')}
                            className="text-[#0a382c] focus:ring-[#0a382c]"
                          />
                          <span>Cash</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="paymentMode"
                            value="Online"
                            checked={paymentMode === 'Online'}
                            onChange={() => setPaymentMode('Online')}
                            className="text-[#0a382c] focus:ring-[#0a382c]"
                          />
                          <span>Online Bank Transfer</span>
                        </label>
                      </div>
                    </div>

                    {paymentMode === 'Online' && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          Deduct from Store Bank Account:
                        </label>
                        {bankAccounts.length > 0 ? (
                          <select
                            value={selectedBankAccNumber}
                            onChange={(e) => setSelectedBankAccNumber(e.target.value)}
                            className="glass-input block w-full rounded-lg py-1.5 px-2.5 text-xs font-semibold text-slate-800"
                          >
                            {bankAccounts.map((acc, idx) => (
                              <option key={idx} value={acc.accountNumber}>
                                {acc.bankName} - {acc.accountTitle || acc.accountNumber} (Bal: PKR {(acc.balance || 0).toFixed(2)})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-xs text-amber-600 font-medium italic">
                            No bank accounts found in Settings. Please add a bank account in Settings to record online payments.
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <input
                        type="text"
                        placeholder="Payment reference / cheque # / notes (optional)"
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                        className="glass-input block w-full rounded-lg py-1.5 px-2.5 text-xs text-slate-700"
                      />
                    </div>
                  </div>
                )}

                {/* Updated Vendor Balance Preview */}
                <div className="flex items-center justify-between text-[11px] px-2 font-medium text-slate-600 pt-1 border-t border-emerald-100">
                  <span>Vendor Outstanding after this intake:</span>
                  <span className="font-mono font-black text-slate-900">
                    PKR {updatedVendorBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Batch Stock Impact Projection */}
          <div className="glass-panel p-5 rounded-2xl bg-white space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-150 pb-3">
              <Layers className="w-4 h-4 text-[#0a382c]" />
              <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                3. Projected Stock Impact
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Current</span>
                <span className="text-base font-black text-slate-700">
                  {currentStock} <span className="text-xs font-semibold text-slate-400">{unitDisplay}</span>
                </span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] font-black text-[#0a382c] uppercase tracking-wider block">+ Adding</span>
                <span className="text-base font-black text-[#0a382c]">
                  +{quantityToAdd} <span className="text-xs font-semibold text-emerald-800">{unitDisplay}</span>
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0a382c] text-white">
                <span className="text-[10px] font-bold text-emerald-200 uppercase tracking-wider block">New Total</span>
                <span className="text-base font-black">
                  {newStockTotal} <span className="text-xs font-semibold text-emerald-300">{unitDisplay}</span>
                </span>
              </div>
            </div>

            {quantityToAdd > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Total Batch Intake Cost:</span>
                  <span className="font-bold text-slate-900 font-mono">
                    PKR {(quantityToAdd * purchasePriceInput).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Projected Retail Value:</span>
                  <span className="font-bold text-[#0a382c] font-mono">
                    PKR {(quantityToAdd * salePriceInput).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600 pt-1 border-t border-slate-200/80">
                  <span>Projected Margin / Profit:</span>
                  <span className="font-bold text-emerald-700 font-mono">
                    PKR {(quantityToAdd * (salePriceInput - purchasePriceInput)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Serial Numbers Registration or Manual Quantity Intake (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          
          <div className="glass-panel p-5 rounded-2xl bg-white space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-150 pb-3">
              <div className="flex items-center gap-2">
                {selectedProduct && !isSerialized ? (
                  unitName === 'Meter' || unitName === 'Foot' || unitName === 'Yard' ? (
                    <Ruler className="w-5 h-5 text-amber-700" />
                  ) : unitName === 'Kilogram' ? (
                    <Scale className="w-5 h-5 text-amber-700" />
                  ) : (
                    <Boxes className="w-5 h-5 text-amber-700" />
                  )
                ) : (
                  <Barcode className="w-5 h-5 text-[#0a382c]" />
                )}
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    {!selectedProduct 
                      ? 'Stock Intake' 
                      : isSerialized 
                        ? 'Register Serial Numbers' 
                        : `Manual Stock Intake (${unitDisplay})`}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {!selectedProduct
                      ? 'Select a product on the left to begin intake'
                      : isSerialized
                        ? 'Product Type: With Serials — Register serial numbers. 1 Serial = 1 Unit.'
                        : `Product Type: Without Serials — Add stock using Manual Stock Intake in ${unitDisplay}.`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {isSerialized && selectedProduct && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditSerialTarget(singleSerial.trim());
                      setShowForceAddModal(true);
                      if (singleSerial.trim()) {
                        runSerialAudit(singleSerial.trim());
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-black transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    title="Force add serial numbers if giving duplicate errors"
                  >
                    <Zap className="w-3.5 h-3.5 text-rose-600" />
                    <span>Force Add Stock</span>
                  </button>
                )}
                <span className={`px-3 py-1 rounded-full text-xs font-black ${
                  isSerialized 
                    ? 'bg-emerald-100 text-[#0a382c]' 
                    : 'bg-amber-100 text-amber-900'
                }`}>
                  {isSerialized 
                    ? `${serialNumbersList.length} Serials Ready` 
                    : `${numManualQty > 0 ? numManualQty : 0} ${unitDisplay} Ready`}
                </span>
              </div>
            </div>

            {!selectedProduct ? (
              <div className="p-10 text-center border-2 border-dashed border-slate-200 rounded-2xl space-y-3">
                <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                  <Package className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-700">No Product Selected</p>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-sm mx-auto">
                    Please choose a product on the left to activate stock intake.
                  </p>
                </div>
              </div>
            ) : !isSerialized ? (
              /* Without Serials: Manual Stock Intake Section */
              <div className="space-y-5">
                {/* Informational Guidance Callout */}
                <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-3">
                  <div className="p-2 bg-amber-100 rounded-lg text-amber-800 shrink-0 mt-0.5">
                    {unitName === 'Meter' || unitName === 'Foot' || unitName === 'Yard' ? (
                      <Ruler className="w-5 h-5" />
                    ) : unitName === 'Kilogram' ? (
                      <Scale className="w-5 h-5" />
                    ) : (
                      <Boxes className="w-5 h-5" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                      Manual Stock Intake ({unitDisplay})
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      This product has Product Type <strong>"Without Serials"</strong> measured in <strong>{unitDisplay}</strong>. Stock is added directly using Manual Stock Intake without individual serial numbers. Pricing and valuations are applied per <strong>{unitDisplay}</strong>.
                    </p>
                  </div>
                </div>

                {/* Direct Quantity Input Field */}
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                  <div>
                    <label htmlFor="manualQuantity" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                      Quantity to Add (in {unitDisplay}) <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        ref={manualQuantityInputRef}
                        type="number"
                        id="manualQuantity"
                        min="0.01"
                        step="any"
                        placeholder={`Enter amount in ${unitDisplay} (e.g. 10.5)`}
                        className="glass-input block w-full pl-4 pr-24 py-3 rounded-xl text-base font-mono font-black text-slate-900 placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-slate-400"
                        value={manualQuantity}
                        onChange={(e) => {
                          const val = e.target.value;
                          setManualQuantity(val === '' ? '' : Math.max(0, parseFloat(val) || 0));
                        }}
                      />
                      <div className="absolute right-2.5 top-2.5 px-3 py-1.5 rounded-lg bg-emerald-100 text-[#0a382c] text-xs font-black uppercase tracking-wider pointer-events-none">
                        {unitDisplay}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1">
                      <Info className="w-3.5 h-3.5 text-slate-400" />
                      Decimal quantities are supported (e.g. 12.5 {unitDisplay}).
                    </p>
                  </div>

                  {/* Quick Increment Preset Chips */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Quick Add Presets ({unitDisplay}):
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 5, 10, 25, 50, 100, 500].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          onClick={() => {
                            const cur = typeof manualQuantity === 'number' ? manualQuantity : 0;
                            setManualQuantity(cur + inc);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 text-slate-700 hover:text-[#0a382c] border border-slate-200 hover:border-emerald-300 text-xs font-bold font-mono transition-colors shadow-2xs cursor-pointer"
                        >
                          +{inc}
                        </button>
                      ))}
                      {manualQuantity !== '' && (
                        <button
                          type="button"
                          onClick={() => setManualQuantity('')}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Stock Level Transition Preview */}
                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
                    Inventory Level Transition
                  </span>
                  <div className="grid grid-cols-3 gap-2 items-center text-center">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">Starting</span>
                      <span className="text-sm font-black text-slate-700">
                        {currentStock} {unitDisplay}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                      <span className="text-[10px] text-[#0a382c] uppercase font-bold block">Adding</span>
                      <span className="text-sm font-black text-[#0a382c]">
                        +{numManualQty > 0 ? numManualQty : 0} {unitDisplay}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-[#0a382c] text-white">
                      <span className="text-[10px] text-emerald-200 uppercase font-bold block">New Stock</span>
                      <span className="text-sm font-black">
                        {newStockTotal} {unitDisplay}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Financial Costing & Valuations Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Cost / {unitDisplay}
                    </span>
                    <span className="text-xs font-black text-slate-900 font-mono">
                      PKR {purchasePriceInput.toFixed(2)}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Batch Cost
                    </span>
                    <span className="text-xs font-black text-slate-900 font-mono">
                      PKR {(numManualQty * purchasePriceInput).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Sale / {unitDisplay}
                    </span>
                    <span className="text-xs font-black text-[#0a382c] font-mono">
                      PKR {salePriceInput.toFixed(2)}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
                    <span className="text-[10px] font-bold text-[#0a382c] uppercase tracking-wider block">
                      Projected Margin
                    </span>
                    <span className="text-xs font-black text-emerald-700 font-mono">
                      PKR {(numManualQty * (salePriceInput - purchasePriceInput)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* Direct Action Button */}
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={saving || numManualQty <= 0}
                    onClick={handleSubmitStock}
                    className="w-full py-3 px-4 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl text-xs font-black shadow-md shadow-emerald-950/15 flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? (
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          Confirm Intake & Add {numManualQty > 0 ? numManualQty : 0} {unitDisplay} to Stock
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Input Mode Tabs */}
                <div className="flex flex-wrap sm:flex-nowrap p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1 sm:gap-0">
                  <button
                    type="button"
                    onClick={() => setInputMode('single')}
                    className={`flex-1 py-2 px-2 text-xs font-black rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      inputMode === 'single'
                        ? 'bg-[#0a382c] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    Barcode / Single Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('bulk')}
                    className={`flex-1 py-2 px-2 text-xs font-black rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      inputMode === 'bulk'
                        ? 'bg-[#0a382c] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Bulk / Paste List
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('sequence')}
                    className={`flex-1 py-2 px-2 text-xs font-black rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      inputMode === 'sequence'
                        ? 'bg-[#0a382c] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Range Generator
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectedProduct) {
                        toast.warning('Please select a product first');
                        return;
                      }
                      const target = singleSerial.trim();
                      setAuditSerialTarget(target);
                      setShowForceAddModal(true);
                      if (target) {
                        runSerialAudit(target);
                      }
                    }}
                    className="py-2 px-3 text-xs font-black rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer text-rose-700 hover:text-rose-900 bg-rose-50/70 hover:bg-rose-100 border border-rose-200/80 shrink-0 whitespace-nowrap shadow-2xs"
                    title="Open Force Add dialog to manually add stock by force if not in stock, sales, returns, or quotations"
                  >
                    <Zap className="w-3.5 h-3.5 text-rose-600" />
                    <span>Force Add Stock</span>
                  </button>
                </div>

                {/* Mode 1: Barcode / Single Scan */}
                {inputMode === 'single' && (
                  <form onSubmit={handleAddSingleSerial} className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <input
                          ref={singleInputRef}
                          type="text"
                          autoFocus
                          placeholder="Scan with USB barcode scanner or type serial (Press Enter)..."
                          className="glass-input block w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-mono font-bold text-slate-900 placeholder:font-sans"
                          value={singleSerial}
                          onChange={(e) => handleSingleSerialChange(e.target.value)}
                        />
                        <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                      </div>
                      <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedProduct) {
                              toast.warning('Please select a product first');
                              return;
                            }
                            setShowCameraScanner(true);
                          }}
                          className="flex-1 sm:flex-initial px-3.5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-black transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          title="Open device camera to scan serial barcodes"
                        >
                          <Camera className="w-4 h-4" />
                          <span>Scan</span>
                        </button>

                        <button
                          type="submit"
                          disabled={!singleSerial.trim()}
                          className="px-4 py-2.5 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl text-xs font-black transition-all shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Add</span>
                        </button>

                        <button
                          type="button"
                          disabled={!singleSerial.trim()}
                          onClick={() => {
                            if (!selectedProduct) {
                              toast.warning('Please select a product first');
                              return;
                            }
                            handleForceAddSerial(singleSerial.trim());
                          }}
                          className="px-3.5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition-all shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          title="Add stock manually by force (bypasses 'Already registered' duplicate error)"
                        >
                          <Zap className="w-4 h-4" />
                          <span>Force Add</span>
                        </button>
                      </div>
                    </div>

                    {singleSerialWarning && (
                      <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200/90 text-amber-900 text-xs space-y-2.5 shadow-2xs animate-in fade-in duration-150">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <span className="font-bold text-slate-900 block">
                              Cannot add: {singleSerialWarning}
                            </span>
                            <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                              If this serial number is not in active stock, sales, return items, or quotations, you can bypass this error and add stock manually by force.
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-amber-200/60">
                          <button
                            type="button"
                            onClick={() => {
                              setAuditSerialTarget(singleSerial.trim());
                              setShowForceAddModal(true);
                              runSerialAudit(singleSerial.trim());
                            }}
                            className="px-2.5 py-1.5 bg-amber-200/80 hover:bg-amber-300 text-amber-950 font-bold rounded-lg text-xs transition-colors flex items-center gap-1 cursor-pointer"
                            title="Audit status across stock, sales, returns, and quotations"
                          >
                            <Search className="w-3.5 h-3.5" />
                            <span>Audit Status</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleForceAddSerial(singleSerial.trim())}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-lg text-xs transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer"
                            title="Add stock manually by force"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            <span>Add Stock Manually by Force</span>
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span className="flex items-center gap-1">
                        <Info className="w-3.5 h-3.5 text-slate-400" />
                        Hardware barcode scanners submit automatically on scan.
                      </span>
                      <span className="text-emerald-700 font-bold">
                        Continuous Camera scanning supported
                      </span>
                    </div>
                  </form>
                )}

                {/* Mode 2: Bulk / Paste List */}
                {inputMode === 'bulk' && (
                  <div className="space-y-3">
                    <textarea
                      rows={4}
                      placeholder="Paste serial numbers here...
Supported separators: new lines, commas, tabs, or spaces.
Example:
SN-4029101
SN-4029102
SN-4029103"
                      className="glass-input block w-full p-3 rounded-xl text-xs font-mono font-semibold text-slate-800 placeholder:font-sans"
                      value={bulkInput}
                      onChange={(e) => setBulkInput(e.target.value)}
                    />
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-slate-500 font-medium">
                        Candidates detected:{' '}
                        <strong>
                          {bulkInput.split(/[\r\n,;\t]+/).map(s => s.trim()).filter(Boolean).length}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={handleAddBulkSerials}
                        disabled={!bulkInput.trim()}
                        className="px-4 py-2 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl text-xs font-black transition-all shadow-xs disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Parse & Add Serials
                      </button>
                    </div>
                  </div>
                )}

                {/* Mode 3: Sequential Generator */}
                {inputMode === 'sequence' && (
                  <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                          Prefix
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. SN-2026-"
                          className="glass-input block w-full rounded-xl py-2 px-3 text-xs font-mono font-bold"
                          value={seqPrefix}
                          onChange={(e) => setSeqPrefix(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                          Start Number
                        </label>
                        <input
                          type="number"
                          placeholder="1001"
                          className="glass-input block w-full rounded-xl py-2 px-3 text-xs font-mono font-bold"
                          value={seqStart}
                          onChange={(e) => setSeqStart(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                          Quantity
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="200"
                          placeholder="10"
                          className="glass-input block w-full rounded-xl py-2 px-3 text-xs font-mono font-bold"
                          value={seqCount}
                          onChange={(e) => setSeqCount(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                      <span className="text-xs text-slate-500 font-mono">
                        Preview: {seqPrefix}{seqStart} ... {seqPrefix}{Number(seqStart) + Number(seqCount) - 1 || seqStart}
                      </span>
                      <button
                        type="button"
                        onClick={handleGenerateSequence}
                        className="px-4 py-2 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl text-xs font-black transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Generate & Add
                      </button>
                    </div>
                  </div>
                )}

                {/* Serial Numbers Table / Review Card */}
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                        Entered Serials for this Intake ({serialNumbersList.length})
                      </h3>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      {serialNumbersList.length > 5 && (
                        <div className="relative flex-1 sm:w-48">
                          <input
                            type="text"
                            placeholder="Filter serials..."
                            className="glass-input block w-full pl-7 pr-2 py-1 rounded-lg text-[11px]"
                            value={listFilter}
                            onChange={(e) => setListFilter(e.target.value)}
                          />
                          <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                        </div>
                      )}

                      {serialNumbersList.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearAllSerials}
                          className="text-[11px] font-bold text-rose-600 hover:text-rose-800 px-2 py-1 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          Clear All
                        </button>
                      )}
                    </div>
                  </div>

                  {serialNumbersList.length === 0 ? (
                    <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-xl space-y-1">
                      <Barcode className="w-8 h-8 text-slate-300 mx-auto mb-1" />
                      <p className="text-xs font-bold text-slate-600">No serial numbers entered yet</p>
                      <p className="text-[11px] text-slate-400">
                        Scan or type serial numbers above. Each added serial increments the intake stock by 1.
                      </p>
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto bg-white divide-y divide-slate-100">
                      <table className="min-w-full divide-y divide-slate-100 table-fixed">
                        <thead className="bg-[#f8faf9] sticky top-0 z-10">
                          <tr>
                            <th scope="col" className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider w-16">
                              #
                            </th>
                            <th scope="col" className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              Serial Number
                            </th>
                            <th scope="col" className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider w-32">
                              Status
                            </th>
                            <th scope="col" className="px-4 py-2.5 text-right text-[10px] font-bold text-slate-500 uppercase tracking-wider w-16">
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {displayedSerials.map((sn, idx) => (
                            <tr key={`${sn}-${idx}`} className="hover:bg-slate-50 transition-colors">
                              <td className="px-4 py-2 whitespace-nowrap text-xs font-mono text-slate-400 font-bold">
                                {displayedSerials.length - idx}
                              </td>
                              <td className="px-4 py-2 whitespace-nowrap font-mono text-xs font-bold text-slate-900 tracking-wider">
                                {sn}
                              </td>
                              <td className="px-4 py-2 whitespace-nowrap">
                                {forceAddedSerials.has(sn) ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-50 text-rose-800 border border-rose-200 shadow-2xs">
                                    <Zap className="w-2.5 h-2.5 mr-1 text-rose-600" />
                                    Force Added
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-150">
                                    <Check className="w-2.5 h-2.5 mr-1" />
                                    Ready to Add
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2 whitespace-nowrap text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSerial(serialNumbersList.indexOf(sn))}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors cursor-pointer"
                                  title="Remove Serial"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Bottom Confirmation Bar */}
          {selectedProduct && quantityToAdd > 0 && (
            <div className="p-4 rounded-2xl bg-[#0a382c] text-white flex flex-col sm:flex-row justify-between items-center gap-3 shadow-lg shadow-emerald-950/20 animate-in slide-in-from-bottom-2 duration-200">
              <div className="flex items-center gap-3">
                <div className="h-10 px-3 rounded-xl bg-emerald-700/60 border border-emerald-500/30 flex items-center justify-center font-black text-sm">
                  +{quantityToAdd} {unitDisplay}
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-white">
                    Ready to add {quantityToAdd} {unitDisplay} to {selectedProduct.name}
                  </h4>
                  <p className="text-xs text-emerald-200 mt-0.5">
                    Stock will increase from {currentStock} to {newStockTotal} {unitDisplay}. Total intake cost: PKR {totalBatchCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.
                    {selectedVendor && (
                      <span className="block sm:inline sm:ml-1 text-emerald-100 font-semibold">
                        • Supplier {selectedVendor.companyName || selectedVendor.name}: Paid PKR {enteredPaymentDone.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Remaining PKR {remainingAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={onBack}
                  className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-emerald-900/60 hover:bg-emerald-900 text-emerald-100 text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSubmitStock}
                  className="flex-1 sm:flex-initial px-5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-black shadow-md transition-all disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Processing...' : 'Confirm Intake'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Force Add Stock / Serial Audit Modal */}
      {showForceAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="px-5 py-4 bg-gradient-to-r from-rose-50 via-slate-50 to-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-rose-100 text-rose-700 rounded-xl shadow-2xs">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Add Stock Manually by Force</h3>
                  <p className="text-xs text-slate-500">
                    Bypass "Cannot add: Already registered" error if serial is not in stock, sales, return items, or quotations
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForceAddModal(false);
                  setAuditDetails(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Target Product Summary */}
              {selectedProduct && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Target Product
                    </span>
                    <span className="font-extrabold text-slate-900 text-xs">
                      {selectedProduct.brand} {selectedProduct.name}
                    </span>
                    {selectedProduct.modelNumber && (
                      <span className="text-[11px] text-slate-500 block font-mono">
                        Model: {selectedProduct.modelNumber}
                      </span>
                    )}
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-[#0a382c] font-black text-[11px]">
                    Current Stock: {selectedProduct.stock || 0}
                  </span>
                </div>
              )}

              {/* Serial Input & Audit Trigger */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Serial Number to Force Add <span className="text-rose-500">*</span>
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="Enter or scan serial number..."
                      value={auditSerialTarget}
                      onChange={(e) => {
                        setAuditSerialTarget(e.target.value);
                        if (auditDetails && auditDetails.serial !== e.target.value.trim()) {
                          setAuditDetails(null);
                        }
                      }}
                      className="glass-input block w-full pl-9 pr-3 py-2.5 rounded-xl font-mono text-xs font-bold text-slate-900"
                    />
                    <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                  </div>
                  <button
                    type="button"
                    disabled={!auditSerialTarget.trim() || isAuditing}
                    onClick={() => runSerialAudit(auditSerialTarget)}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                    title="Audit across stock, sales, return items, and quotations"
                  >
                    {isAuditing ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-600" />
                    ) : (
                      <Search className="w-3.5 h-3.5 text-slate-600" />
                    )}
                    <span>Audit Status</span>
                  </button>
                </div>
              </div>

              {/* Loading State */}
              {isAuditing && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center gap-2 text-slate-600">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#0a382c]" />
                  <span>Auditing store database, sales invoices, return items, and quotations...</span>
                </div>
              )}

              {/* Audit Results Breakdown */}
              {auditDetails && !isAuditing && (
                <div className="space-y-2.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Audit Verification Details:
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-700">
                      SN: {auditDetails.serial}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {/* Check 1: In Database */}
                    <div className={`p-2.5 rounded-xl border ${
                      auditDetails.inStock.found 
                        ? 'bg-amber-50/70 border-amber-200' 
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold mb-1">
                        {auditDetails.inStock.found ? (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span className="text-slate-800">Store Serial Database</span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {auditDetails.inStock.found
                          ? `Found (${auditDetails.inStock.status}) on ${auditDetails.inStock.productName || 'Product'}`
                          : 'Not found in store serial database'}
                      </p>
                    </div>

                    {/* Check 2: Sales Invoices */}
                    <div className={`p-2.5 rounded-xl border ${
                      auditDetails.inSales.found 
                        ? 'bg-rose-50/70 border-rose-200' 
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold mb-1">
                        {auditDetails.inSales.found ? (
                          <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span className="text-slate-800">Sales Invoices</span>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate" title={auditDetails.inSales.details.join(', ')}>
                        {auditDetails.inSales.found
                          ? auditDetails.inSales.details[0]
                          : 'Not found in any sales invoice'}
                      </p>
                    </div>

                    {/* Check 3: Return Records */}
                    <div className={`p-2.5 rounded-xl border ${
                      auditDetails.inReturns.found 
                        ? 'bg-amber-50/70 border-amber-200' 
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold mb-1">
                        {auditDetails.inReturns.found ? (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span className="text-slate-800">Return Records</span>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate" title={auditDetails.inReturns.details.join(', ')}>
                        {auditDetails.inReturns.found
                          ? auditDetails.inReturns.details[0]
                          : 'Not found in any return records'}
                      </p>
                    </div>

                    {/* Check 4: Quotations */}
                    <div className={`p-2.5 rounded-xl border ${
                      auditDetails.inQuotations.found 
                        ? 'bg-amber-50/70 border-amber-200' 
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold mb-1">
                        {auditDetails.inQuotations.found ? (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span className="text-slate-800">Quotations</span>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate" title={auditDetails.inQuotations.details.join(', ')}>
                        {auditDetails.inQuotations.found
                          ? auditDetails.inQuotations.details[0]
                          : 'Not found in any quotation'}
                      </p>
                    </div>
                  </div>

                  {/* Verdict Guidance Callout */}
                  {!auditDetails.inSales.found && !auditDetails.inReturns.found && !auditDetails.inQuotations.found ? (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold block">Safe to Force Add:</span>
                        <span className="text-[11px] text-emerald-800">
                          This serial number is not in any sales, returns, or quotations. Clicking "Force Add to Stock" will override any previous registration and mark it as Available.
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold block">Historical Activity Detected:</span>
                        <span className="text-[11px] text-rose-800">
                          This serial appears in past records. If you physically have this unit in hand and want to restock it, click "Force Add to Stock" to reactivate it.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 space-y-1">
                <span className="font-bold text-slate-800 block text-[11px]">How Force Add Works:</span>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Bypasses the "Already registered for this product" check, adds this unit to your pending intake batch, and reassigns its status to <strong>Available</strong> upon saving.
                </p>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowForceAddModal(false);
                  setAuditDetails(null);
                }}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!auditSerialTarget.trim()}
                onClick={() => handleForceAddSerial(auditSerialTarget)}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                <span>Add Stock Manually by Force</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Camera Barcode / Serial Scanner Modal */}
      <BarcodeScannerModal
        isOpen={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        onScan={handleCameraScan}
        title={`Scan Serial Numbers — ${selectedProduct?.brand || ''} ${selectedProduct?.modelNumber || selectedProduct?.name || ''}`}
        subtitle="Point device camera at barcodes or QR labels to automatically add units to batch."
        continuous={true}
      />
    </div>
  );
}
