import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, onSnapshot, addDoc, serverTimestamp, query, orderBy, where, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Plus, Search, Edit2, Trash2, Users, Receipt, Wallet, CheckCircle2, Clock, Phone, MapPin, Mail } from 'lucide-react';
import { toast } from 'react-toastify';
import { useAuth } from '../contexts/AuthContext';
import { useDataStore } from '../lib/dataStore';
import CustomerLedgerView from '../components/CustomerLedgerView';
import { Pagination } from '../components/Pagination';
import { moveToTrash } from '../lib/trashService';

interface Customer {
  id: string;
  name: string;
  mobile: string;
  email: string;
  city: string;
  address?: string;
  balance: number;
  openingBalance?: number;
  initialBalance?: number;
  storeId?: string;
  createdAt?: any;
  updatedAt?: any;
}

export default function Customers() {
  const { user, storeId, role } = useAuth();
  
  // Instant persistent reactive data from useDataStore
  const customers = useDataStore((s) => s.customers);
  const sales = useDataStore((s) => s.sales);
  const customerPayments = useDataStore((s) => s.customerPayments);
  const loading = useDataStore((s) => !s.customersLoaded);

  const [searchTerm, setSearchTerm] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [ledgerCustomer, setLedgerCustomer] = useState<Customer | null>(null);

  // Fast aggregate map of all transactions (sales invoices, direct payments, returns) per customer
  const customerLedgerAggregateMap = useMemo(() => {
    const map = new Map<string, { 
      totalInvoiced: number; 
      totalPaid: number; 
      totalReturns: number;
    }>();

    for (const s of sales) {
      if (!s.customerId) continue;
      let entry = map.get(s.customerId);
      if (!entry) {
        entry = { totalInvoiced: 0, totalPaid: 0, totalReturns: 0 };
        map.set(s.customerId, entry);
      }
      entry.totalInvoiced += Number(s.total) || 0;
      if (Array.isArray(s.returns) && s.returns.length > 0) {
        for (const r of s.returns) {
          entry.totalReturns += Number(r.totalRefund) || 0;
        }
      } else if (typeof s.totalRefunded === 'number' && s.totalRefunded > 0) {
        entry.totalReturns += s.totalRefunded;
      }
    }

    const recordedReturnRefs = new Set<string>();
    for (const p of customerPayments) {
      if (!p.customerId) continue;
      let entry = map.get(p.customerId);
      if (!entry) {
        entry = { totalInvoiced: 0, totalPaid: 0, totalReturns: 0 };
        map.set(p.customerId, entry);
      }
      const isReturn = p.type === 'ReturnCredit' || (p.refundAmount && p.refundAmount > 0);
      if (isReturn) {
        if (p.referenceNo && recordedReturnRefs.has(p.referenceNo)) continue;
        if (p.referenceNo) recordedReturnRefs.add(p.referenceNo);
        entry.totalReturns += Number(p.refundAmount || p.paidAmount || 0);
      } else {
        entry.totalPaid += Number(p.paidAmount || 0);
      }
    }

    return map;
  }, [sales, customerPayments]);

  // 1. Initial / Opening balance for a customer
  const getCustomerInitialBalance = (customer: Customer): number => {
    if (customer.openingBalance !== undefined && customer.openingBalance !== null && !isNaN(Number(customer.openingBalance))) {
      return Number(customer.openingBalance);
    }
    if (customer.initialBalance !== undefined && customer.initialBalance !== null && !isNaN(Number(customer.initialBalance))) {
      return Number(customer.initialBalance);
    }
    return 0;
  };

  // 2. Net Account Balance for a customer = Initial Balance + Total Invoiced - Total Paid Amount - Return Value
  const getCustomerNetAccountBalance = (customer: Customer): number => {
    const agg = customerLedgerAggregateMap.get(customer.id);
    const initial = getCustomerInitialBalance(customer);
    const invoiced = agg?.totalInvoiced || 0;
    const paid = agg?.totalPaid || 0;
    const ret = agg?.totalReturns || 0;
    return Number((initial + invoiced - paid - ret).toFixed(2));
  };

  // Overall financial summary metrics
  const { totalNetReceivables, pendingAccountsCount, settledAccountsCount } = useMemo(() => {
    let total = 0;
    let pendingCount = 0;
    let settledCount = 0;

    customers.forEach(c => {
      const net = getCustomerNetAccountBalance(c);
      total += net;
      if (net > 0) {
        pendingCount++;
      } else {
        settledCount++;
      }
    });

    return {
      totalNetReceivables: Number(total.toFixed(2)),
      pendingAccountsCount: pendingCount,
      settledAccountsCount: settledCount
    };
  }, [customers, customerLedgerAggregateMap]);

  const handleAddCustomer = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!storeId) {
      toast.error('Store ID not found');
      return;
    }

    const formData = new FormData(e.currentTarget);
    const balanceVal = Number(formData.get('balance')) || 0;
    const newCustomer = {
      name: formData.get('name'),
      mobile: formData.get('mobile'),
      email: formData.get('email'),
      city: formData.get('city'),
      address: formData.get('address') || '',
      balance: balanceVal,
      openingBalance: balanceVal,
      initialBalance: balanceVal,
      storeId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await addDoc(collection(db, 'customers'), newCustomer);
      toast.success('Customer added successfully');
      setShowAddForm(false);
    } catch (error) {
      console.error('Error adding customer:', error);
      toast.error('Failed to add customer');
    }
  };

  const handleUpdateCustomer = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingCustomer) return;

    const formData = new FormData(e.currentTarget);
    const openingBalVal = Number(formData.get('balance')) || 0;
    const agg = customerLedgerAggregateMap.get(editingCustomer.id);
    const invoiced = agg?.totalInvoiced || 0;
    const paid = agg?.totalPaid || 0;
    const ret = agg?.totalReturns || 0;
    const calculatedNetBalance = Number((openingBalVal + invoiced - paid - ret).toFixed(2));

    const updatedCustomer = {
      name: formData.get('name'),
      mobile: formData.get('mobile'),
      email: formData.get('email'),
      city: formData.get('city'),
      address: formData.get('address') || '',
      balance: calculatedNetBalance,
      openingBalance: openingBalVal,
      initialBalance: openingBalVal,
      updatedAt: serverTimestamp(),
    };

    try {
      await updateDoc(doc(db, 'customers', editingCustomer.id), updatedCustomer);
      toast.success('Customer updated successfully');
      setEditingCustomer(null);
    } catch (error) {
      console.error('Error updating customer:', error);
      toast.error('Failed to update customer');
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this customer?')) {
      try {
        const customer = customers.find(c => c.id === id);
        if (customer) {
          const effectiveStoreId = storeId || useDataStore.getState().storeId || localStorage.getItem('app_store_id') || 'default-store';
          await moveToTrash({
            collectionName: 'customers',
            originalId: id,
            data: customer,
            title: customer.name,
            subtitle: `Phone: ${customer.mobile || 'N/A'} • City: ${customer.city || 'N/A'} • Balance: PKR ${(customer.balance || 0).toLocaleString()}`,
            itemType: 'Customer',
            storeId: effectiveStoreId,
            user: {
              uid: user?.uid,
              email: user?.email || '',
              name: user?.displayName || user?.email || 'User',
              role
            },
            meta: {
              customerName: customer.name,
              phone: customer.mobile,
              city: customer.city,
              balance: customer.balance
            }
          });
        }

        // Optimistically remove from useDataStore customers
        useDataStore.setState((state) => ({
          customers: state.customers.filter(c => c.id !== id)
        }));

        toast.success(`Customer "${customer?.name || 'Customer'}" moved to Trash. You can recover it from the Trash page.`);
      } catch (error) {
        console.error('Error deleting customer:', error);
        toast.error('Failed to delete customer');
      }
    }
  };

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(() => {
    const saved = localStorage.getItem('pos_per_page_customers');
    return saved ? Number(saved) : 25;
  });

  const handleItemsPerPageChange = (val: number) => {
    setItemsPerPage(val);
    localStorage.setItem('pos_per_page_customers', String(val));
  };

  const filteredCustomers = customers.filter(c => 
    (c.name || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
    (c.mobile || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.city || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.address || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  const paginatedCustomers = useMemo(() => {
    if (itemsPerPage === -1) return filteredCustomers;
    const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / itemsPerPage));
    const page = Math.min(Math.max(1, currentPage), totalPages);
    const start = (page - 1) * itemsPerPage;
    return filteredCustomers.slice(start, start + itemsPerPage);
  }, [filteredCustomers, currentPage, itemsPerPage]);

  if (ledgerCustomer) {
    const currentCustomer = customers.find(c => c.id === ledgerCustomer.id) || ledgerCustomer;
    return (
      <CustomerLedgerView
        customer={currentCustomer}
        storeId={storeId || currentCustomer.storeId || ''}
        onBack={() => setLedgerCustomer(null)}
      />
    );
  }

  const isFormOpen = showAddForm || !!editingCustomer;

  if (isFormOpen) {
    const isEditing = !!editingCustomer;
    const initialData = editingCustomer || {} as Partial<Customer>;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900">{isEditing ? 'Edit Customer' : 'Add New Customer'}</h1>
            <p className="text-sm text-slate-500 mt-1">{isEditing ? 'Update the customer details' : 'Enter the details for the new customer'}</p>
          </div>
          <button 
            onClick={() => {
              setShowAddForm(false);
              setEditingCustomer(null);
            }} 
            className="flex items-center px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl border border-slate-200 transition-colors shadow-sm text-sm font-semibold"
          >
            Cancel
          </button>
        </div>

        <div className="glass-panel rounded-2xl shadow-sm overflow-hidden border border-slate-200">
          <form onSubmit={isEditing ? handleUpdateCustomer : handleAddCustomer}>
            <div className="bg-white px-6 py-6 sm:p-8">
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="name" className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Full Name</label>
                  <input type="text" name="name" id="name" defaultValue={initialData.name} required className="glass-input block w-full rounded-xl py-2.5 px-4 sm:text-sm" />
                </div>
                <div>
                  <label htmlFor="mobile" className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Mobile Number</label>
                  <input type="text" name="mobile" id="mobile" defaultValue={initialData.mobile} required className="glass-input block w-full rounded-xl py-2.5 px-4 sm:text-sm" />
                </div>
                <div>
                  <label htmlFor="email" className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Email Address</label>
                  <input type="email" name="email" id="email" defaultValue={initialData.email} className="glass-input block w-full rounded-xl py-2.5 px-4 sm:text-sm" />
                </div>
                <div>
                  <label htmlFor="city" className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">City</label>
                  <input type="text" name="city" id="city" defaultValue={initialData.city} className="glass-input block w-full rounded-xl py-2.5 px-4 sm:text-sm" />
                </div>
                <div>
                  <label htmlFor="address" className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Address / Street</label>
                  <input type="text" name="address" id="address" defaultValue={initialData.address} placeholder="e.g. Main Bazaar, Street #2" className="glass-input block w-full rounded-xl py-2.5 px-4 sm:text-sm" />
                </div>
                <div>
                  <label htmlFor="balance" className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                    Opening / Initial Balance (PKR)
                  </label>
                  <input 
                    type="number" 
                    name="balance" 
                    id="balance" 
                    defaultValue={initialData.openingBalance ?? initialData.initialBalance ?? initialData.balance ?? 0} 
                    step="0.01" 
                    className="glass-input block w-full rounded-xl py-2.5 px-4 sm:text-sm font-mono font-bold" 
                  />
                  {isEditing && editingCustomer && (
                    <p className="text-[11px] text-slate-500 mt-1.5 font-medium">
                      Current Ledger Net Account Balance: <span className="font-mono font-bold text-amber-800">PKR {getCustomerNetAccountBalance(editingCustomer).toFixed(2)}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="bg-[#f8faf9] px-6 py-4 sm:px-8 flex justify-end gap-3 border-t border-slate-200">
              <button 
                type="button" 
                onClick={() => {
                  setShowAddForm(false);
                  setEditingCustomer(null);
                }} 
                className="inline-flex justify-center rounded-xl border border-slate-200 px-5 py-2.5 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none transition-colors"
              >
                Cancel
              </button>
              <button type="submit" className="inline-flex justify-center rounded-xl px-5 py-2.5 bg-[#0a382c] hover:bg-[#0d4a3b] text-sm font-bold text-white shadow-md shadow-emerald-950/10 focus:outline-none transition-colors">
                {isEditing ? 'Update Customer' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">Customers</h1>
          <p className="text-sm text-slate-500 mt-1">Manage customers and monitor ledger account balances</p>
        </div>
        <button 
          onClick={() => setShowAddForm(true)}
          className="flex items-center px-4 py-2.5 bg-[#0a382c] hover:bg-[#0d4a3b] text-white rounded-xl shadow-md shadow-emerald-950/10 transition-colors text-sm font-bold"
        >
          <Plus className="w-4 h-4 mr-2" />
          Add Customer
        </button>
      </div>

      {/* Financial Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-4 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Customers</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1.5 font-mono">{customers.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Active customer base</div>
        </div>

        <div className="glass-panel p-4 rounded-2xl border-amber-200/60 bg-amber-50/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800">Net Receivables</span>
            <Wallet className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-900 mt-1.5 font-mono">
            PKR {totalNetReceivables.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-amber-700/80 mt-0.5">Total ledger balance due</div>
        </div>

        <div className="glass-panel p-4 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-700">Accounts Due</span>
            <Clock className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-black text-rose-800 mt-1.5 font-mono">{pendingAccountsCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Pending ledger balances</div>
        </div>

        <div className="glass-panel p-4 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Settled Accounts</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-800 mt-1.5 font-mono">{settledAccountsCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Zero or cleared balance</div>
        </div>
      </div>

      <div className="glass-panel rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-150 bg-slate-50/50">
          <div className="relative max-w-sm">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-slate-450" />
            </div>
            <input
              type="text"
              placeholder="Search customers by name or mobile..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="glass-input block w-full pl-10 pr-3 py-2 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full divide-y divide-slate-100">
            <thead className="bg-[#f8faf9]">
              <tr>
                <th scope="col" className="px-6 py-4 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">Customer Details</th>
                <th scope="col" className="px-6 py-4 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider w-48 sm:w-56" title="Net Account Balance = Initial Balance + Total Invoiced - Total Paid - Return Value">
                  Net Balance
                </th>
                <th scope="col" className="px-6 py-4 text-right text-[10px] font-bold text-slate-500 uppercase tracking-wider w-36 sm:w-44">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={3} className="px-6 py-12 text-center text-slate-500">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0a382c] mx-auto"></div>
                  </td>
                </tr>
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-12 text-center text-slate-400 italic text-sm">
                    No customers found. Add a new customer to get started.
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map((customer) => {
                  const initialBal = getCustomerInitialBalance(customer);
                  const ledgerAgg = customerLedgerAggregateMap.get(customer.id);
                  const invoicedBal = ledgerAgg?.totalInvoiced || 0;
                  const paidBal = ledgerAgg?.totalPaid || 0;
                  const returnVal = ledgerAgg?.totalReturns || 0;
                  const netBal = getCustomerNetAccountBalance(customer);
                  const addressDisplay = [customer.address, customer.city].filter(Boolean).join(', ');

                  return (
                    <tr key={customer.id} className="hover:bg-[#f8faf9] transition-colors">
                      <td className="px-6 py-3.5">
                        <div className="flex items-start">
                          <div className="h-9 w-9 flex-shrink-0 bg-emerald-50 border border-emerald-100 text-[#0a382c] rounded-full flex items-center justify-center mt-0.5">
                            <Users className="h-4 w-4" />
                          </div>
                          <div className="ml-3 min-w-0">
                            <div className="text-sm font-bold text-slate-900 leading-snug">{customer.name}</div>
                            {/* Address and Contact Number displayed under Name with small fonts */}
                            <div className="mt-1 space-y-0.5">
                              <div className="flex items-center flex-wrap gap-x-2 text-xs text-slate-600">
                                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                                  <Phone className="w-3 h-3 text-[#0a382c] shrink-0" />
                                  {customer.mobile || 'No contact'}
                                </span>
                                {customer.email && (
                                  <>
                                    <span className="text-slate-300">•</span>
                                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                      <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                      {customer.email}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center gap-1 text-[11px] text-slate-500">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">
                                  {addressDisplay || 'Address: N/A'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap text-sm font-extrabold text-slate-900">
                        <div className="font-mono text-sm font-black">
                          PKR {netBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {netBal > 0 ? (
                            <span className="inline-block text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">
                              Pending
                            </span>
                          ) : (
                            <span className="inline-block text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                              Cleared
                            </span>
                          )}
                          {(initialBal !== 0 || invoicedBal > 0 || paidBal > 0 || returnVal > 0) && (
                            <span 
                              className="text-[10px] text-slate-400 font-medium font-mono hidden sm:inline" 
                              title={`Initial: PKR ${initialBal.toFixed(2)} | Invoiced: PKR ${invoicedBal.toFixed(2)} | Paid: PKR ${paidBal.toFixed(2)} | Returns: PKR ${returnVal.toFixed(2)} | Net Balance: PKR ${netBal.toFixed(2)}`}
                            >
                              (Init: {initialBal.toLocaleString('en-US', { maximumFractionDigits: 0 })} + Inv: {invoicedBal.toLocaleString('en-US', { maximumFractionDigits: 0 })} - Paid: {paidBal.toLocaleString('en-US', { maximumFractionDigits: 0 })}{returnVal > 0 ? ` - Ret: ${returnVal.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : ''})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap text-right text-sm font-semibold">
                        <button 
                          onClick={() => setLedgerCustomer(customer)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0a382c] text-xs font-bold transition-colors mr-2 border border-emerald-200 shadow-sm"
                          title="View Customer Invoices & Payment Ledger"
                        >
                          <Receipt className="w-3.5 h-3.5 text-emerald-700" />
                          Ledger
                        </button>
                        <button 
                          onClick={() => setEditingCustomer(customer)}
                          className="text-slate-400 hover:text-slate-800 mr-2 transition-colors p-1.5"
                          title="Edit Customer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => handleDeleteCustomer(customer.id)}
                          className="text-red-400 hover:text-red-600 transition-colors p-1.5"
                          title="Delete Customer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={currentPage}
          totalItems={filteredCustomers.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={handleItemsPerPageChange}
          itemName="customers"
        />
      </div>
    </div>
  );
}
