import { useState, useEffect, useRef } from 'react';
import { Menu, X, ShoppingBag, ShoppingCart, Search, ArrowRight, CheckCircle2, Check, Home, LayoutGrid, BadgePercent, Package, Wallet, Shirt } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { db } from '../lib/firebase';
import { collection, getDocs, query, where, onSnapshot, doc, limit } from 'firebase/firestore';

import ImageWithFallback from './ImageWithFallback';
import ThemeToggle from './ThemeToggle';
import { useTheme } from '../hooks/useTheme';
import { useSettings } from '../hooks/useSettings';
import { useLanguage } from '../context/LanguageContext';
import { useCurrency } from '../context/CurrencyContext';
import { getLocalizedCurrency } from '../lib/currencyUtils';
import { getCustomerWalletId } from '../lib/wallet';
import { safeLocalGet, safeJsonParse } from '../lib/safeStorage';

import { getCustomerStorage } from '../lib/customerStorage';
const isNewArrivalsCategory = (category) => {
    const name = typeof category === 'string' ? category : category?.name;
    return String(name || '').trim() === 'كل ماهو جديد';
};

const SIZE_GUIDE_ROWS = [
    { size: 'S', minWeight: 49, maxWeight: 61, minHeight: 160, maxHeight: 165 },
    { size: 'M', minWeight: 61, maxWeight: 70, minHeight: 165, maxHeight: 170 },
    { size: 'L', minWeight: 70, maxWeight: 77, minHeight: 170, maxHeight: 175 },
    { size: 'XL', minWeight: 77, maxWeight: 87, minHeight: 175, maxHeight: 180 },
    { size: '2XL', minWeight: 87, maxWeight: 90, minHeight: 180, maxHeight: 185 },
];

