import React, { useState, useEffect, useMemo } from 'react';
import { collection, addDoc, serverTimestamp, query, orderBy, onSnapshot, where, doc, deleteDoc, getDocs, updateDoc, increment } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Search, Plus, Trash2, Hash, AlertCircle, Zap, User, Filter } from 'lucide-react';
import { toast } from 'react-toastify';
import { useAuth } from '../contexts/AuthContext';
import { useDataStore } from '../lib/dataStore';
import { moveToTrash } from '../lib/trashService';

interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  modelNumber: string;
  productType?: 'Serials' | 'Without Serials' | string;
  unit?: string;
  stock: number;
}

interface SerialNumber {
  id: string;
  productId: string;
  serialNumber: string;
  status: 'Available' | 'Sold';
  vendorId?: string | null;
  vendorName?: string | null;
  createdAt: any;
}

export default function SerialNumbers() {
  const { user, storeId, role } = useAuth();
  
  // Instant persistent reactive data from useDataStore
  const products = useDataStore((s) => s.products);
  const vendors = useDataStore((s) => s.vendors);
  const loadingProducts = useDataStore((s) => !s.productsLoaded);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [serialNumbers, setSerialNumbers] = useState<SerialNumber[]>([]);
  const [loadingSerials, setLoadingSerials] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [newSerialNumber, setNewSerialNumber] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [addingSerial, setAddingSerial] = useState(false);
  const [duplicateConflict, setDuplicateConflict] = useState<{ serial: string; docId?: string; reason: string } | null>(null);

  useEffect(() => {
    if (!selectedProduct || !storeId) {
      setSerialNumbers([]);
      return;
    }
    
    setLoadingSerials(true);
    
    const q = query(
      collection(db, 'serialNumbers'), 
      where('storeId', '==', storeId),
      where('productId', '==', selectedProduct.id)
    );
      
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data: SerialNumber[] = [];
      snapshot.forEach((doc) => {
        data.push({ id: doc.id, ...doc.data() } as SerialNumber);
      });
      
      // Sort client-side by createdAt descending
      data.sort((a: any, b: any) => {
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0);
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0);
        return timeB - timeA;
      });
      
      setSerialNumbers(data);
      setLoadingSerials(false);
    }, (error) => {
      console.error('Error fetching serial numbers:', error);
      setLoadingSerials(false);
    });
    
    return () => unsubscribe();
  }, [selectedProduct, storeId]);

  const handleUpdateSerialVendor = async (serialId: string, newVendorId: string) => {
    try {
      const v = vendors.find(ven => ven.id === newVendorId);
      const vName = v ? (v.companyName || v.name || null) : null;
      await updateDoc(doc(db, 'serialNumbers', serialId), {
        vendorId: newVendorId || null,
        vendorName: vName,
        updatedAt: serverTimestamp()
      });
      toast.success('Vendor updated for serial number');
    } catch (err: any) {
      console.error('Error updating serial vendor:', err);
      toast.error('Failed to update vendor for serial number');
    }
  };

  const handleAddSerialNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSerialNumber = newSerialNumber.trim();
    if (!selectedProduct || !storeId || !targetSerialNumber) return;
    
    setAddingSerial(true);
    try {
      // Check if serial number already exists for this product locally
      const localMatch = serialNumbers.find(sn => sn.serialNumber.toLowerCase() === targetSerialNumber.toLowerCase());
      if (localMatch) {
        setDuplicateConflict({
          serial: targetSerialNumber,
          docId: localMatch.id,
          reason: `Already registered for this product (${localMatch.status || 'Available'})`
        });
        toast.warning('This serial number already exists for this product. You can click "Force Add to Stock" to bypass.');
        setAddingSerial(false);
        return;
      }

      // Check if the serial number already exists across products in this store
      const serialQuery = query(
        collection(db, 'serialNumbers'),
        where('storeId', '==', storeId),
        where('serialNumber', '==', targetSerialNumber)
      );
      const querySnapshot = await getDocs(serialQuery);
      if (!querySnapshot.empty) {
        const existingDocSnap = querySnapshot.docs[0];
        const existingDoc = existingDocSnap.data();
        const existingProductId = existingDoc.productId;
        
        // Find if we have the product name loaded to give a highly descriptive error
        const otherProduct = products.find(p => p.id === existingProductId);
        const reason = otherProduct
          ? `Already assigned to product: "${otherProduct.name}" (${otherProduct.brand})`
          : 'Already assigned to another product';

        setDuplicateConflict({
          serial: targetSerialNumber,
          docId: existingDocSnap.id,
          reason
        });
        toast.error(`${reason}. Click "Force Add to Stock" to override.`);
        setAddingSerial(false);
        return;
      }

      const selectedVendor = vendors.find(v => v.id === selectedVendorId);
      const vendorDisplayName = selectedVendor ? (selectedVendor.companyName || selectedVendor.name || null) : null;

      await addDoc(collection(db, 'serialNumbers'), {
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        productBrand: selectedProduct.brand,
        productModelNumber: selectedProduct.modelNumber,
        storeId,
        serialNumber: newSerialNumber.trim(),
        status: 'Available',
        vendorId: selectedVendorId || null,
        vendorName: vendorDisplayName,
        createdAt: serverTimestamp(),
      });
      
      // Keep product stock count synchronized
      try {
        await updateDoc(doc(db, 'products', selectedProduct.id), {
          stock: increment(1)
        });
      } catch (err) {
        console.warn('Could not update product stock count:', err);
      }

      toast.success('Serial number added successfully');
      setNewSerialNumber('');
      setDuplicateConflict(null);
    } catch (error) {
      console.error('Error adding serial number:', error);
      toast.error('Failed to add serial number');
    } finally {
      setAddingSerial(false);
    }
  };

  const handleForceAddSerialNumber = async (serialToForce: string, existingDocId?: string) => {
    if (!selectedProduct || !storeId || !serialToForce) return;

    setAddingSerial(true);
    try {
      const selectedVendor = vendors.find(v => v.id === selectedVendorId);
      const vendorDisplayName = selectedVendor ? (selectedVendor.companyName || selectedVendor.name || null) : null;

      if (existingDocId) {
        await updateDoc(doc(db, 'serialNumbers', existingDocId), {
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          productBrand: selectedProduct.brand,
          productModelNumber: selectedProduct.modelNumber,
          serialNumber: serialToForce,
          status: 'Available',
          vendorId: selectedVendorId || null,
          vendorName: vendorDisplayName,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, 'serialNumbers'), {
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          productBrand: selectedProduct.brand,
          productModelNumber: selectedProduct.modelNumber,
          storeId,
          serialNumber: serialToForce,
          status: 'Available',
          vendorId: selectedVendorId || null,
          vendorName: vendorDisplayName,
          createdAt: serverTimestamp()
        });
      }

      try {
        await updateDoc(doc(db, 'products', selectedProduct.id), {
          stock: increment(1)
        });
      } catch (err) {
        console.warn('Could not increment product stock count:', err);
      }

      toast.success(`Serial "${serialToForce}" force-added to stock for ${selectedProduct.name}!`);
      setNewSerialNumber('');
      setDuplicateConflict(null);
    } catch (error) {
      console.error('Error force adding serial number:', error);
      toast.error('Failed to force add serial number');
    } finally {
      setAddingSerial(false);
    }
  };

  const handleDeleteSerialNumber = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this serial number?')) {
      try {
        const serial = serialNumbers.find(s => s.id === id);
        const effectiveStoreId = storeId || useDataStore.getState().storeId || localStorage.getItem('app_store_id') || 'default-store';
        await moveToTrash({
          collectionName: 'serialNumbers',
          originalId: id,
          data: serial || { id, productId: selectedProduct?.id },
          title: `Serial Number: ${serial?.serialNumber || id}`,
          subtitle: `Product: ${selectedProduct?.name || 'Product'} • Vendor: ${serial?.vendorName || 'N/A'}`,
          itemType: 'Serial Number',
          storeId: effectiveStoreId,
          user: {
            uid: user?.uid,
            email: user?.email || '',
            name: user?.displayName || user?.email || 'User',
            role
          },
          meta: {
            serialNumber: serial?.serialNumber,
            productName: selectedProduct?.name,
            vendorName: serial?.vendorName
          }
        });

        // Remove from local and store state immediately
        setSerialNumbers(prev => prev.filter(s => s.id !== id));
        useDataStore.setState(state => ({
          allSerials: state.allSerials.filter(s => s.id !== id && s.serialNumber !== serial?.serialNumber)
        }));

        if (selectedProduct) {
          try {
            await updateDoc(doc(db, 'products', selectedProduct.id), {
              stock: increment(-1)
            });
          } catch (err) {
            console.warn('Could not decrement product stock count:', err);
          }
        }
        toast.success(`Serial "${serial?.serialNumber || id}" moved to Trash. You can recover it from the Trash page.`);
      } catch (error) {
        console.error('Error deleting serial number:', error);
        toast.error('Failed to delete serial number');
      }
    }
  };

  const filteredProducts = products.filter(p => 
    p.name.toLowerCase().includes(productSearch.toLowerCase()) || 
    p.modelNumber.toLowerCase().includes(productSearch.toLowerCase()) ||
    p.brand.toLowerCase().includes(productSearch.toLowerCase())
  );

  return (
    <div className="space-y-6 h-full flex flex-col">
      <div>
        <h1 className="text-3xl font-black tracking-tight text-slate-900">Serial Numbers</h1>
        <p className="text-sm text-slate-500 mt-1">Manage unique serial numbers for serialized store inventory</p>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0">
        {/* Left Column: Products List */}
        <div className="w-full lg:w-1/3 flex flex-col glass-panel rounded-2xl shadow-sm overflow-hidden bg-white">
          <div className="p-4 border-b border-slate-150 bg-slate-50/50">
            <h2 className="text-xs font-black text-slate-500 uppercase tracking-wider mb-3">Select Product</h2>
            <div className="relative">
              <input
                type="text"
                placeholder="Search products..."
                className="glass-input block w-full pl-10 pr-3 py-2 rounded-xl text-xs"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
              />
              <Search className="w-4 h-4 text-slate-450 absolute left-3.5 top-3" />
            </div>
          </div>
          
          <div className="overflow-y-auto flex-1 p-2 space-y-1 bg-white">
            {loadingProducts ? (
              <div className="flex justify-center p-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0a382c]"></div>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="text-center p-8 text-slate-400 text-xs">
                No products found.
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredProducts.map(product => {
                  const isSelected = selectedProduct?.id === product.id;
                  return (
                    <li key={product.id}>
                      <button
                        onClick={() => setSelectedProduct(product)}
                        className={`w-full text-left px-4 py-3 rounded-xl transition-all border ${
                          isSelected 
                            ? 'bg-emerald-50/40 border-emerald-300 shadow-sm ring-1 ring-emerald-500/10' 
                            : 'hover:bg-[#f8faf9] border-transparent'
                        }`}
                      >
                        <div className="font-bold text-slate-900 text-sm flex items-center justify-between">
                          <span>{product.name}</span>
                          {product.productType === 'Without Serials' ? (
                            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">Without Serials</span>
                          ) : (
                            <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">Serials</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 flex justify-between mt-1.5">
                          <span>{product.brand} • {product.modelNumber}</span>
                          <span className="text-[#0a382c] font-black uppercase tracking-wider bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded text-[10px]">Stock: {product.stock}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right Column: Serial Numbers */}
        <div className="w-full lg:w-2/3 flex flex-col glass-panel rounded-2xl shadow-sm overflow-hidden bg-white border border-slate-200">
          {!selectedProduct ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center text-slate-500 min-h-[350px]">
              <Hash className="w-16 h-16 text-slate-300 mb-4" />
              <p className="text-base font-bold text-slate-700 mb-1">No Product Selected</p>
              <p className="text-xs max-w-xs mx-auto text-slate-500 leading-relaxed">Select a product from the list on the left to manage its serial numbers.</p>
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-slate-150 bg-slate-50/50 flex justify-between items-center">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{selectedProduct.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                    <span>{selectedProduct.brand} | Model: {selectedProduct.modelNumber}</span>
                    <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                      selectedProduct.productType === 'Without Serials' 
                        ? 'bg-amber-100 text-amber-900' 
                        : 'bg-emerald-100 text-[#0a382c]'
                    }`}>
                      {selectedProduct.productType === 'Without Serials' ? 'Without Serials' : 'With Serials'}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-400 uppercase tracking-wider font-extrabold">Available Stock</div>
                  <div className="text-xl font-black text-[#0a382c]">{selectedProduct.stock}</div>
                </div>
              </div>

              {selectedProduct.productType === 'Without Serials' && (
                <div className="p-3 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs">
                  <strong>Notice:</strong> This product has Product Type <strong>"Without Serials"</strong>. Stock is managed directly via <strong>Manual Stock Intake</strong> in Add Inventory Stock without serial numbers.
                </div>
              )}

              <div className="p-4 border-b border-slate-150 bg-white space-y-3">
                <form onSubmit={handleAddSerialNumber} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="Enter new serial number..."
                    className="glass-input block flex-1 rounded-xl py-2 px-3 text-xs"
                    value={newSerialNumber}
                    onChange={(e) => setNewSerialNumber(e.target.value)}
                    required
                  />
                  <select
                    className="glass-input block w-full sm:w-48 rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                    value={selectedVendorId}
                    onChange={(e) => setSelectedVendorId(e.target.value)}
                    title="Vendor from whom this serial number was bought"
                  >
                    <option value="">-- No Vendor / Direct --</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.companyName || v.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={addingSerial || !newSerialNumber.trim()}
                      className="flex items-center px-4 py-2 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl transition-all text-xs font-bold disabled:opacity-50 shadow-md shadow-emerald-950/10 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4 mr-1.5" />
                      Add
                    </button>
                    <button
                      type="button"
                      disabled={addingSerial || !newSerialNumber.trim()}
                      onClick={() => handleForceAddSerialNumber(newSerialNumber.trim(), duplicateConflict?.docId)}
                      className="flex items-center px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl transition-all text-xs font-black disabled:opacity-50 shadow-xs whitespace-nowrap cursor-pointer"
                      title="Add stock manually by force (bypasses 'Already registered' error)"
                    >
                      <Zap className="w-4 h-4 mr-1.5" />
                      Force Add
                    </button>
                  </div>
                </form>

                {duplicateConflict && (
                  <div className="mt-3 p-3.5 rounded-xl bg-amber-50/90 border border-amber-200/90 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs animate-in fade-in duration-150">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-slate-900 block">{duplicateConflict.reason}</span>
                        <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                          If this serial number is not in stock, sales, returns, or quotations, click below to override and add it manually by force as Available.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleForceAddSerialNumber(duplicateConflict.serial, duplicateConflict.docId)}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-lg text-xs transition-colors flex items-center gap-1.5 shadow-xs shrink-0 cursor-pointer self-end sm:self-auto whitespace-nowrap"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Add Stock Manually by Force</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 bg-white">
                {vendors.length > 0 && serialNumbers.length > 0 && (
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-100">
                    <Filter className="w-3.5 h-3.5 text-slate-400" />
                    <span className="text-xs font-bold text-slate-500">Filter by Vendor:</span>
                    <select
                      value={vendorFilter}
                      onChange={(e) => setVendorFilter(e.target.value)}
                      className="text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-800 focus:bg-white cursor-pointer"
                    >
                      <option value="all">All Vendors ({serialNumbers.length})</option>
                      {vendors.map((v) => {
                        const count = serialNumbers.filter(s => s.vendorId === v.id).length;
                        return (
                          <option key={v.id} value={v.id}>
                            {v.companyName || v.name} ({count})
                          </option>
                        );
                      })}
                      <option value="unassigned">
                        Unassigned ({serialNumbers.filter(s => !s.vendorId).length})
                      </option>
                    </select>
                  </div>
                )}

                {loadingSerials ? (
                  <div className="flex justify-center p-8">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0a382c]"></div>
                  </div>
                ) : serialNumbers.length === 0 ? (
                  <div className="text-center p-8 text-slate-400 text-xs">
                    No serial numbers recorded for this product yet.
                  </div>
                ) : (
                  <div className="border border-slate-150 rounded-xl overflow-hidden">
                    <table className="min-w-full divide-y divide-slate-100">
                      <thead className="bg-[#f8faf9]">
                        <tr>
                          <th scope="col" className="px-6 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                            Serial Number
                          </th>
                          <th scope="col" className="px-6 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                            Vendor / Supplier
                          </th>
                          <th scope="col" className="px-6 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                            Status
                          </th>
                          <th scope="col" className="px-6 py-3 text-right text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-slate-100">
                        {serialNumbers
                          .filter((sn) => {
                            if (vendorFilter === 'all') return true;
                            if (vendorFilter === 'unassigned') return !sn.vendorId;
                            return sn.vendorId === vendorFilter;
                          })
                          .map((sn) => (
                          <tr key={sn.id} className="hover:bg-[#f8faf9] transition-colors">
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="text-sm font-bold text-slate-800 font-mono tracking-wider">{sn.serialNumber}</div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <select
                                value={sn.vendorId || ''}
                                onChange={(e) => handleUpdateSerialVendor(sn.id, e.target.value)}
                                className="text-xs font-bold bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 rounded-lg px-2.5 py-1 text-slate-800 transition-colors cursor-pointer"
                                title="Set or change vendor for this serial number"
                              >
                                <option value="">No Vendor Assigned</option>
                                {vendors.map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {v.companyName || v.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <span className={`px-2.5 py-1 inline-flex text-[9px] font-black uppercase tracking-wider rounded-full ${
                                sn.status === 'Available' 
                                   ? 'bg-emerald-50 text-emerald-800 border border-emerald-150' 
                                   : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}>
                                {sn.status}
                              </span>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-semibold">
                              <button 
                                onClick={() => handleDeleteSerialNumber(sn.id)}
                                className="text-red-500 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                                title="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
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
      </div>
    </div>
  );
}
