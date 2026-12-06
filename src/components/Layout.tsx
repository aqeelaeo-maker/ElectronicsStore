import React, { useState, useEffect, useMemo } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { 
  LayoutDashboard, 
  ShoppingCart,
  Package, 
  Users, 
  Building2, 
  Archive, 
  Settings,
  LogOut,
  Menu,
  X,
  ShieldCheck,
  User as UserIcon,
  FileText,
  Crown,
  Calendar,
  Clock,
  AlertTriangle,
  Trash2
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import { toast } from 'react-toastify';
import OfflineSyncBanner from './OfflineSyncBanner';
import { initDataListeners, useDataStore } from '../lib/dataStore';

const allNavigation = [
  { name: 'Dashboard', href: '/', icon: LayoutDashboard },
  { name: 'Sales', href: '/sales', icon: ShoppingCart },
  { name: 'Quotations', href: '/quotations', icon: FileText },
  { name: 'Products', href: '/products', icon: Package },
  { name: 'Customers', href: '/customers', icon: Users },
  { name: 'Vendors', href: '/vendors', icon: Building2 },
  { name: 'Inventory', href: '/inventory', icon: Archive },
  { name: 'Trash', href: '/trash', icon: Trash2 },
  { name: 'Settings', href: '/settings', icon: Settings },
];

export default function Layout() {
  const { user, storeId, logout, clearSessionUser, activeRole, activeUser, sessionUser, switchActiveRole, isUser, isSuperAdmin, packageExpiryDate, packageName } = useAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const storeDetails = useDataStore((s) => s.storeDetails);
  const trashCount = useDataStore((s) => s.trash?.length || 0);

  // User role can view: Dashboard, Sales, Quotations, Products, Customers, Trash
  // Admin role can view everything in the application
  const visibleNavigation = isUser
    ? allNavigation.filter(item => ['Dashboard', 'Sales', 'Quotations', 'Products', 'Customers', 'Trash'].includes(item.name))
    : allNavigation;

  // Initialize store-wide data streaming once across all tabs
  useEffect(() => {
    if (!storeId) return;
    const unsubscribe = initDataListeners(storeId);
    return () => unsubscribe();
  }, [storeId]);

  const getInitials = (name: string) => {
    if (!name) return 'EM';
    return name
      .split(' ')
      .filter(Boolean)
      .map(word => word[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const daysUntilExpiry = useMemo(() => {
    if (!packageExpiryDate || packageExpiryDate === 'Lifetime' || isSuperAdmin) return null;
    try {
      const now = new Date();
      const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const cleanStr = packageExpiryDate.trim().split('T')[0];
      const parts = cleanStr.split('-');
      if (parts.length !== 3) return null;
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      const expiryMidnight = new Date(year, month, day).getTime();
      return Math.round((expiryMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
    } catch {
      return null;
    }
  }, [packageExpiryDate, isSuperAdmin]);

  const isExpiringSoon = daysUntilExpiry !== null && daysUntilExpiry <= 2 && daysUntilExpiry >= 0;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen]);

  return (
    <div className="h-[100dvh] min-h-[100dvh] bg-[#f3f6f5] flex text-slate-800 relative overflow-hidden font-sans">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm lg:hidden transition-opacity"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div className={cn(
        "fixed inset-y-0 left-0 z-50 w-52 sm:w-48 lg:w-40 bg-[#0a382c] transform transition-transform duration-200 ease-in-out lg:translate-x-0 lg:static lg:flex-shrink-0 flex flex-col shadow-xl",
        sidebarOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="h-14 flex items-center justify-between px-2.5 border-b border-emerald-900/40 bg-[#072d23]">
          <span className="text-xs font-extrabold tracking-tight text-white flex items-center gap-1.5 min-w-0 flex-1">
            {storeDetails.logoUrl ? (
              <img src={storeDetails.logoUrl} alt="Store Logo" className="h-6 w-6 rounded-lg object-cover flex-shrink-0" referrerPolicy="no-referrer" />
            ) : (
              <div className="h-6 w-6 rounded-lg bg-[#f0b90b] text-slate-950 flex items-center justify-center font-black text-[10px] shadow flex-shrink-0">
                {getInitials(storeDetails.name || 'ElectroManage')}
              </div>
            )}
            <span className="truncate text-xs font-bold">{storeDetails.name || 'ElectroManage'}</span>
          </span>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-300 hover:text-white transition-colors ml-1 p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto py-2.5">
          <nav className="px-1.5 space-y-0.5">
            {visibleNavigation.map((item) => {
              const isActive = location.pathname === item.href || (item.href !== '/' && location.pathname.startsWith(item.href));
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={cn(
                    "flex items-center px-2 py-1.5 text-xs font-semibold rounded-lg group transition-all duration-150 border",
                    isActive 
                      ? "bg-[#195d4e] text-white border-[#227261] shadow-sm shadow-emerald-950/20" 
                      : "text-emerald-100/80 hover:bg-[#124d3f]/40 border-transparent hover:text-white"
                  )}
                >
                  <item.icon 
                    className={cn(
                      "flex-shrink-0 mr-1.5 h-3.5 w-3.5 transition-colors duration-150",
                      isActive ? "text-emerald-300" : "text-emerald-300/60 group-hover:text-emerald-200"
                    )} 
                  />
                  <span className="truncate text-[11.5px] flex-1">{item.name}</span>
                  {item.name === 'Trash' && trashCount > 0 && (
                    <span className="ml-1 px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-500 text-white shadow-2xs">
                      {trashCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Support Section */}
        <div className="mx-1.5 mb-2 p-1.5 rounded-lg bg-[#092f25] border border-emerald-900/40">
          <div className="flex items-center gap-1.5">
            <div className="p-1 bg-[#125d4c] rounded-md text-emerald-400 flex items-center justify-center shrink-0">
              <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
                <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.513 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.457L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.825 1.451 5.436 0 9.86-4.37 9.864-9.799.002-2.63-1.023-5.101-2.885-6.965C16.528 2.01 14.069.986 11.44.986c-5.442 0-9.866 4.372-9.87 9.802 0 1.73.463 3.42 1.34 4.947l-.997 3.641 3.734-.978zm11.567-7.619c-.302-.15-1.788-.876-2.057-.973-.269-.099-.465-.15-.659.15-.195.299-.752.973-.922 1.17-.17.195-.34.22-.641.07-1.125-.565-1.899-1.025-2.656-2.316-.2-.34.2-.315.572-1.055.062-.125.031-.235-.015-.33-.047-.095-.465-1.11-.637-1.524-.167-.402-.351-.347-.481-.353-.125-.004-.268-.005-.412-.005-.144 0-.379.054-.577.269-.198.215-.756.734-.756 1.792s.772 2.08 1.055 2.457c.284.377 1.543 2.338 3.723 3.269.519.222.923.355 1.238.455.52.164.993.14 1.368.085.418-.06 1.788-.726 2.042-1.427.254-.7.254-1.3.178-1.427-.076-.125-.284-.199-.586-.349z"/>
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-white truncate">Need Support?</p>
              <p className="text-[8.5px] text-emerald-300 truncate">Customer service</p>
            </div>
          </div>
        </div>

        <div className="p-1.5 border-t border-emerald-900/60 bg-[#072d23]">
          <div className="flex items-center p-1 rounded-lg bg-[#0d3c30] border border-emerald-900/50">
            <div className="flex-shrink-0">
              <div className={cn(
                "h-6 w-6 rounded-full flex items-center justify-center text-white font-extrabold shadow-sm text-[9px]",
                activeRole === 'Admin' ? "bg-emerald-600" : "bg-blue-600"
              )}>
                {activeRole === 'Admin' ? (
                  <ShieldCheck className="w-3 h-3 text-white" />
                ) : (
                  <UserIcon className="w-3 h-3 text-white" />
                )}
              </div>
            </div>
            <div className="ml-1.5 min-w-0 flex-1">
              <p className="text-[10px] font-bold text-white truncate">
                {sessionUser?.name || activeUser?.name || (activeRole === 'Admin' ? 'Admin' : 'User')}
              </p>
              <div className="flex items-center gap-1 mt-0.5">
                <span className={cn(
                  "px-1 py-0.2 rounded text-[7.5px] font-black uppercase tracking-wider",
                  activeRole === 'Admin' ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" : "bg-blue-500/20 text-blue-200 border border-blue-500/30"
                )}>
                  {activeRole}
                </span>
                <span className="text-[8.5px] text-emerald-200/70 truncate font-mono">
                  @{sessionUser?.username || (activeRole === 'Admin' ? 'admin' : 'user')}
                </span>
              </div>
            </div>
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button 
              type="button"
              onClick={() => {
                clearSessionUser();
                toast.info('Store session ended. Select Admin or User login.');
              }}
              className="flex-1 flex items-center justify-center px-1 py-1 text-[9px] font-bold text-emerald-200 bg-emerald-950/50 hover:bg-emerald-900/70 border border-emerald-800/40 rounded-lg transition-all cursor-pointer shadow-2xs"
              title="Switch between Admin and User login"
            >
              <Users className="w-2.5 h-2.5 mr-0.5" />
              Switch
            </button>
            <button 
              type="button"
              onClick={() => logout()}
              className="flex-1 flex items-center justify-center px-1 py-1 text-[9px] font-bold text-red-300 bg-red-950/20 hover:bg-red-950/40 border border-red-900/30 rounded-lg transition-all cursor-pointer shadow-2xs"
              title="Sign out of store and Google account"
            >
              <LogOut className="w-2.5 h-2.5 mr-0.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden relative z-10">
        <OfflineSyncBanner />
        <header className="h-14 bg-white border-b border-slate-200/80 flex items-center justify-between px-4 lg:px-6 shrink-0 shadow-sm z-20">
          <button 
            onClick={() => setSidebarOpen(true)}
            className="p-2 -ml-2 text-slate-500 hover:text-slate-800 lg:hidden transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          
          <div className="flex items-center space-x-1.5 sm:space-x-3 ml-auto shrink-0">
             {/* Package Expiry or Super Admin Badge */}
             {isSuperAdmin ? (
               <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 border border-amber-200/80 rounded-xl text-xs font-bold text-amber-900 shadow-2xs">
                 <Crown className="w-3.5 h-3.5 text-amber-600" />
                 <span>Super Admin</span>
               </div>
             ) : packageExpiryDate ? (
               <div className={cn(
                 "hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border shadow-2xs transition-all",
                 isExpiringSoon
                   ? "bg-rose-50 text-rose-950 border-rose-300 animate-pulse"
                   : packageExpiryDate === 'Lifetime'
                     ? "bg-amber-50 text-amber-900 border-amber-200"
                     : "bg-emerald-50 text-emerald-900 border-emerald-200"
               )}>
                 {isExpiringSoon ? (
                   <AlertTriangle className="w-3.5 h-3.5 text-rose-600 animate-bounce" />
                 ) : (
                   <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                 )}
                 <span>
                   {isExpiringSoon
                     ? (daysUntilExpiry === 0 ? '⚠️ Expiring Today!' : `⚠️ Exp: ${daysUntilExpiry}d Left`)
                     : (packageExpiryDate === 'Lifetime' ? 'Lifetime Package' : `Exp: ${packageExpiryDate}`)}
                 </span>
               </div>
             ) : null}

             {/* Role Status or Admin Preview Switcher */}
             {sessionUser?.role === 'User' ? (
               <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 bg-blue-50 text-blue-900 border border-blue-200 rounded-xl text-xs font-bold shrink-0">
                 <UserIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                 <span>User Mode<span className="hidden sm:inline"> (Restricted)</span></span>
               </div>
             ) : (
               <div className="flex items-center gap-0.5 sm:gap-1 bg-slate-100 p-0.5 sm:p-1 rounded-xl border border-slate-200 shrink-0">
                 <button
                   type="button"
                   onClick={() => {
                     if (activeRole !== 'Admin') {
                       switchActiveRole('Admin');
                       toast.success('Switched to Admin role: Full access restored');
                     }
                   }}
                   className={cn(
                     "px-2 sm:px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 sm:gap-1.5 cursor-pointer touch-manipulation",
                     activeRole === 'Admin'
                       ? "bg-[#0a382c] text-white shadow-xs"
                       : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                   )}
                   title="Admin view (Full access to all modules and financials)"
                 >
                   <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                   <span>Admin</span>
                 </button>
                 <button
                   type="button"
                   onClick={() => {
                     if (activeRole !== 'User') {
                       switchActiveRole('User');
                       toast.info('Switched to User preview: Only Dashboard, Sales, Products, Customers accessible.');
                     }
                   }}
                   className={cn(
                     "px-2 sm:px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 sm:gap-1.5 cursor-pointer touch-manipulation",
                     activeRole === 'User'
                       ? "bg-blue-700 text-white shadow-xs"
                       : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                   )}
                   title="Test User view (Restricted: Dashboard, Sales, Products, Customers only)"
                 >
                   <UserIcon className="w-3.5 h-3.5 shrink-0" />
                   <span>User</span>
                 </button>
               </div>
             )}

             {/* Profile selection with dynamic store name and logo */}
             <div className="flex items-center gap-1.5 sm:gap-2.5 bg-slate-50 hover:bg-slate-100 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-full border border-slate-200 transition-all cursor-pointer shrink-0">
               {storeDetails.logoUrl && (
                 <img src={storeDetails.logoUrl} alt="Store Logo" className="h-5 w-5 rounded-full object-cover flex-shrink-0" referrerPolicy="no-referrer" />
               )}
               <span className="text-xs font-bold text-slate-700 max-w-[85px] sm:max-w-[150px] truncate hidden sm:inline-block">
                 {storeDetails.name || 'ElectroManage'}
               </span>
               {!storeDetails.logoUrl && (
                 <div className="h-6 w-6 rounded-full bg-[#0a382c] flex items-center justify-center text-emerald-300 text-[10px] font-black flex-shrink-0">
                   {getInitials(storeDetails.name || 'ElectroManage')}
                 </div>
               )}
             </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-2.5 sm:p-4 lg:p-6 overscroll-y-contain">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