const Navbar = ({ onCategoryDrawerChange }) => {
    const { theme } = useTheme();
    const { t, language, direction, setStoreLanguage } = useLanguage();
    const { generalSettings, imageSettings, interfaceSettings } = useSettings();
    const { activeCurrency, toggleCurrency, currencySymbol, convertPrice, formatPrice } = useCurrency();
    const currency = currencySymbol;
    const [isOpen, setIsOpen] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [cartCount, setCartCount] = useState(0);
    const [isCartOpen, setIsCartOpen] = useState(false);
    const [isCurrencyOpen, setIsCurrencyOpen] = useState(false);
    const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
    const [sizeGuideHeight, setSizeGuideHeight] = useState(165);
    const [sizeGuideWeight, setSizeGuideWeight] = useState(70);
    const sizeGuideRecommendedSize = (() => {
        const matches = SIZE_GUIDE_ROWS.filter(row => (
            sizeGuideWeight >= row.minWeight && sizeGuideWeight <= row.maxWeight
            && sizeGuideHeight >= row.minHeight && sizeGuideHeight <= row.maxHeight
        ));
        if (matches.length > 0) return matches[matches.length - 1].size;

        const distance = (value, min, max) => value < min ? min - value : value > max ? value - max : 0;
        return SIZE_GUIDE_ROWS
            .map((row, index) => ({
                size: row.size,
                index,
                score: distance(sizeGuideWeight, row.minWeight, row.maxWeight) / 10
                    + distance(sizeGuideHeight, row.minHeight, row.maxHeight) / 10,
            }))
            .sort((a, b) => a.score - b.score || a.index - b.index)[0].size;
    })();
    const [walletDisplayCurrency, setWalletDisplayCurrency] = useState(activeCurrency);
    const cartRef = useRef(null);
    const currencyRef = useRef(null);
    const [categories, setCategories] = useState(() => {
        try {
            const cached = safeJsonParse(safeLocalGet('cached_all_categories') || safeLocalGet('cached_categories'), []);
            return Array.isArray(cached) ? cached.filter(category => !isNewArrivalsCategory(category)) : [];
        } catch {
            return [];
        }
    });
    // Search State
    const [searchTerm, setSearchTerm] = useState("");
    const [searchResults, setSearchResults] = useState([]);
    const [isSearching, setIsSearching] = useState(false);
    const searchProductsRef = useRef(null);
    const searchProductsRequestRef = useRef(null);
    const searchRequestIdRef = useRef(0);
    const [walletBalance, setWalletBalance] = useState(0);
    const [walletId, setWalletId] = useState(() => getCustomerWalletId());
    const [walletEnabled, setWalletEnabled] = useState(true);

    const location = useLocation();
    const navigate = useNavigate();
    const isProductPage = location.pathname.startsWith('/product');

    // Close sidebar/cart on route change
    useEffect(() => {
        setIsOpen(false);
        setIsSearchOpen(false);
        setIsCartOpen(false);
    }, [location]);

    useEffect(() => {
        onCategoryDrawerChange?.(isOpen);
    }, [isOpen, onCategoryDrawerChange]);

    useEffect(() => {
        setWalletDisplayCurrency(activeCurrency);
    }, [activeCurrency]);

    const loadSearchProducts = async () => {
        if (searchProductsRef.current) return searchProductsRef.current;
        if (!searchProductsRequestRef.current) {
            searchProductsRequestRef.current = getDocs(query(collection(db, "products"), limit(200)))
                .then(querySnapshot => querySnapshot.docs.map(productDoc => ({
                    id: productDoc.id,
                    ...productDoc.data()
                })))
                .then(products => {
                    searchProductsRef.current = products;
                    return products;
                })
                .finally(() => {
                    searchProductsRequestRef.current = null;
                });
        }
        return searchProductsRequestRef.current;
    };

    useEffect(() => {
        if (!isSearchOpen || searchProductsRef.current) return;
        loadSearchProducts().catch(error => console.error("Search preload error:", error));
    }, [isSearchOpen]);

    // Reuse the Home page category listener when already on the storefront.
    useEffect(() => {
        const handleCategoryUpdate = (event) => {
            const next = Array.isArray(event.detail) ? event.detail : [];
            setCategories(next.filter(category => !isNewArrivalsCategory(category)));
        };
        window.addEventListener('milano-categories-updated', handleCategoryUpdate);
        if (location.pathname === '/') return () => window.removeEventListener('milano-categories-updated', handleCategoryUpdate);
        const fetchCategories = async () => {
            try {
                const querySnapshot = await getDocs(collection(db, "categories"));
                const cats = querySnapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }));
                // Sort by order field
                cats.sort((a, b) => (a.order || 9999) - (b.order || 9999));
                setCategories(cats.filter(category => !isNewArrivalsCategory(category)));
            } catch (err) {
                console.error("Error fetching categories for navbar:", err);
                setCategories([]); // Fallback to empty
            }
        };
        fetchCategories();
        return () => window.removeEventListener('milano-categories-updated', handleCategoryUpdate);
    }, [location.pathname]);

    const [cartItems, setCartItems] = useState([]);

    // Listen for cart updates
    // Listen for cart updates
    const updateCartCount = () => {
        try {
            const stored = getCustomerStorage().getItem('cart');
            const cart = safeJsonParse(stored, []);
            if (!Array.isArray(cart)) throw new Error("Invalid cart format");

            const count = cart.reduce((total, item) => total + (item.quantity || 1), 0);
            setCartCount(count);
            setCartItems(cart);
        } catch (error) {
            console.error("Cart data corrupted, resetting:", error);
            getCustomerStorage().removeItem('cart');
            setCartCount(0);
            setCartItems([]);
        }
    };

    const cartTotal = cartItems.reduce((acc, item) => acc + (item.price * (item.quantity || 1)), 0);

    useEffect(() => {
        // Initial count
        updateCartCount();

        const handleCartUpdate = () => {
            updateCartCount();
            // setIsCartOpen(true); // Don't open popover automatically
        };

        window.addEventListener('cart-updated', handleCartUpdate);
        return () => window.removeEventListener('cart-updated', handleCartUpdate);
    }, []);

    useEffect(() => {
        const refreshWalletSession = () => setWalletId(getCustomerWalletId());
        window.addEventListener('milano-wallet-session-changed', refreshWalletSession);
        return () => window.removeEventListener('milano-wallet-session-changed', refreshWalletSession);
    }, []);

    useEffect(() => {
        const unsubscribe = onSnapshot(doc(db, 'settings', 'wallet'), snapshot => {
            setWalletEnabled(snapshot.data()?.enabled !== false);
        }, error => console.error('Wallet availability listener:', error));
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        if (!walletEnabled) {
            setWalletBalance(0);
            return undefined;
        }
        const unsubscribe = onSnapshot(doc(db, 'customer_wallets', walletId), snapshot => {
            setWalletBalance(snapshot.exists() ? Number(snapshot.data().balance || 0) : 0);
        }, error => console.error('Customer wallet listener:', error));
        return () => unsubscribe();
    }, [walletId, walletEnabled]);

    // Search Handler
    const handleSearch = async (term) => {
        const normalizedTerm = typeof term === 'string' ? term : String(term ?? '');
        setSearchTerm(normalizedTerm);
        if (normalizedTerm.trim().length < 2) {
            searchRequestIdRef.current += 1;
            setSearchResults([]);
            setIsSearching(false);
            return;
        }

        const requestId = ++searchRequestIdRef.current;
        setIsSearching(true);
        try {
            const products = await loadSearchProducts();
            if (requestId !== searchRequestIdRef.current) return;
            const searchLower = normalizedTerm.toLowerCase().trim();
            const results = products.filter(product => {
                if (product.hidden) return false; // Hide hidden products from search

                const nameMatch = String(product.name ?? product.title ?? '').toLowerCase().includes(searchLower);
                // Check ID (SKU) exact match or prefix
                const idMatch = String(product.id ?? '').toLowerCase().includes(searchLower);
                const codeMatch = String(product.code ?? '').toLowerCase().includes(searchLower);
                return nameMatch || idMatch || codeMatch;
            });

            setSearchResults(results);
        } catch (error) {
            console.error("Search error:", error);
            if (requestId === searchRequestIdRef.current) setSearchResults([]);
        } finally {
            if (requestId === searchRequestIdRef.current) setIsSearching(false);
        }
    };

    // Close cart click-away
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (isCartOpen && cartRef.current && !cartRef.current.contains(event.target)) {
                setIsCartOpen(false);
            }
            if (isCurrencyOpen && currencyRef.current && !currencyRef.current.contains(event.target)) {
                setIsCurrencyOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isCartOpen, isCurrencyOpen]);


    return (
        <>
            <nav className="bg-white dark:bg-brand-black text-gray-900 dark:text-white border-b border-gray-200 dark:border-white/5 sticky top-0 z-50 transition-colors duration-300">
                <div className="w-full px-3 md:px-4">
                    <div className="flex justify-between h-16 items-center">

                        {/* Right Section: Title (RTL Order) */}
                        <div className="flex items-center gap-0 pointer-events-auto">
                            {/* Store Title & Logo */}
                            <Link to="/" className="flex items-center gap-2 md:gap-3 font-black text-lg md:text-xl text-gray-900 dark:text-white hover:text-blue-500 transition-colors whitespace-nowrap pl-2">
                                <img
                                    src={imageSettings?.profileImage || "/logo-rounded.png"}
                                    alt="Milano Logo"
                                    className="w-9 h-9 md:w-10 md:h-10 object-contain rounded-xl shadow-sm"
                                    onError={(e) => {
                                        e.target.src = "/nav-logo.png";
                                    }}
                                    draggable="false"
                                />
                                <span className="pt-1">{generalSettings?.storeName || 'متجر ميلانو'}</span>
                            </Link>
                        </div>

                        {/* Left Section: Search & Theme & Categories (Reordered: Search Right, Theme Middle, Categories Left) */}
                        <div className="flex items-center gap-1.5 md:gap-2">
                            {/* Customer Wallet */}
                            {walletEnabled && <div
                                style={{ position: 'relative', left: '-30px' }}
                                className="flex h-9 items-center gap-1.5 rounded-xl border border-emerald-300/80 bg-emerald-100/75 px-2.5 text-emerald-700 shadow-sm transition-all hover:bg-emerald-200 active:scale-95 dark:border-emerald-400/40 dark:bg-emerald-400/15 dark:text-emerald-200 dark:hover:bg-emerald-400/20 md:h-10"
                                aria-label="محفظة المتجر"
                            >
                                <Wallet className="h-4 w-4 shrink-0" strokeWidth={2.4}/>
                                <span dir="ltr" className="font-sans text-[11px] font-black tabular-nums md:text-xs">$ {Math.round(convertPrice(walletBalance, walletDisplayCurrency)).toLocaleString('en-US')}</span>
                            </div>}
                            {/* Search (Restored Frame + Centered) */}
                            <div style={{ position: 'relative', left: '-30px' }} className="flex flex-col items-center gap-1 translate-y-[5px]">
                                <button
                                    onClick={() => setIsSearchOpen(true)}
                                    className="group flex h-11 w-11 items-center justify-center text-gray-700 transition-all active:scale-95 md:h-12 md:w-12 dark:text-gray-300"
                                >
                                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-gray-200 bg-gray-100 shadow-sm transition-colors group-hover:bg-gray-200 dark:border-white/10 dark:bg-[#1c1c1e] dark:group-hover:bg-white/5 md:h-10 md:w-10"><Search className="h-5 w-5 text-gray-600 dark:text-gray-400 md:h-5.5 md:w-5.5" strokeWidth={2.5} /></span>
                                </button>
                                <span className="text-[9px] md:text-[10px] font-black opacity-0 leading-none select-none">.</span>
                            </div>

                            {/* Theme Toggle (Restored Frame + Centered) */}
                            <div style={{ position: 'relative', left: '-20px' }} className="flex flex-col items-center gap-1 translate-y-[5px]">
                                <div className="transition-all w-11 h-11 md:w-12 md:h-12 flex items-center justify-center">
                                    <ThemeToggle />
                                </div>
                                <span className="text-[9px] md:text-[10px] font-black opacity-0 leading-none select-none">.</span>
                            </div>

                            {/* Categories (Frameless + Leftmost) */}
                            <button 
                                onClick={() => setIsOpen(true)}
                                style={{ position: 'relative', left: '-10px' }}
                                className="flex flex-col items-center gap-1 group -translate-y-[4.5px] cursor-pointer"
                                aria-label="Categories"
                            >
                                <div className="w-11 h-11 md:w-12 md:h-12 flex items-center justify-center text-purple-600 dark:text-purple-400 transition-all group-active:scale-90">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" className="w-[22px] h-[22px] md:w-[24px] md:h-[24px]">
                                        <rect width="7" height="7" x="14" y="3" rx="1.5" />
                                        <rect width="7" height="7" x="3" y="14" rx="1.5" />
                                        <rect width="7" height="7" x="14" y="14" rx="1.5" />
                                        <path d="M8 8 L6.5 10.5 L5 8 L2.5 6.5 L5 5 L6.5 2.5 L8 5 L10.5 6.5 z" />
                                    </svg>
                                </div>
                                <span className="text-[11px] md:text-[12px] font-black text-black dark:text-white tracking-tighter leading-none mt-[-5px]">{language === 'ar' ? 'الفئات' : 'Categories'}</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Search Modal Overlay - Full Screen */}
                <AnimatePresence>
                    {isSearchOpen && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="fixed inset-0 bg-black/90 backdrop-blur-sm z-[200] flex items-start justify-center pt-16 px-4"
                            onClick={() => setIsSearchOpen(false)}
                        >
                            <motion.div
                                initial={{ scale: 0.95, opacity: 0, y: -20 }}
                                animate={{ scale: 1, opacity: 1, y: 0 }}
                                exit={{ scale: 0.95, opacity: 0, y: -20 }}
                                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full max-w-xl"
                                dir="rtl"
                            >
                                <div className="bg-white dark:bg-[#2a2e35] rounded-2xl shadow-2xl overflow-hidden border border-gray-200 dark:border-white/10 min-h-[500px] flex flex-col">
                                    {/* Search Input */}
                                    <div className="p-4 border-b border-gray-100 dark:border-white/5">
                                        <div className="flex gap-2 items-center">
                                            <div className="relative flex-1">
                                                <input
                                                    autoFocus
                                                    type="text"
                                                    value={searchTerm}
                                                    onChange={(e) => handleSearch(e.target.value)}
                                                    placeholder={t('nav.search_placeholder')}
                                                    className="w-full bg-gray-50 dark:bg-[#1a1d23] border border-gray-200 dark:border-white/10 rounded-xl py-3 pr-4 pl-12 text-sm text-gray-900 dark:text-white placeholder:text-gray-500 focus:outline-none focus:border-[#5dade2] transition-colors"
                                                />
                                                <div className="absolute left-3 top-1/2 -translate-y-1/2">
                                                    {isSearching ? (
                                                        <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                                                    ) : (
                                                        <Search className="h-5 w-5 text-gray-500" />
                                                    )}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setIsSearchOpen(false)}
                                                aria-label={language === 'ar' ? 'إغلاق البحث' : 'Close search'}
                                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500 text-white shadow-sm transition-colors hover:bg-red-600 active:scale-95"
                                            >
                                                <X size={20} strokeWidth={2.5} />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Search Results */}
                                    <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                                        {searchTerm.length > 1 && searchResults.length === 0 && !isSearching ? (
                                            <div className="flex flex-col items-center justify-center h-40 text-gray-500 text-center">
                                                <Search className="w-12 h-12 mb-2 opacity-20" />
                                                <p>لم يتم العثور على نتائج</p>
                                            </div>
                                        ) : (
                                            <div className="grid grid-cols-1 gap-3">
                                                {searchResults.map((product) => (
                                                    <Link
                                                        key={product.id}
                                                        to={`/product/${product.id}`}
                                                        onClick={() => setIsSearchOpen(false)}
                                                        className="flex items-center gap-4 p-3 rounded-xl bg-gray-50 dark:bg-white/5 hover:bg-gray-100 dark:hover:bg-white/10 transition-colors border border-transparent hover:border-gray-200 dark:hover:border-white/5"
                                                    >
                                                        <div className="w-16 h-16 rounded-lg overflow-hidden bg-white shrink-0">
                                                            <ImageWithFallback src={product.mainImage} className="w-full h-full object-cover" />
                                                        </div>
                                                        <div className="flex-1 text-right">
                                                        <h4 className="font-bold text-gray-900 dark:text-white text-sm line-clamp-1">{String(product.name ?? product.title ?? '')}</h4>
                                                            <div className="flex items-center gap-2 mt-1">
                                                                <span className="text-[#4ade80] font-black text-xs">{formatPrice(product.priceAfterDiscount && Number(product.priceAfterDiscount) < Number(product.price) ? product.priceAfterDiscount : product.price)}</span>
                                                                {!interfaceSettings?.hideSKU && (
                                                                    <span className="text-[10px] text-gray-400 bg-gray-200 dark:bg-white/10 px-1.5 py-0.5 rounded font-mono">
                                                                            {String(product.code ?? (product.id || '').slice(0, 6).toUpperCase())}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <ArrowRight size={16} className="text-gray-400 flip-rtl" />
                                                    </Link>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Sidebar Drawer */}
                <AnimatePresence>
                    {isOpen && (
                        <div className="fixed inset-0 z-[150] flex justify-end">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setIsOpen(false)}
                                className="fixed inset-0 bg-black/70 backdrop-blur-sm"
                            />

                            <motion.div
                                initial={{ x: direction === 'rtl' ? '-100%' : '100%' }}
                                animate={{ x: 0 }}
                                exit={{ x: direction === 'rtl' ? '-100%' : '100%' }}
                                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                                className="relative w-80 max-w-[85vw] bg-white dark:bg-zinc-950 h-dvh max-h-dvh shadow-2xl overflow-y-auto overscroll-contain"
                            >
                                <div className="p-4 sm:p-6 pb-8 flex flex-col min-h-full text-start">
                                    {/* Sidebar Header: Categories Icon & Text */}
                                    <div className="flex justify-between items-center mb-4 border-b border-gray-100 dark:border-white/5 pb-3 px-1">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-10 h-10 flex items-center justify-center text-purple-600 dark:text-purple-400">
                                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="w-[24px] h-[24px] md:w-[28px] md:h-[28px]">
                                                    <rect width="7" height="7" x="14" y="3" rx="1.5" />
                                                    <rect width="7" height="7" x="3" y="14" rx="1.5" />
                                                    <rect width="7" height="7" x="14" y="14" rx="1.5" />
                                                    <path d="M8 8 L6.5 10.5 L5 8 L2.5 6.5 L5 5 L6.5 2.5 L8 5 L10.5 6.5 z" />
                                                </svg>
                                            </div>
                                            <span className="text-black dark:text-white font-black text-xl md:text-2xl tracking-tight">{language === 'ar' ? 'الفئات' : 'Categories'}</span>
                                        </div>
                                        <button onClick={() => setIsOpen(false)} className="w-9 h-9 md:w-10 md:h-10 flex items-center justify-center hover:bg-brand-red/10 hover:text-brand-red rounded-full transition-all group">
                                            <X size={22} className="text-gray-600 dark:text-gray-300 transition-transform group-hover:rotate-90" />
                                        </button>
                                    </div>

                                    <div className="space-y-4">
                                        {/* Dynamic Categories Section */}
                                        <div>
                                            <div className="flex flex-col mb-2 px-2 items-start">
                                                <div className="w-fit">
                                                    <h4 className="text-gray-500 dark:text-gray-400 text-[11px] font-black uppercase tracking-[0.2em]">{t('nav.browse_categories')}</h4>
                                                    <div className="h-1 w-full bg-red-600 mt-1 rounded-full"></div>
                                                </div>
                                            </div>
                                            <div className="space-y-0.5">
                                                {categories.length > 0 ? (
                                                    categories.map((cat, idx) => (
                                                        <Link
                                                            key={cat.id || idx}
                                                            to={`/category/${encodeURIComponent(cat.name)}`}
                                                            onClick={() => setIsOpen(false)}
                                                            className="block py-2 px-3.5 text-[13.5px] font-bold text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 border border-transparent hover:border-gray-200 dark:hover:border-white/5 transition-all rounded-[12px]"
                                                            draggable="false"
                                                        >
                                                            {cat.name}
                                                        </Link>
                                                    ))
                                                ) : (
                                                    <div className="px-4 py-2 text-xs text-gray-500 font-bold">{t('common.loading')}</div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="mt-3 -translate-y-2 flex w-full justify-end px-2" dir="ltr">
                                            <button
                                                type="button"
                                                onClick={() => setSizeGuideOpen(true)}
                                                className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-black text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-700 active:scale-95"
                                            >
                                                {language === 'ar' ? 'معرفة مقاسي' : 'Find my size'}
                                                <Shirt size={16} strokeWidth={2.5} aria-hidden="true" />
                                            </button>
                                        </div>

                                        {/* Storefront-only language switcher inside the side categories drawer. */}
                                        {!isOpen && <div className="mt-[76px] flex -translate-x-2 -translate-y-11 w-full flex-col items-start px-2" dir="ltr">
                                            <div className="w-fit">
                                                <div className="flex items-center justify-end gap-1 text-[13px] font-black" dir="rtl">
                                                    <button type="button" onClick={() => setStoreLanguage('ar')} className={`rounded-md px-2 py-1 transition ${language === 'ar' ? 'bg-blue-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10'}`}>عربي</button>
                                                    <span className="text-gray-400">/</span>
                                                    <button type="button" onClick={() => setStoreLanguage('en')} className={`rounded-md px-2 py-1 transition ${language === 'en' ? 'bg-blue-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10'}`}>English</button>
                                                </div>
                                                <div className="mt-1 h-1 w-full rounded-full bg-blue-500"></div>
                                            </div>
                                        </div>}

                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>

                <AnimatePresence>
                    {sizeGuideOpen && (
                        <motion.div
                            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/60 px-5 backdrop-blur-sm"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setSizeGuideOpen(false)}
                        >
                            <motion.div
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="size-guide-title"
                                className="relative w-full max-w-sm rounded-2xl bg-white p-5 text-gray-900 shadow-2xl dark:bg-zinc-900 dark:text-white"
                                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                onClick={(event) => event.stopPropagation()}
                            >
                                <button
                                    type="button"
                                    onClick={() => setSizeGuideOpen(false)}
                                    className="absolute left-3 top-3 rounded-md border border-red-500/30 bg-red-500/15 p-1.5 text-red-600 transition hover:bg-red-500/25 dark:border-red-400/30 dark:bg-red-400/15 dark:text-red-300"
                                    aria-label={language === 'ar' ? 'إغلاق' : 'Close'}
                                >
                                    <X size={18} />
                                </button>
                                <h3 id="size-guide-title" className="text-center text-base font-black">
                                    {language === 'ar' ? 'معرفة مقاسي' : 'Find my size'}
                                </h3>
                                <div className="mt-4 rounded-xl border border-dashed border-gray-200 p-4 dark:border-white/10">
                                    <div className="mb-4 text-center">
                                        <p className="text-[13px] font-black leading-relaxed text-gray-700 dark:text-gray-200">
                                            {language === 'ar' ? 'اختر مقاسك التقريبي للفنيلة' : 'Choose your approximate T-shirt size'}
                                        </p>
                                    </div>

                                    <div className="flex items-center justify-center gap-5" dir="rtl">
                                        <div className="flex min-w-0 flex-1 flex-col gap-4">
                                            <div className="relative rounded-xl bg-gray-100 p-3 dark:bg-white/10">
                                                <div className="mb-2 text-center text-sm font-black text-gray-500 dark:text-gray-300">{language === 'ar' ? 'الطول' : 'Height'}</div>
                                                <div className="flex items-center justify-center gap-2">
                                                    <button type="button" onClick={() => setSizeGuideHeight(value => value + 1)} className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-transparent text-3xl font-black leading-none text-blue-600 transition active:scale-90" aria-label="زيادة الطول">+</button>
                                                    <strong className="font-sans text-2xl tabular-nums">{sizeGuideHeight}<span className="ml-1 text-xs font-bold text-gray-400">cm</span></strong>
                                                    <button type="button" onClick={() => setSizeGuideHeight(value => value - 1)} className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-transparent text-3xl font-black leading-none text-red-600 transition active:scale-90" aria-label="إنقاص الطول">−</button>
                                                </div>
                                            </div>
                                            <div className="relative rounded-xl bg-gray-100 p-3 dark:bg-white/10">
                                                <div className="mb-2 text-center text-sm font-black text-gray-500 dark:text-gray-300">{language === 'ar' ? 'الوزن' : 'Weight'}</div>
                                                <div className="flex items-center justify-center gap-2">
                                                    <button type="button" onClick={() => setSizeGuideWeight(value => value + 1)} className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-transparent text-3xl font-black leading-none text-blue-600 transition active:scale-90" aria-label="زيادة الوزن">+</button>
                                                    <strong className="font-sans text-2xl tabular-nums">{sizeGuideWeight}<span className="ml-1 text-xs font-bold text-gray-400">kg</span></strong>
                                                    <button type="button" onClick={() => setSizeGuideWeight(value => value - 1)} className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-transparent text-3xl font-black leading-none text-red-600 transition active:scale-90" aria-label="إنقاص الوزن">−</button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex w-20 shrink-0 self-stretch items-center justify-center rounded-xl bg-gradient-to-b from-emerald-100 via-emerald-50 to-emerald-100 dark:from-emerald-400/20 dark:via-emerald-400/10 dark:to-emerald-400/20">
                                            <div
                                                className="relative flex justify-center drop-shadow-md transition-all duration-75"
                                                style={{ height: `${Math.max(78, Math.min(135, 78 + (sizeGuideHeight - 130) * 0.85))}px`, width: `${Math.max(28, Math.min(48, 28 + (sizeGuideWeight - 35) * 0.16))}px` }}
                                                aria-label={language === 'ar' ? 'مجسم قياس متغير' : 'Responsive size figure'}
                                            >
                                                <span className="absolute top-0 h-6 w-6 rounded-full bg-gray-900 dark:bg-white" />
                                                <span className="absolute top-6 h-[calc(100%-24px)] w-[64%] rounded-[48%_48%_16%_16%] bg-gray-900 dark:bg-white" />
                                                <span className="absolute left-0 top-9 h-[42%] w-1.5 -rotate-6 rounded-full bg-gray-900 dark:bg-white" />
                                                <span className="absolute right-0 top-9 h-[42%] w-1.5 rotate-6 rounded-full bg-gray-900 dark:bg-white" />
                                                <span className="absolute bottom-0 left-[27%] h-[48%] w-2 -rotate-1 rounded-full bg-gray-900 dark:bg-white" />
                                                <span className="absolute bottom-0 right-[27%] h-[48%] w-2 rotate-1 rounded-full bg-gray-900 dark:bg-white" />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-center dark:bg-emerald-400/10">
                                        <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300">{language === 'ar' ? 'المقاس المقترح' : 'Suggested size'}<span aria-hidden="true">&nbsp;&nbsp;</span><strong className="font-sans text-lg text-emerald-800 dark:text-emerald-200">{sizeGuideRecommendedSize}</strong></span>
                                    </div>
                                    <div className="mt-3 overflow-hidden rounded-lg border border-gray-200 text-[9px] dark:border-white/10" dir="rtl">
                                        <div className="grid grid-cols-3 bg-gray-100 px-2 py-1 text-center font-black text-gray-500 dark:bg-white/10 dark:text-gray-300">
                                            <span>{language === 'ar' ? 'المقاس' : 'Size'}</span>
                                            <span>{language === 'ar' ? 'الوزن' : 'Weight'}</span>
                                            <span>{language === 'ar' ? 'الطول' : 'Height'}</span>
                                        </div>
                                        {SIZE_GUIDE_ROWS.map(row => (
                                            <div key={row.size} className={`grid grid-cols-3 px-2 py-1 text-center font-bold ${row.size === sizeGuideRecommendedSize ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200' : 'text-gray-500 dark:text-gray-400'}`}>
                                                <span className="font-sans">{row.size}</span>
                                                <span className="font-sans">{row.minWeight} - {row.maxWeight} kg</span>
                                                <span className="font-sans">{row.minHeight} - {row.maxHeight} cm</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </nav>

            {/* --- Sticky Bottom Navigation Bar (Floating Watery Glass Pill) --- */}
            <div className={`fixed bottom-[12px] left-1.5 right-1.5 md:bottom-[32px] md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[440px]
                bg-white/60 dark:bg-[#15171a]/70 backdrop-blur-2xl 
                border border-white/60 dark:border-white/10 
                shadow-[0_8px_32px_rgba(0,0,0,0.12)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.4)] 
                rounded-[2.2rem] z-[100] pb-safe transition-all duration-500 hover:shadow-[0_12px_40px_rgba(0,0,0,0.2)]`}>
                <div className="grid grid-cols-5 items-center h-[70px] md:h-[74px] px-2 pb-[4px] relative" dir={direction === 'rtl' ? 'rtl' : 'ltr'}>
                    {/* Home */}
                    <Link to="/" className="relative flex flex-col items-center justify-center w-full h-full text-black hover:text-blue-600 dark:text-white dark:hover:text-blue-400 transition-colors group pointer-events-auto rounded-[1.8rem] py-1">
                        <div className="relative w-[58px] h-[48px] flex items-center justify-center">
                            {location.pathname === '/' && <motion.div layoutId="bottom-nav-watery-bg" className="absolute inset-0 m-auto w-12 h-12 pointer-events-none bg-blue-500/10 dark:bg-blue-400/15 rounded-full z-0" transition={{ type: "spring", stiffness: 380, damping: 30 }} />}
                            <img src="/nav-home.png" alt="Home" className="w-[38px] h-[38px] md:w-[42px] md:h-[42px] -translate-y-[3px] transition-transform group-hover:scale-110 object-contain" />
                        </div>
                        <span className="text-[10px] font-black tracking-wider leading-none relative z-10">{t('nav.home')}</span>
                    </Link>

                    {/* Currency Switcher */}
                    <div className="relative w-full h-full flex flex-col items-center justify-center pointer-events-auto" ref={currencyRef}>
                        <button 
                            onClick={() => setIsCurrencyOpen(!isCurrencyOpen)}
                            className="relative flex flex-col items-center justify-center w-full h-full group rounded-[1.8rem] py-1"
                        >
                            <div className="relative w-[58px] h-[48px] flex items-center justify-center">
                                {isCurrencyOpen && <motion.div layoutId="bottom-nav-watery-bg" className="absolute inset-0 m-auto w-14 h-14 pointer-events-none bg-green-500/10 dark:bg-green-400/15 rounded-full z-0" transition={{ type: "spring", stiffness: 380, damping: 30 }} />}
                                <img 
                                    src="/nav-currency.png" 
                                    alt="Currency" 
                                    className="w-[50px] h-[50px] md:w-[54px] md:h-[54px] transition-transform group-hover:scale-110 object-contain drop-shadow-md" 
                                />
                            </div>
                            <span className="text-[10px] font-black tracking-wider text-black dark:text-white leading-none relative z-10">{language === 'ar' ? 'العملة' : 'Currency'}</span>
                        </button>

                        <AnimatePresence>
                            {isCurrencyOpen && (
                                <motion.div
                                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                                    className="absolute bottom-[76px] w-32 bg-white dark:bg-[#1c1c1e] border border-gray-100 dark:border-white/10 rounded-2xl shadow-2xl p-2 z-[110]"
                                >
                                    <div className="flex flex-col gap-1">
                                        <button 
                                            onClick={() => { toggleCurrency('YER'); setWalletDisplayCurrency('YER'); setIsCurrencyOpen(false); }}
                                            className={`p-2 rounded-xl text-xs font-black transition-all ${activeCurrency === 'YER' ? 'bg-blue-600 text-white' : 'hover:bg-gray-100 dark:hover:bg-white/5 text-gray-700 dark:text-gray-300'}`}
                                        >
                                            ريال يمني
                                        </button>
                                        <button 
                                            onClick={() => { toggleCurrency('SAR'); setWalletDisplayCurrency('SAR'); setIsCurrencyOpen(false); }}
                                            className={`p-2 rounded-xl text-xs font-black transition-all ${activeCurrency === 'SAR' ? 'bg-blue-600 text-white' : 'hover:bg-gray-100 dark:hover:bg-white/5 text-gray-700 dark:text-gray-300'}`}
                                        >
                                            ريال سعودي
                                        </button>
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>

                    {/* Offers */}
                    <Link to="/offers" className="relative flex flex-col items-center justify-center w-full h-full text-red-600 hover:text-red-700 dark:text-red-500 dark:hover:text-red-400 transition-colors group pointer-events-auto rounded-[1.8rem] py-1">
                        <div className="relative w-[58px] h-[48px] flex items-center justify-center">
                            {location.pathname === '/offers' && <motion.div layoutId="bottom-nav-watery-bg" className="absolute inset-0 m-auto w-14 h-14 translate-x-1 pointer-events-none bg-red-500/10 dark:bg-red-400/15 rounded-full z-0" transition={{ type: "spring", stiffness: 380, damping: 30 }} />}
                            <img src="/nav-offers.png" alt="Offers" className="w-[48px] h-[48px] md:w-[52px] md:h-[52px] -translate-y-[3px] origin-top scale-[1.05] transition-transform group-hover:scale-110 object-contain drop-shadow-md" />
                        </div>
                        <span className="text-[10px] font-black tracking-wider leading-none relative z-10">{t('nav.offers')}</span>
                    </Link>

                    {/* Cart Section - Direct Link to /cart */}
                    <div className="relative w-full h-full flex flex-col items-center justify-center pointer-events-auto" ref={cartRef}>
                        <Link to="/cart" className="relative w-full h-full flex flex-col items-center justify-center group rounded-[1.8rem] py-1">
                            <div className="relative w-[58px] h-[48px] flex items-center justify-center">
                                {location.pathname === '/cart' && <motion.div layoutId="bottom-nav-watery-bg" className="absolute inset-0 m-auto w-12 h-11 pointer-events-none bg-gray-500/10 dark:bg-gray-400/15 rounded-full z-0" transition={{ type: "spring", stiffness: 380, damping: 30 }} />}
                                <div className="relative w-[58px] h-[58px] md:w-[62px] md:h-[62px] flex items-center justify-center">
                                    {/* The New Shopping Cart Image exactly as requested - Theme aware favicons */}
                                    <img 
                                        src={theme === 'dark' ? "/favicon-dark.png" : "/favicon-light.png"} 
                                        alt="Cart" 
                                        className="w-[62px] h-[62px] md:w-[66px] md:h-[66px] transition-transform group-hover:scale-[1.15] object-contain relative z-10"
                                    />

                                    {/* Notification Badge - Positioned near the cart handle on the top-left */}
                                    <span className={`absolute top-[4px] left-[-8px] md:top-[6px] md:left-[-6px] ${cartCount > 0 ? 'bg-yellow-400 text-black' : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-white'} text-[10px] font-black rounded-full min-w-[17px] h-[17px] flex items-center justify-center shadow-lg border border-white dark:border-[#15171a] z-30 transition-colors`}>
                                        {cartCount}
                                    </span>
                                </div>
                            </div>
                            <span className="text-[10px] font-black tracking-wider text-black group-hover:text-blue-600 dark:text-white dark:hover:text-blue-400 transition-colors leading-none relative z-10">{t('nav.cart')}</span>
                        </Link>

                        {/* Mini Cart Dropdown (Floats upwards from the bottom nav) */}
                        <AnimatePresence>
                            {isCartOpen && (
                                <motion.div
                                    initial={{ opacity: 0, y: 20, scale: 0.95 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 20, scale: 0.95 }}
                                    transition={{ duration: 0.2 }}
                                    className={`absolute bottom-[76px] w-[340px] max-h-[70vh] flex flex-col bg-white dark:bg-[#1c1c1e] border border-gray-100 dark:border-white/10 rounded-3xl shadow-[0_-10px_40px_rgba(0,0,0,0.15)] dark:shadow-[0_-10px_40px_rgba(0,0,0,0.5)] p-5 z-[100] ${direction === 'rtl' ? 'right-0 origin-bottom-right' : 'left-0 origin-bottom-left'}`}
                                >
                                    <div className="flex justify-between items-center mb-6 flex-shrink-0">
                                        <h3 className="text-gray-900 dark:text-white font-black text-lg">{t('nav.cart_title')} {cartCount}</h3>
                                    </div>

                                    {cartItems.length === 0 ? (
                                        <div className="text-center py-8 text-gray-500 font-bold flex-1">
                                            {t('nav.cart_empty')}
                                        </div>
                                    ) : (
                                        <div className="flex-1 overflow-y-auto pr-1 scrollbar-hide">
                                            {cartItems.map((item, idx) => (
                                                <div key={`${item.id}-${idx}`} className="flex items-start gap-4 mb-4 relative border-b border-gray-100 dark:border-white/5 pb-4 last:border-0 last:pb-0 last:mb-0">
                                                    <div className="w-16 h-16 bg-gray-50 dark:bg-white/5 rounded-xl flex-shrink-0 flex items-center justify-center overflow-hidden border border-gray-100 dark:border-white/10">
                                                        <ImageWithFallback src={item.image} alt={item.title} className="w-full h-full object-cover" />
                                                    </div>
                                                    <div className="flex-1">
                                                        <h4 className="text-gray-800 dark:text-white font-bold text-sm leading-tight mb-1 line-clamp-2">
                                                            {item.title} {item.size && `(${item.size})`}
                                                        </h4>
                                                        <div className="flex justify-between items-end mt-2">
                                                                <div>
                                                                    <span className="block text-[#16a34a] dark:text-[#4ade80] font-black text-sm">{formatPrice(item.price)}</span>
                                                                </div>
                                                                <div className="w-6 h-6 rounded-full bg-blue-600 dark:bg-[#1e88e5] text-white flex items-center justify-center text-xs font-bold shadow-lg">
                                                                    {item.quantity}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {cartItems.length > 0 && (
                                            <div className="mt-4 pt-4 border-t border-gray-100 dark:border-white/5 flex-shrink-0">
                                                <div className="flex justify-between items-center mb-4">
                                                    <span className="text-gray-500 dark:text-gray-400 font-bold text-sm">{t('nav.cart_total')}</span>
                                                    <span className="text-xl font-black text-[#16a34a] dark:text-[#4ade80]">{formatPrice(cartTotal)}</span>
                                                </div>
                                            <Link
                                                to="/cart"
                                                onClick={() => setIsCartOpen(false)}
                                                className="w-full py-4 bg-gradient-to-r from-[#06b6d4] to-[#3b82f6] text-white rounded-2xl font-black text-base shadow-lg hover:shadow-xl hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                                            >
                                                {t('nav.checkout')}
                                                <ArrowRight className="w-5 h-5" />
                                            </Link>
                                        </div>
                                    )}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                    {/* Account */}
                    <Link to="/account" className="relative flex flex-col items-center justify-center w-full h-full text-black hover:text-blue-600 dark:text-white dark:hover:text-blue-400 transition-colors group pointer-events-auto rounded-[1.8rem] py-1">
                        <div className="relative w-[58px] h-[48px] flex items-center justify-center">
                            {location.pathname === '/account' && <motion.div layoutId="bottom-nav-watery-bg" className="absolute inset-0 m-auto w-14 h-14 translate-y-[2px] pointer-events-none bg-purple-500/10 dark:bg-purple-400/15 rounded-full z-0" transition={{ type: "spring", stiffness: 380, damping: 30 }} />}
                            <img src="/account-avatar.webp" alt="Account" className="w-[46px] h-[46px] md:w-[50px] md:h-[50px] transition-transform group-hover:scale-110 object-contain drop-shadow-md relative z-10" />
                        </div>
                        <span className="text-[10px] font-black tracking-wider leading-none relative top-[2px] z-10">{language === 'ar' ? 'حسابي' : 'My Account'}</span>
                    </Link>
                </div>
            </div>
        </>
    );
};

export default Navbar;
