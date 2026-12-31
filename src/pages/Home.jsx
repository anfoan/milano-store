import { useState, useEffect, useRef, useMemo } from 'react';
import { ShoppingBag, Star, MapPin, Search, Clock, ShieldCheck, Info, Facebook, Instagram, Music2, Share2, Map as MapIcon, Package, ArrowRight, VolumeX, X, Maximize2, ArrowLeftRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/firebase';
import { safeLocalGet, safeLocalSet, safeLocalRemove, safeSessionGet, safeSessionSet, safeJsonParse } from '../lib/safeStorage';
import { collection, query, where, getDocs, getDocFromServer, doc, onSnapshot, setDoc, increment, serverTimestamp } from 'firebase/firestore';
import { useSettings } from '../hooks/useSettings';
import { useLanguage } from '../context/LanguageContext';
import { useCurrency } from '../context/CurrencyContext';
import { getLocalizedCurrency } from '../lib/currencyUtils';
import DraggableScrollContainer from '../components/DraggableScrollContainer';
import ProductCardImageCarousel from '../components/ProductCardImageCarousel';
import { preloadProductImage } from '../lib/imageUtils';
import { getCustomerWalletId } from '../lib/wallet';
import { getCustomerStorage } from '../lib/customerStorage';


const normalizeCategoryName = (value = '') => value
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const orderStoreCategories = (items = []) => {
    const ordered = [...items].sort((a, b) => (a.order || 9999) - (b.order || 9999));
    const targetIndex = ordered.findIndex((category) => {
        const name = normalizeCategoryName(category.name);
        return name === 'بواتي حبوب درجه اولى'
            || name === 'بواتي حبوب درجة اولى'
            || name === 'بواتي حبوب درجة أولى'
            || (name.includes('بواتي حبوب') && name.includes('اولى'));
    });
    if (targetIndex > 0) {
        const [target] = ordered.splice(targetIndex, 1);
        ordered.unshift(target);
    }
    return ordered;
};

// Request appropriately sized Cloudinary/Unsplash images without changing stored URLs.
const optimizeImageUrl = (url, width, version) => {
    if (!url || typeof url !== 'string') return url;
    try {
        const parsed = new URL(url, window.location.href);
        if (parsed.hostname.includes('res.cloudinary.com') && parsed.pathname.includes('/upload/')) {
            parsed.pathname = parsed.pathname.replace('/upload/', `/upload/f_auto,q_90,dpr_auto,w_${width}/`);
            if (version) parsed.searchParams.set('v', String(version));
            return parsed.toString();
        }
        if (parsed.hostname.includes('images.unsplash.com')) {
            parsed.searchParams.set('auto', 'format');
            parsed.searchParams.set('fit', 'crop');
            parsed.searchParams.set('q', '90');
            parsed.searchParams.set('w', String(width));
            if (version) parsed.searchParams.set('v', String(version));
            return parsed.toString();
        }
    } catch (error) {
        // Keep the original URL for non-standard or local image paths.
    }
    return url;
};

const optimizeVideoUrl = (url) => {
    if (!url || typeof url !== 'string') return url;
    if (!url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;
    return url.replace('/upload/', '/upload/q_90,vc_auto,h_1080,c_limit/');
};

// Firestore timestamps are class instances while the same values restored from
// localStorage are plain JSON. Keep the browser-facing shape identical so an
// initial Firestore snapshot does not change every Cloudinary image URL.
const normalizeProductTimestamp = (value) => {
    const seconds = value?.seconds ?? value?._seconds;
    if (seconds === undefined || seconds === null) return value;
    return {
        seconds: Number(seconds),
        nanoseconds: Number(value?.nanoseconds ?? value?._nanoseconds ?? 0)
    };
};

// Keep the announcement state across SPA navigation. A full page reload
// creates a new module instance, which intentionally allows it to appear again.
let newArrivalsShownForPageLoad = false;

const HangingRackSection = ({ category, products, formatPrice, language }) => {
    const [activeProductId, setActiveProductId] = useState(null);
    const visibleProducts = products.filter(product => !product.hidden && (product.mainImage || product.gallery?.[0]));

    if (visibleProducts.length === 0) return null;

    return (
        <section className="hanging-rack-section relative mt-5 overflow-hidden rounded-[24px] bg-white px-3 pb-4 pt-4 shadow-sm dark:bg-[#171a20]" dir="rtl">
            <div className="mb-3 flex items-center justify-between gap-3 px-1">
                <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.22em] text-gray-400 dark:text-gray-500">NEW COLLECTION</p>
                    <h2 className="text-base font-black text-gray-900 dark:text-white">{category}</h2>
                </div>
                <span className="text-[10px] font-bold text-gray-400 dark:text-gray-500">{language === 'ar' ? 'معلاق المنتجات' : 'Hanging collection'}</span>
            </div>

            <div className="relative mb-2 h-3 px-2">
                <div className="absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-gray-400 shadow-[0_2px_0_rgba(0,0,0,0.14)] dark:bg-gray-600" />
                <div className="absolute right-0 top-0 h-3 w-2 rounded-sm bg-gray-500 dark:bg-gray-700" />
                <div className="absolute left-0 top-0 h-3 w-2 rounded-sm bg-gray-500 dark:bg-gray-700" />
            </div>

            <DraggableScrollContainer className="flex snap-x snap-mandatory items-start gap-1 overflow-x-auto px-1 pb-2 scrollbar-hide">
                {visibleProducts.map((product, productIndex) => {
                    const price = product.priceAfterDiscount && product.priceAfterDiscount < product.price ? product.priceAfterDiscount : product.price;
                    const isActive = activeProductId === product.id;
                    return (
                        <Link
                            key={product.id}
                            to={`/product/${product.id}`}
                            onPointerDown={() => preloadProductImage(product.mainImage || product.gallery?.[0], product.updatedAt?.toMillis?.() || product.updatedAt?.seconds || product.updatedAt?._seconds)}
                            className={`group relative flex min-w-[31%] snap-center flex-1 flex-col items-center pt-1 transition-opacity duration-200 ${activeProductId && !isActive ? 'opacity-55' : 'opacity-100'}`}
                            onPointerEnter={() => setActiveProductId(product.id)}
                            onPointerLeave={() => setActiveProductId(null)}
                            onTouchStart={() => setActiveProductId(product.id)}
                            onFocus={() => setActiveProductId(product.id)}
                            onBlur={() => setActiveProductId(null)}
                            draggable="false"
                        >
                            <div className="relative z-10 h-5 w-8">
                                <div className="absolute left-1/2 top-0 h-4 w-px -translate-x-1/2 bg-gray-500 dark:bg-gray-400" />
                                <div className="absolute left-1/2 top-2 h-3 w-5 -translate-x-1/2 rounded-t-full border-2 border-b-0 border-gray-500 dark:border-gray-400" />
                            </div>
                            <div className="relative -mt-1 h-44 w-full overflow-visible md:h-56">
                                <div className="absolute left-1/2 top-2 h-full w-full -translate-x-1/2 overflow-hidden">
                                    <ProductCardImageCarousel
                                        product={product}
                                        getImageUrl={(url) => optimizeImageUrl(url, 360, product.updatedAt?.toMillis?.() || product.updatedAt?.seconds || product.updatedAt?._seconds)}
                                        alt={product.name || 'Product'}
                                        imageClassName="absolute inset-0 h-full w-full object-contain drop-shadow-md"
                                        loading={productIndex < 2 ? 'eager' : 'lazy'}
                                    />
                                </div>
                                <span className="absolute left-1/2 top-0 z-20 -translate-x-1/2 -rotate-6 whitespace-nowrap rounded-sm bg-white px-1.5 py-0.5 text-[9px] font-black text-gray-800 shadow-md dark:bg-gray-100">
                                    {formatPrice(price)}
                                </span>
                            </div>
                            <p className="mt-1 line-clamp-1 w-full px-1 text-center text-[10px] font-black text-gray-800 dark:text-white">{product.name}</p>
                        </Link>
                    );
                })}
            </DraggableScrollContainer>
            <div className="mt-1 flex justify-center gap-1" aria-hidden="true">
                {visibleProducts.map((product, index) => <span key={product.id} className={`h-1 rounded-full transition-all ${index < 3 ? 'w-4 bg-gray-700 dark:bg-gray-300' : 'w-1 bg-gray-300 dark:bg-gray-600'}`} />)}
            </div>
        </section>
    );
};

const MerchantStoresSection = ({ stores, language }) => {
    return null;
    const visibleStores = stores.filter(store => store.active !== false && store.name && (store.imageUrl || store.background));
    if (!visibleStores.length) return null;

    return (
        <section className="mt-5 w-full overflow-hidden rounded-[24px] bg-white px-3 pb-4 pt-4 shadow-sm dark:bg-[#171a20]" dir="rtl" aria-label={language === 'ar' ? 'تسوق حسب المتجر' : 'Shop by store'}>
            <div className="mb-3 flex items-center justify-between px-1">
                <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.22em] text-gray-400 dark:text-gray-500">SHOP BY STORE</p>
                    <h2 className="text-xl font-black text-gray-900 dark:text-white">{language === 'ar' ? 'تسوق حسب المتجر' : 'Shop by Store'}</h2>
                </div>
                <span className="text-xl text-gray-400">▦</span>
            </div>
            <DraggableScrollContainer className="flex snap-x snap-mandatory justify-center gap-3 overflow-x-auto px-0 pb-1 scrollbar-hide">
                {visibleStores.map((store, storeIndex) => (
                    <Link key={store.id} to={store.category ? `/category/${encodeURIComponent(store.category)}` : '/'} className="group relative w-[calc(50%_-_6px)] min-w-[calc(50%_-_6px)] shrink-0 snap-center overflow-hidden rounded-[18px] border border-gray-100 bg-gray-50 shadow-sm transition-transform duration-300 hover:-translate-y-1 dark:border-white/10 dark:bg-white/5 sm:w-[calc(33.333%_-_8px)] sm:min-w-[calc(33.333%_-_8px)] md:w-[calc(25%_-_9px)] md:min-w-[calc(25%_-_9px)]" draggable="false">
                        <div className="relative aspect-[0.78/1] overflow-hidden bg-gradient-to-br from-gray-200 via-gray-300 to-gray-400 dark:from-gray-700 dark:via-gray-800 dark:to-gray-900" style={store.background ? { background: store.background } : undefined}>
                            {store.imageUrl && <img src={store.imageUrl} alt={store.name} className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105" loading={storeIndex < 2 ? "eager" : "lazy"} decoding="async" />}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-white/10" />
                        </div>
                        <div className="flex items-center justify-between gap-2 bg-white px-4 py-3 dark:bg-[#20242b]"><div className="min-w-0"><h3 className="truncate text-base font-black text-gray-900 dark:text-white">{store.name}</h3>{store.description && <p className="mt-0.5 truncate text-[11px] font-bold text-gray-500">{store.description}</p>}</div><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xl text-gray-700 dark:bg-white/10 dark:text-white">←</span></div>
                    </Link>
                ))}
            </DraggableScrollContainer>
        </section>
    );
};

const Home = ({ isActive = true }) => {
    // SECURITY & DATA FIX: Clear old cache if project has changed
    const currentProjectId = "milano-anfoan-store-2026";
    const storedProjectId = safeLocalGet('active_project_id');
    const hasCurrentProjectCache = storedProjectId === currentProjectId;

    useEffect(() => {
        if (storedProjectId === currentProjectId) return;
        safeLocalRemove('cached_products');
        safeLocalRemove('cached_categories');
        safeLocalSet('active_project_id', currentProjectId);
    }, [storedProjectId, currentProjectId]);
    const [storeStatus, setStoreStatus] = useState('open');
    const [products, setProducts] = useState(() => {
        try {
            const cached = hasCurrentProjectCache ? safeLocalGet('cached_products') : null;
            return safeJsonParse(cached, []);
        } catch (e) {
            console.error("Cache error:", e);
            return [];
        }
    });
    const [loading, setLoading] = useState(!products.length);
    const [loadError, setLoadError] = useState(false);
    const [dataRetryKey, setDataRetryKey] = useState(0);
    const [merchantStores, setMerchantStores] = useState([]);
    const [promotionalVideos, setPromotionalVideos] = useState(() => {
        try {
            const cached = hasCurrentProjectCache ? safeLocalGet('cached_promotional_videos') : null;
            return safeJsonParse(cached, []);
        } catch {
            return [];
        }
    });
    const [selectedPromotionalVideo, setSelectedPromotionalVideo] = useState(null);
    const [selectedVideoMuted, setSelectedVideoMuted] = useState(true);
    const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
    const [trackingOpen, setTrackingOpen] = useState(false);
    const [trackingInvoice, setTrackingInvoice] = useState('');
    const [trackingError, setTrackingError] = useState('');
    const [trackingChecking, setTrackingChecking] = useState(false);
    const [newArrivalsOpen, setNewArrivalsOpen] = useState(false);
    const [newArrivalIndex, setNewArrivalIndex] = useState(0);
    const [newArrivalImageReady, setNewArrivalImageReady] = useState(false);
    const [newArrivalProductIds, setNewArrivalProductIds] = useState(null);
    const [newArrivalsSettingsReady, setNewArrivalsSettingsReady] = useState(false);
    const selectedVideoElementRef = useRef(null);
    const selectedVideoContainerRef = useRef(null);
    const [categories, setCategories] = useState(() => {
        try {
            const cached = hasCurrentProjectCache ? safeLocalGet('cached_categories') : null;
            return safeJsonParse(cached, []);
        } catch (e) {
            return [];
        }
    });
    const [allCategories, setAllCategories] = useState(() => {
        try {
            const cached = hasCurrentProjectCache ? safeLocalGet('cached_all_categories') : null;
            return orderStoreCategories(safeJsonParse(cached, []));
        } catch (e) {
            return [];
        }
    });
    const { t, language } = useLanguage();
    const navigate = useNavigate();
    const { formatPrice } = useCurrency();
    // Global Settings
    const { interfaceSettings, generalSettings, imageSettings, socialLinks: settingsSocialLinks, orderedSocialLinks, loading: settingsLoading } = useSettings();

    // Use socialLinks from hook
    const socialLinks = settingsSocialLinks || {};

    // Safety checks
    const showOffers = interfaceSettings?.showOffersSection; // Controlled by admin settings
    const coverImage = imageSettings?.coverImage || "/banner.jpeg";
    const profileImage = imageSettings?.profileImage || "/logo.jpg";
    const storeName = generalSettings?.storeName || 'متجر ميلانو';
    const brandImages = imageSettings?.brands || {};
    const contactEnabled = interfaceSettings?.contactForm ?? true;
    const showCategoriesGrid = interfaceSettings?.showCategories ?? true; // Keep categories visible unless explicitly disabled
    const showProductSections = true; // Always show product rows to ensure content visibility

    const newArrivalSlides = useMemo(() => {
        if (Array.isArray(newArrivalProductIds)) {
            return newArrivalProductIds.map(id => products.find(product => product.id === id))
                .filter(product => product && !product.hidden && (product.mainImage || product.gallery?.[0]));
        }
        return [...products]
        .filter(product => !product.hidden && (product.mainImage || product.gallery?.[0]))
        .sort((a, b) => {
            const getTime = (product) => {
                const toMillis = (value) => {
                    if (typeof value?.toMillis === 'function') return value.toMillis();
                    if (value?.seconds) return value.seconds * 1000;
                    if (typeof value === 'string') return new Date(value).getTime() || 0;
                    return 0;
                };
                return Math.max(toMillis(product.createdAt), toMillis(product.updatedAt));
            };
            return getTime(b) - getTime(a);
        })
        .slice(0, 10);
    }, [products, newArrivalProductIds]);

    useEffect(() => {
        setNewArrivalIndex(current => newArrivalSlides.length ? Math.min(current, newArrivalSlides.length - 1) : 0);
        setNewArrivalImageReady(false);
    }, [newArrivalProductIds]);

    useEffect(() => {
        if (!newArrivalsShownForPageLoad && newArrivalsSettingsReady && products.length > 0 && newArrivalSlides.length > 0) {
            newArrivalsShownForPageLoad = true;
            setNewArrivalIndex(0);
            setNewArrivalImageReady(false);
            setNewArrivalsOpen(true);
        }
    }, [newArrivalsSettingsReady, products.length, newArrivalSlides.length]);

    useEffect(() => {
        if (!newArrivalsOpen || !newArrivalSlides.length) return undefined;
        setNewArrivalImageReady(false);
        const image = new Image();
        let cancelled = false;
        const markReady = () => { if (!cancelled) setNewArrivalImageReady(true); };
        image.onload = markReady;
        image.onerror = markReady;
        image.src = optimizeImageUrl(
            newArrivalSlides[newArrivalIndex]?.mainImage || newArrivalSlides[newArrivalIndex]?.gallery?.[0],
            700,
            newArrivalSlides[newArrivalIndex]?.updatedAt?.toMillis?.() || newArrivalSlides[newArrivalIndex]?.updatedAt?.seconds || newArrivalSlides[newArrivalIndex]?.updatedAt?._seconds
        );
        return () => { cancelled = true; image.onload = null; image.onerror = null; };
    }, [newArrivalsOpen, newArrivalIndex, newArrivalSlides]);

    const closeNewArrivals = () => {
        setNewArrivalsOpen(false);
    };

    useEffect(() => {
        if (!isActive || !newArrivalsOpen || newArrivalSlides.length < 2) return undefined;
        const timer = window.setInterval(() => {
            setNewArrivalIndex((current) => (current + 1) % newArrivalSlides.length);
        }, 3000);
        return () => window.clearInterval(timer);
    }, [isActive, newArrivalsOpen, newArrivalSlides.length]);

    const handleInvoiceTracking = async (event) => {
        event.preventDefault();
        const invoiceNumber = trackingInvoice.trim();
        if (!invoiceNumber) return;
        const normalizedId = invoiceNumber
            .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
            .replace(/\s+/g, '')
            .replace(/^#+/, '');
        const lookupIds = [...new Set([normalizedId, `#${normalizedId}`].filter(Boolean))];
        const numericId = /^\d+$/.test(normalizedId) ? Number(normalizedId) : null;
        const lookupValues = [...new Set([...lookupIds, ...(numericId !== null ? [numericId] : [])])];
        setTrackingError('');
        setTrackingChecking(true);
        try {
            const localOrders = safeJsonParse(getCustomerStorage().getItem('myOrders'), []);
            const localMatch = Array.isArray(localOrders) && localOrders.some(item => {
                const itemId = String(item?.orderId || item?.id || '')
                    .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
                    .replace(/\s+/g, '')
                    .replace(/^#+/, '');
                return itemId === normalizedId;
            });
            let found = localMatch;
            if (!found) {
                const walletId = getCustomerWalletId();
                if (walletId) {
                    const historyRef = collection(db, 'customer_wallets', walletId, 'orders');
                    const snapshot = await getDocs(query(historyRef, where('orderId', 'in', lookupValues)));
                    found = !snapshot.empty;
                }
            }
            if (!found) {
                setTrackingError(language === 'ar' ? 'الطلب غير موجود' : 'Order not found');
                return;
            }
            setTrackingOpen(false);
            navigate(`/order-tracking/${encodeURIComponent(normalizedId)}`);
        } catch (error) {
            console.error('Order tracking lookup error:', error);
            setTrackingError(language === 'ar' ? 'الطلب غير موجود' : 'Order not found');
        } finally {
            setTrackingChecking(false);
        }
    };

    // Calculate max discount for the banner
    const maxDiscount = useMemo(() => products.length > 0
        ? Math.max(...products.filter(p => !p.hidden).map(p => p.discount || 0), 0) || 50
        : 50, [products]);
    const storefrontFallbacks = useMemo(() => allCategories
        .filter(category => category?.name && String(category.name).trim() !== 'كل ماهو جديد')
        .map((category, index) => ({
                id: `category-store-${category.id || category.name}`,
                name: category.name,
                category: category.name,
                imageUrl: ['/store-backgrounds/apple-blue.jpg?v=alternating-awning-4', '/store-backgrounds/protein-red.jpg?v=alternating-awning-4', '/store-backgrounds/dates-blue.jpg?v=alternating-awning-4'][index % 3],
            }))
        .slice(0, 6), [allCategories]);
    const storefrontCards = useMemo(() => merchantStores.length > 0 ? merchantStores : storefrontFallbacks, [merchantStores, storefrontFallbacks]);
    const hideOutOfStock = interfaceSettings?.hideOutOfStock;
    const categoryScrollRef = useRef(null);
    const categoryTrackRef = useRef(null);
    const categoryPositionRef = useRef(0);
    const categoryDirectionRef = useRef(1);
    const productsSignatureRef = useRef('');
    const categoriesSignatureRef = useRef('');
    const categoryDragRef = useRef({ active: false, moved: false, startX: 0, startPosition: 0 });
    const videoScrollRef = useRef(null);
    const videoTrackRef = useRef(null);
    const videoPositionRef = useRef(0);
    const videoDirectionRef = useRef(1);
    const videoTouchStartRef = useRef(null);
    const videoDragRef = useRef({ active: false, moved: false, startX: 0, startPosition: 0, lastX: 0 });
    const videoPressedCardRef = useRef(null);
    const videoDragTargetRef = useRef(0);
    const categoryDragTargetRef = useRef(0);
    const [isCategoryCarouselVisible, setIsCategoryCarouselVisible] = useState(false);
    const [isVideoSectionVisible, setIsVideoSectionVisible] = useState(false);
    const [isDesktopView, setIsDesktopView] = useState(window.innerWidth >= 768);

    const productsByCategory = useMemo(() => {
        const grouped = new Map();
        products.forEach((product) => {
            if (product.hidden || !product.category) return;
            const items = grouped.get(product.category) || [];
            items.push(product);
            grouped.set(product.category, items);
        });
        return grouped;
    }, [products]);

    useEffect(() => {
        const handleResize = () => setIsDesktopView(window.innerWidth >= 768);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);



    useEffect(() => {
        const element = categoryScrollRef.current;
        if (!isActive || !element || typeof IntersectionObserver === 'undefined') {
            return undefined;
        }
        const observer = new IntersectionObserver(([entry]) => setIsCategoryCarouselVisible(entry.isIntersecting), { rootMargin: '160px 0px' });
        observer.observe(element);
        return () => observer.disconnect();
    }, [isActive, allCategories.length]);

    useEffect(() => {
        const element = videoScrollRef.current;
        if (!isActive || !element || typeof IntersectionObserver === 'undefined') {
            return undefined;
        }
        const observer = new IntersectionObserver(([entry]) => setIsVideoSectionVisible(entry.isIntersecting), { rootMargin: '280px 0px' });
        observer.observe(element);
        return () => observer.disconnect();
    }, [isActive, promotionalVideos.length]);

    // Move the right-aligned track directly so the motion cannot stall
    // because of browser-specific RTL scroll or animation behavior.
    useEffect(() => {
        const container = categoryScrollRef.current;
        const track = categoryTrackRef.current;
        if (!isActive || !container || !track || allCategories.length < 2 || !isCategoryCarouselVisible) return undefined;

        let frameId;
        let lastTime = performance.now();
        const speed = 26;
        const initialDistance = 0;
        categoryPositionRef.current = initialDistance;
        categoryDragTargetRef.current = initialDistance;
        categoryDirectionRef.current = 1;
        track.style.transform = `translate3d(${initialDistance}px, 0, 0)`;
        const tick = (now) => {
            const delta = Math.min((now - lastTime) / 1000, 0.05);
            lastTime = now;
            const distance = Math.max(0, track.scrollWidth - container.clientWidth);
            if (distance > 0) {
                let position = categoryPositionRef.current;
                if (categoryDragRef.current.active) {
                    // Follow the finger with a short, responsive easing instead of
                    // jumping on individual pointer events.
                    position += (categoryDragTargetRef.current - position) * 0.28;
                } else {
                    position += categoryDirectionRef.current * speed * delta;
                    if (position >= distance) {
                        position = distance;
                        categoryDirectionRef.current = -1;
                    } else if (position <= 0) {
                        position = 0;
                        categoryDirectionRef.current = 1;
                    }
                }
                categoryPositionRef.current = position;
                track.style.transform = `translate3d(${position}px, 0, 0)`;
            }
            frameId = requestAnimationFrame(tick);
        };
        frameId = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frameId);
            track.style.transform = '';
        };
    }, [isActive, allCategories.length, isCategoryCarouselVisible]);

    const retryStoreData = () => {
        setLoadError(false);
        setLoading(true);
        setDataRetryKey((current) => current + 1);
    };

    useEffect(() => {
        // 1. Real-time Store Status Sync
        const statusRef = doc(db, 'settings', 'store');
        const unsubscribeStatus = onSnapshot(statusRef, (docSnap) => {
            if (docSnap.exists()) {
                setStoreStatus(docSnap.data().isOpen ? 'open' : 'closed');
            } else {
                // Initialize if missing
                setDoc(statusRef, { isOpen: true });
                setStoreStatus('open');
            }
        }, (error) => {
            console.error("Error fetching store status:", error);
            setStoreStatus('open'); // Default to open on error
        });

        // 2. Visitor Tracking (once per browser per local calendar day)
        const trackVisitor = async () => {
            const now = new Date();
            const todayDate = [
                now.getFullYear(),
                String(now.getMonth() + 1).padStart(2, '0'),
                String(now.getDate()).padStart(2, '0')
            ].join('-');
            const visitKey = `visited_today_${todayDate}`;
            const hasVisited = safeSessionGet(visitKey);
            if (!hasVisited) {
                try {
                    const statsRef = doc(db, 'daily_stats', todayDate);

                    // Atomically increment visitor count
                    await setDoc(statsRef, {
                        visitors: increment(1),
                        date: serverTimestamp()
                    }, { merge: true });

                } catch (error) {
                    // Visitor statistics are optional; a denied write must not
                    // create noisy retries or affect storefront navigation.
                } finally {
                    safeSessionSet(visitKey, 'true');
                }
            }
        };
        trackVisitor();

        // 3. Real-time Products & Categories Sync
        const unsubCategories = onSnapshot(collection(db, "categories"), (catSnapshot) => {
            const rawCats = catSnapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
            const sortedCats = orderStoreCategories(rawCats);
            const categoriesSignature = sortedCats.map(category => [
                category.id,
                category.name || '',
                category.image || '',
                category.order ?? ''
            ].join('~')).join('|');
            if (categoriesSignatureRef.current === categoriesSignature) return;
            categoriesSignatureRef.current = categoriesSignature;
            setAllCategories(sortedCats);
            safeLocalSet('cached_all_categories', JSON.stringify(sortedCats));
            window.dispatchEvent(new CustomEvent('milano-categories-updated', { detail: sortedCats }));
        }, (err) => console.error("Error fetching categories:", err));

        const unsubProducts = onSnapshot(query(collection(db, "products")), (productSnapshot) => {
            const items = productSnapshot.docs.map(doc => {
                const data = doc.data();
                return {
                    id: doc.id,
                    ...data,
                    updatedAt: normalizeProductTimestamp(data.updatedAt)
                };
            }).sort((a, b) => (a.order || 999999) - (b.order || 999999));

            const getVersion = (value) => {
                if (typeof value?.toMillis === 'function') return value.toMillis();
                if (value?.seconds) return `${value.seconds}.${value.nanoseconds || 0}`;
                return value || '';
            };
            const productsSignature = items.map(product => [
                product.id,
                product.hidden ? 1 : 0,
                product.category || '',
                product.order ?? '',
                product.mainImage || '',
                (product.gallery || []).join('|'),
                product.price ?? '',
                product.priceAfterDiscount ?? '',
                getVersion(product.updatedAt)
            ].join('~')).join('|');
            if (productsSignatureRef.current === productsSignature) return;
            productsSignatureRef.current = productsSignature;

            setProducts(items);
            safeLocalSet('cached_products', JSON.stringify(items));
            setLoadError(false);
            setLoading(false);

            // Update Categories list based on active products (Filtering out hidden ones)
            const productCategories = [...new Set(items.filter(p => !p.hidden).map(p => p.category).filter(Boolean))];
            setAllCategories(prevCats => {
                const orderedCategoryNames = prevCats.map(c => c.name);
                let finalCategories = orderedCategoryNames.filter(name => productCategories.includes(name));
                productCategories.forEach(name => {
                    if (!finalCategories.includes(name)) {
                        finalCategories.push(name);
                    }
                });
                setCategories(finalCategories);
                safeLocalSet('cached_categories', JSON.stringify(finalCategories));
                return prevCats;
            });
        }, (err) => {
            console.error("Error fetching products:", err);
            setLoadError(true);
            setLoading(false);
        });

        const unsubPromotionalVideos = onSnapshot(collection(db, 'promotional_videos'), (snapshot) => {
            const active = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
                .filter(video => video.active !== false)
                .sort((a, b) => {
                    const orderDifference = Number(a.order ?? 0) - Number(b.order ?? 0);
                    if (orderDifference !== 0) return orderDifference;
                    const aTime = a.createdAt?.seconds || a.createdAt?._seconds || 0;
                    const bTime = b.createdAt?.seconds || b.createdAt?._seconds || 0;
                    return aTime - bTime;
                });
            const activeVideos = active.filter(video => video.active !== false);
            setPromotionalVideos(activeVideos);
            safeLocalSet('cached_promotional_videos', JSON.stringify(activeVideos));
        }, err => console.error('Error fetching promotional videos:', err));
        const newArrivalsRef = doc(db, 'settings', 'new_arrivals');
        const applyNewArrivalsSettings = (snapshot) => {
            const ids = snapshot.exists() && Array.isArray(snapshot.data()?.productIds) ? snapshot.data().productIds : [];
            setNewArrivalProductIds(ids.slice(0, 10));
            setNewArrivalsSettingsReady(true);
        };
        const unsubNewArrivals = onSnapshot(newArrivalsRef, (snapshot) => {
            if (!snapshot.metadata.fromCache) applyNewArrivalsSettings(snapshot);
        }, err => {
            console.error('Error fetching new arrivals settings:', err);
            setNewArrivalsSettingsReady(true);
        });
        getDocFromServer(newArrivalsRef)
            .then(applyNewArrivalsSettings)
            .catch(err => {
                console.error('Error reading new arrivals settings from server:', err);
                setNewArrivalsSettingsReady(true);
            });

        const handleOnline = () => setDataRetryKey((current) => current + 1);
        window.addEventListener('online', handleOnline);

        return () => {
            unsubscribeStatus();
            unsubCategories();
            unsubProducts();
            unsubPromotionalVideos();
            unsubNewArrivals();
            window.removeEventListener('online', handleOnline);
        };
    }, [dataRetryKey]);

    useEffect(() => {
        const viewport = videoScrollRef.current;
        const track = videoTrackRef.current;
        if (!isActive || !viewport || !track || promotionalVideos.length <= 1 || !isVideoSectionVisible) return undefined;
        let frameId;
        let lastTime = performance.now();
        const speed = 22;
        const motionStartAt = performance.now() + 900;
        const entryOffset = 0;
        const getDistance = () => Math.max(0, track.scrollWidth - viewport.clientWidth);
        // Begin slightly outside the right edge, then let cards enter naturally.
        const initialDistance = 0;
        videoPositionRef.current = initialDistance;
        videoDirectionRef.current = 1;
        track.style.transform = `translate3d(${entryOffset - initialDistance}px, 0, 0)`;
        const tick = (now) => {
            if (now < motionStartAt) {
                frameId = requestAnimationFrame(tick);
                return;
            }
            const delta = Math.min((now - lastTime) / 1000, 0.05);
            lastTime = now;
            const distance = getDistance() + entryOffset;
            if (distance > 0) {
                let position = videoPositionRef.current;
                if (videoDragRef.current.active) {
                    position += (videoDragTargetRef.current - position) * 0.32;
                } else {
                    position += videoDirectionRef.current * speed * delta;
                }
                if (position >= distance) {
                    position = distance;
                    videoDirectionRef.current = -1;
                } else if (position <= 0) {
                    position = 0;
                    videoDirectionRef.current = 1;
                }
                videoPositionRef.current = position;
                track.style.transform = `translate3d(${entryOffset - position}px, 0, 0)`;
            }
            frameId = requestAnimationFrame(tick);
        };
        frameId = requestAnimationFrame(tick);
        const resizeObserver = new ResizeObserver(() => {
            const distance = getDistance() + entryOffset;
            videoPositionRef.current = Math.min(videoPositionRef.current, distance);
            track.style.transform = `translate3d(${entryOffset - videoPositionRef.current}px, 0, 0)`;
        });
        resizeObserver.observe(viewport);
        resizeObserver.observe(track);
        return () => {
            cancelAnimationFrame(frameId);
            resizeObserver.disconnect();
            track.style.transform = '';
            videoPositionRef.current = 0;
            videoDragRef.current.active = false;
            videoDragTargetRef.current = 0;
        };
    }, [isActive, promotionalVideos.length, isVideoSectionVisible]);

    useEffect(() => {
        if (!isActive || !promotionalVideos.length || !isVideoSectionVisible || selectedPromotionalVideo) return undefined;
        const keepVideosPlaying = () => {
            document.querySelectorAll('.promotional-video-external').forEach((video) => {
                video.muted = true;
                video.defaultMuted = true;
                if (video.paused && !video.ended) video.play().catch(() => {});
            });
        };
        keepVideosPlaying();
        return undefined;
    }, [isActive, promotionalVideos.length, isVideoSectionVisible, selectedPromotionalVideo]);

    useEffect(() => {
        window.dispatchEvent(new CustomEvent('milano-video-preview', { detail: { open: Boolean(selectedPromotionalVideo) } }));
        return () => window.dispatchEvent(new CustomEvent('milano-video-preview', { detail: { open: false } }));
    }, [selectedPromotionalVideo]);

    useEffect(() => {
        if (!selectedPromotionalVideo) return undefined;
        document.querySelectorAll('.promotional-video-external').forEach(video => video.pause());
        const timer = window.setTimeout(() => {
            const video = selectedVideoElementRef.current;
            if (!video) return;
            const isDesktopPointer = window.innerWidth >= 768 && window.matchMedia('(pointer: fine)').matches;
            video.play().catch(() => {
                // Desktop browsers can reject unmuted autoplay after the modal mounts.
                // Fall back to muted playback only on computer/laptop layouts so the
                // clicked video still opens and plays without changing touch behavior.
                if (isDesktopPointer) {
                    video.muted = true;
                    setSelectedVideoMuted(true);
                    video.play().catch(() => {});
                }
            });
        }, 80);
        return () => window.clearTimeout(timer);
    }, [selectedPromotionalVideo, selectedVideoMuted]);

    useEffect(() => {
        const handleFullscreenChange = () => setIsVideoFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    useEffect(() => {
        document.body.style.overflow = selectedPromotionalVideo || isVideoFullscreen ? 'hidden' : '';
        return () => { document.body.style.overflow = ''; };
    }, [selectedPromotionalVideo, isVideoFullscreen]);

    const toggleVideoFullscreen = async () => {
        const isTouchDevice = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
        const isMobile = isTouchDevice || window.innerWidth <= 767;
        if (isMobile) {
            const videoElement = selectedVideoElementRef.current;
            // Safari on iPhone/iPad exposes the native fullscreen player through this API.
            if (typeof videoElement?.webkitEnterFullscreen === 'function') {
                try {
                    videoElement.muted = selectedVideoMuted;
                    videoElement.playsInline = false;
                    videoElement.removeAttribute('playsinline');
                    videoElement.removeAttribute('webkit-playsinline');
                    // Do not await play(): Safari requires the fullscreen call to remain
                    // inside the original button gesture/user-activation event.
                    videoElement.play().catch(() => {});
                    videoElement.webkitEnterFullscreen();
                    return;
                } catch (error) {
                    console.warn('Native iOS fullscreen unavailable, using in-page fullscreen:', error);
                }
            }
            if (typeof videoElement?.requestFullscreen === 'function') {
                try {
                    await videoElement.requestFullscreen();
                    return;
                } catch (error) {
                    console.warn('Touch fullscreen unavailable, using in-page fullscreen:', error);
                }
            }
            setIsVideoFullscreen(true);
            return;
        }

        if (document.fullscreenElement) {
            try { await document.exitFullscreen(); } catch (error) { console.warn('Unable to exit fullscreen:', error); }
            setIsVideoFullscreen(false);
            return;
        }

        const videoContainer = selectedVideoContainerRef.current;
        try {
            if (videoContainer?.requestFullscreen) {
                await videoContainer.requestFullscreen();
            } else {
                setIsVideoFullscreen(true);
            }
        } catch (error) {
            // iOS Safari may reject the native API; use the reliable in-page fallback.
            console.warn('Native fullscreen unavailable, using in-page fullscreen:', error);
            setIsVideoFullscreen(true);
        }
    };

    const isClosed = storeStatus === 'closed';

    // Improved Loading Logic: Only show full-page spinner if we have NO data at all
    // If we have cached products, we show them immediately to preserve scroll height
    if (loading && products.length === 0) return (
        <div className="storefront-content min-h-screen bg-gray-50 dark:bg-[#111317] flex items-center justify-center">
            {loadError ? (
                <div className="mx-4 w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm dark:border-white/10 dark:bg-[#1c1f24]" dir="rtl">
                    <h2 className="text-base font-black text-gray-900 dark:text-white">تعذر تحميل المتجر حالياً</h2>
                    <p className="mt-2 text-xs font-bold leading-6 text-gray-500 dark:text-gray-400">تحقق من اتصال الإنترنت ثم حاول مرة أخرى.</p>
                    <button type="button" onClick={retryStoreData} className="mt-4 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-black text-white transition-colors hover:bg-blue-700">إعادة المحاولة</button>
                </div>
            ) : (
                <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" aria-label="جاري تحميل المتجر" />
            )}
        </div>
    );

        return (
        <div
            className="storefront-content w-full bg-gray-50 dark:bg-[#111317] min-h-screen text-gray-900 dark:text-white pb-0 font-['Cairo'] transition-colors duration-300"
        >
            {loadError && products.length > 0 && (
                <div className="mx-auto flex w-[calc(100%-2rem)] max-w-6xl items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-right dark:border-amber-400/20 dark:bg-amber-400/10" dir="rtl" role="status">
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-200">تعذر تحديث بعض البيانات، ويتم عرض آخر نسخة محفوظة.</span>
                    <button type="button" onClick={retryStoreData} className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-[10px] font-black text-white transition-colors hover:bg-amber-700">إعادة المحاولة</button>
                </div>
            )}
            {newArrivalsOpen && newArrivalSlides.length > 0 && (
                <div
                    className="fixed inset-0 z-[120] flex items-center justify-center bg-black/45 px-4 py-6 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-label={language === 'ar' ? 'جديدنا وصل' : 'New arrivals'}
                    onClick={(event) => {
                        if (event.target === event.currentTarget) closeNewArrivals();
                    }}
                >
                    <div className="new-arrivals-popup-position relative w-[min(88vw,350px)] overflow-hidden rounded-[30px] border border-white/70 bg-white p-3 shadow-2xl dark:border-white/10 dark:bg-[#171a20] sm:w-[min(78vw,390px)]">
                        <button
                            type="button"
                            onClick={closeNewArrivals}
                            aria-label={language === 'ar' ? 'إغلاق جديدنا وصل' : 'Close new arrivals'}
                            className="absolute left-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
                        >
                            <X size={19} strokeWidth={3} />
                        </button>
                        <div className="px-3 pb-3 pt-2 text-center">
                            <h2 className="text-xl font-black tracking-tight text-gray-900 dark:text-white sm:text-2xl">{language === 'ar' ? 'جديدنا وصل' : 'New arrivals.'} <span aria-hidden="true">🔥</span></h2>
                            <p className="mt-1 text-[11px] font-bold text-gray-500 dark:text-gray-400">{language === 'ar' ? 'اكتشف أحدث المنتجات لدينا' : 'Discover our latest products'}</p>
                        </div>
                        <div className="relative aspect-square overflow-hidden rounded-[24px] bg-gray-100 dark:bg-[#242830]">
                            {newArrivalSlides.map((product, index) => (
                                <Link
                                    key={product.id}
                                    to={`/product/${product.id}`}
                                    onPointerDown={() => preloadProductImage(product.mainImage || product.gallery?.[0], product.updatedAt?.toMillis?.() || product.updatedAt?.seconds || product.updatedAt?._seconds)}
                                    onClick={closeNewArrivals}
                                    className={`absolute inset-0 transition-all duration-500 ${index === newArrivalIndex ? 'pointer-events-auto translate-x-0 opacity-100' : 'pointer-events-none translate-x-2 opacity-0'}`}
                                >
                                    <img
                                    src={optimizeImageUrl(product.mainImage || product.gallery?.[0], 700, product.updatedAt?.toMillis?.() || product.updatedAt?.seconds || product.updatedAt?._seconds)}
                                    alt={product.name || 'منتج جديد'}
                                    className={`h-full w-full object-cover transition-opacity duration-200 ${newArrivalImageReady ? 'opacity-100' : 'opacity-0'}`}
                                    draggable="false"
                                    loading={index === newArrivalIndex ? "eager" : "lazy"}
                                    decoding="async"
                                    onLoad={() => setNewArrivalImageReady(true)}
                                    onError={(event) => {
                                        event.currentTarget.onerror = null;
                                        event.currentTarget.src = '/nav-logo.png';
                                        setNewArrivalImageReady(true);
                                    }}
                                />
                                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-4 pb-4 pt-12 text-right">
                                        <p className="text-sm font-black text-white sm:text-base">{product.name || 'منتج جديد'}</p>
                                    </div>
                                </Link>
                            ))}
                        </div>
                        <div className="flex items-center justify-center gap-1.5 px-2 pb-1 pt-3" aria-label="صور المنتجات الجديدة">
                            {newArrivalSlides.map((product, index) => (
                                <span key={product.id} className={`h-1.5 rounded-full transition-all duration-300 ${index === newArrivalIndex ? 'w-6 bg-red-600' : 'w-1.5 bg-gray-300 dark:bg-gray-600'}`} />
                            ))}
                        </div>
                    </div>
                </div>
            )}
            {/* Store Profile Header Section (Condensed) */}
            <section className="relative px-1 pt-0 mb-0">
                <div className="max-w-5xl mx-auto border-transparent pb-0">

                    {/* Info Container - Reduced margin to raise the title slightly */}
                    <div className="relative flex flex-col items-center mt-2">

                        {/* Brands Logo Row & Badge */}
                        <div className="text-center w-full px-2">
                            <div className="flex items-center justify-center gap-4 md:gap-6 mb-3 mt-1">
                                {/* Nike */}
                                <img 
                                    src={optimizeImageUrl(brandImages.nike || "/nike.png", 180)}
                                    alt="Nike" 
                                    className="w-[62px] h-[62px] md:w-[80px] md:h-[80px] rounded-[18px] md:rounded-[24px] object-cover drop-shadow-md hover:-translate-y-1 transition-transform duration-300 hover:scale-105" 
                                    draggable="false" 
                                />
                                {/* Adidas */}
                                <img 
                                    src={optimizeImageUrl(brandImages.adidas || "/adidas.png", 180)}
                                    alt="Adidas" 
                                    className="w-[62px] h-[62px] md:w-[80px] md:h-[80px] rounded-[18px] md:rounded-[24px] object-cover drop-shadow-md hover:-translate-y-1 transition-transform duration-300 hover:scale-105" 
                                    draggable="false" 
                                />
                                {/* Puma */}
                                <img 
                                    src={optimizeImageUrl(brandImages.puma || "/puma.png", 180)}
                                    alt="Puma" 
                                    className="w-[62px] h-[62px] md:w-[80px] md:h-[80px] rounded-[18px] md:rounded-[24px] object-cover drop-shadow-md hover:-translate-y-1 transition-transform duration-300 hover:scale-105" 
                                    draggable="false" 
                                />
                                {/* Lacoste */}
                                <img 
                                    src={optimizeImageUrl(brandImages.lacoste || "/lacoste.png", 180)}
                                    alt="Lacoste" 
                                    className="w-[62px] h-[62px] md:w-[80px] md:h-[80px] rounded-[18px] md:rounded-[24px] object-cover drop-shadow-md hover:-translate-y-1 transition-transform duration-300 hover:scale-105" 
                                    draggable="false" 
                                />
                            </div>
                            <div className="inline-flex items-center gap-1.5 mb-3">
                                <button type="button" onClick={() => { setTrackingOpen(true); setTrackingError(''); }} className="tracking-wave-bar text-[11px] font-black text-cyan-600 dark:text-cyan-400 uppercase tracking-widest bg-cyan-100 dark:bg-cyan-400/10 px-3 py-1 rounded-full border border-cyan-200 dark:border-cyan-400/20 hover:bg-cyan-200 dark:hover:bg-cyan-400/20 transition-colors">
                                    {language === 'ar' ? 'ادخل رقم الطلب لتتبع طلبك' : 'Enter your order number to track your order'}
                                </button>
                            </div>
                            <div className="flex justify-center gap-1.5 text-yellow-500">
                                {[1, 2, 3, 4, 5].map(i => <Star key={i} size={20} fill="currentColor" />)}
                            </div>
                        </div>

                        {/* Main Action Buttons - Pointing to internal routes */}
                        <div className="flex gap-4 mt-2 justify-center px-1">
                            {contactEnabled && (
                                <Link
                                    to="/contact"
                                    className="w-32 md:w-36 py-2.5 text-center rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-black text-sm shadow-lg shadow-blue-600/20 hover:scale-[1.02] active:scale-95 transition-all outline-none"
                                    draggable="false"
                                >
                                    {t('home.contact')}
                                </Link>
                            )}
                            <Link
                                to="/reviews"
                                className="w-32 md:w-36 py-2.5 text-center rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-black text-sm shadow-lg shadow-blue-600/20 hover:scale-[1.02] active:scale-95 transition-all outline-none"
                                draggable="false"
                            >
                                {t('home.reviews')}
                            </Link>
                        </div>

                        {/* Social Media Row */}
                        <div className="flex gap-4 mt-3 flex-wrap justify-center px-1">
                            {orderedSocialLinks.map((item, idx) => (
                                <a
                                    key={idx}
                                    href={item.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-12 h-12 flex items-center justify-center transition-all hover:scale-110 active:scale-95"
                                >
                                    <span className="social-wave-icon" style={{ width: item.size, height: item.size }} aria-hidden="true">
                                        <img src={item.img} alt={item.name} style={{ width: item.size, height: item.size }} className="drop-shadow-sm" draggable="false" />
                                    </span>
                                </a>
                            ))}
                        </div>
                    </div>

                    {/* Horizontal Divider */}
                    <div className="max-w-4xl mx-auto my-2 px-1">
                        <div className="h-px w-full bg-white/5"></div>
                    </div>

                    {/* Stats Grid - 4 Columns for Mobile & Desktop */}
                    <div className="max-w-4xl mx-auto px-2 md:px-4">
                        <div className="grid grid-cols-4 gap-2 md:gap-8 text-center items-end">

                            {/* 1. Location (Rightmost) */}
                            <Link to="/info" className="space-y-3 group" draggable="false">
                                <div className="w-10 h-10 md:w-12 md:h-12 mx-auto rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-500 transition-colors group-hover:bg-orange-500/20 border border-orange-500/10">
                                    <img src="https://b3na.com/Store-assets/img/gps.webp" alt="GPS" className="w-6 h-6 md:w-7 md:h-7 object-contain" draggable="false" />
                                </div>
                                <span className="block text-xs md:text-sm font-black text-gray-900 dark:text-white leading-none">{t('home.location')}</span>
                            </Link>

                            {/* 2. Flag & Country */}
                            {interfaceSettings.showCountryFlag && (
                                <div className="space-y-3">
                                    <div className="country-flag-wave w-10 h-6 md:w-14 md:h-9 mx-auto rounded overflow-hidden shadow-sm border border-gray-200 dark:border-white/10 mt-2">
                                        <img
                                            src={`https://flagcdn.com/w80/${generalSettings.countryFlag || 'ye'}.png`}
                                            alt="Country"
                                            className="w-full h-full object-cover"
                                            draggable="false"
                                            loading="lazy"
                                            decoding="async"
                                        />
                                    </div >
                                    <span className="block text-xs md:text-sm font-black text-gray-900 dark:text-white leading-none">
                                        {(() => {
                                            const loc = (generalSettings.storeLocation || '').toLowerCase();
                                            const flag = (generalSettings.countryFlag || '').toLowerCase();

                                            if (loc === 'yemen' || loc === 'اليمن' || flag === 'ye') return t('common.yemen');
                                            if (loc === 'saudi arabia' || loc === 'السعودية' || flag === 'sa') return t('common.saudi');
                                            if (loc === 'egypt' || loc === 'مصر' || flag === 'eg') return t('common.egypt');
                                            if (loc === 'united arab emirates' || loc === 'uae' || loc === 'الإمارات' || flag === 'ae') return t('common.uae');

                                            return generalSettings.storeLocation || t('common.yemen');
                                        })()}
                                    </span>
                                </div >
                            )}

                            <div className="space-y-3 mt-1">
                                <span className="block text-[10px] md:text-[11px] font-black text-gray-500 dark:text-gray-500 uppercase tracking-widest whitespace-nowrap">{t('home.product_count')}</span>
                                <span className="block text-sm md:text-base font-black text-gray-900 dark:text-white border border-gray-200 dark:border-white/5 bg-gray-100 dark:bg-white/5 rounded-lg py-1 px-2 mx-auto w-fit min-w-[40px]">
                                    {products.filter(p => {
                                        const isVisible = !p.hidden;
                                        return isVisible;
                                    }).length}
                                </span>
                            </div>

                            {/* 4. Orders (Leftmost) */}
                            <Link to="/profile" className="flex flex-col items-center justify-end space-y-2 group translate-y-1" draggable="false">
                                <div className="orders-wave-icon transition-transform group-hover:scale-110 active:scale-95 duration-300">
                                    <span className="text-[34px] md:text-[40px] block drop-shadow-md select-none leading-none">🛍️</span>
                                </div>
                                <span className="block text-xs md:text-sm font-black text-gray-900 dark:text-white leading-none tracking-tight">{language === 'ar' ? 'طلباتك' : 'Your Orders'}</span>
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* Offers Section - Dynamic */}
            {/* Offers Section - Controlled by 'showOffersSection' */}
            {showOffers && products.filter(p => (p.discount > 0 || p.oldPrice) && !p.hidden).length > 0 && (
                <section className="w-full px-1 mb-5 mt-2">
                    <div className="flex items-center justify-between mb-2 px-3">
                        <div className="flex items-center gap-2">
                            <h2 className="text-lg md:text-xl font-black text-[#f43f5e]">{language === 'ar' ? 'عروض و خصومات' : 'Offers & Discounts'}</h2>
                            <span className="text-2xl leading-none">🎉</span>
                            <img src="/nav-offers.png" alt="Offers" className="w-8 h-8 md:w-9 md:h-9 object-contain" />
                        </div>
                    </div>

                    <Link to="/offers" className="block">
                        <div className="shimmer-card relative overflow-hidden bg-gradient-to-r from-pink-600 to-rose-500 rounded-[28px] pt-3 pb-3 px-4 md:p-6 text-white shadow-xl shadow-pink-500/20 group hover:scale-[1.01] transition-transform duration-500">
                            {/* Decorative Elements */}
                            <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full -mr-20 -mt-20 blur-3xl group-hover:scale-110 transition-transform duration-700"></div>
                            <div className="absolute bottom-0 left-0 w-48 h-48 bg-pink-400/20 rounded-full -ml-16 -mb-16 blur-2xl group-hover:scale-125 transition-transform duration-700"></div>

                            <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-1.5 md:gap-8">
                                {/* Discount Box - Horizontal phrase */}
                                <div className="flex items-center justify-center bg-white/10 backdrop-blur-md px-6 py-2 rounded-[24px] border border-white/20 min-w-fit shadow-inner">
                                    <span className="text-xl md:text-3xl font-black text-white drop-shadow-md">
                                        {language === 'ar' ? `خصومات تصل إلى ${maxDiscount}%🔥` : `Discounts up to ${maxDiscount}%`}
                                    </span>
                                </div>

                                {/* Text & Button Content */}
                                <div className="text-center md:text-right flex-1 flex flex-col items-center md:items-start">
                                    <h2 className="text-xl md:text-3xl font-black mb-0.5 leading-tight flex items-center justify-center md:justify-start">
                                        {language === 'ar' ? 'عروض جديدة لا تفوت 🛍️' : "Special offers you can't miss!"}
                                    </h2>
                                    <p className="text-pink-100 font-bold text-[13px] md:text-base mb-1.5 text-center md:text-right leading-relaxed">
                                        {language === 'ar' ? 'استفد من تخفيضاتنا المميزة واغتنم فرصة التوفير.' : 'Enjoy our special discounts and save more.'}
                                    </p>
                                    <div className="inline-flex items-center gap-2 bg-yellow-400 text-gray-900 px-6 py-2 rounded-xl font-black text-xs md:text-sm hover:bg-yellow-300 transition-all hover:scale-105 shadow-lg shadow-yellow-400/20">
                                        <span>{language === 'ar' ? 'استعرض الخصومات' : 'Browse offers'}</span>
                                        <ArrowRight size={16} className="flip-rtl" />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </Link>
                </section>
            )}

            {/* Store Categories Grid - Controlled by 'showCategories' */}
            {allCategories.length > 0 && (
                <section className="w-full px-0 mb-6 mt-4">
                    <div className="flex items-center justify-between mb-2 px-3">
                        <div className="flex items-center gap-2">
                            <div className="h-5 w-1 bg-blue-600 rounded-full"></div>
                            <h2 className="text-lg md:text-xl font-black text-gray-900 dark:text-white">{language === 'ar' ? 'الأقسام' : 'Categories'}</h2>
                        </div>
                    </div>

                    <div className="relative w-full overflow-hidden">
                        <div
                            ref={categoryScrollRef}
                            dir="ltr"
                            className="relative w-full overflow-hidden flex justify-end touch-pan-y select-none cursor-grab active:cursor-grabbing"
                            onPointerDown={(event) => {
                                const track = categoryTrackRef.current;
                                if (!track) return;
                                categoryDragRef.current = {
                                    active: true,
                                    moved: false,
                                    startX: event.clientX,
                                    startPosition: categoryPositionRef.current
                                };
                            }}
                            onPointerMove={(event) => {
                                const drag = categoryDragRef.current;
                                const container = categoryScrollRef.current;
                                const track = categoryTrackRef.current;
                                if (!drag.active || !container || !track) return;
                                const delta = event.clientX - drag.startX;
                                if (Math.abs(delta) < 6) return;
                                drag.moved = true;
                                event.currentTarget.setPointerCapture?.(event.pointerId);
                                event.preventDefault();
                                const distance = Math.max(0, track.scrollWidth - container.clientWidth);
                                const position = Math.max(0, Math.min(distance, drag.startPosition + delta));
                                categoryDragTargetRef.current = position;
                                categoryDirectionRef.current = event.clientX - drag.startX >= 0 ? 1 : -1;
                            }}
                            onPointerUp={(event) => {
                                if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
                                    event.currentTarget.releasePointerCapture(event.pointerId);
                                }
                                categoryDragRef.current.active = false;
                            }}
                            onPointerCancel={() => { categoryDragRef.current.active = false; categoryDragRef.current.moved = false; }}
                            onClickCapture={(event) => {
                                if (!categoryDragRef.current.moved) return;
                                event.preventDefault();
                                event.stopPropagation();
                                categoryDragRef.current.moved = false;
                            }}
                        >
                            <div
                                ref={categoryTrackRef}
                                className="flex flex-row-reverse flex-nowrap items-stretch gap-2 px-1 pb-1 w-max shrink-0 will-change-transform"
                            >
                            {allCategories.map((cat, catIndex) => (
                                <Link
                                    to={`/category/${encodeURIComponent(cat.name)}`}
                                    key={cat.id}
                                    className="flex flex-col items-center p-0 w-[42vw] max-w-[220px] min-w-[180px] md:w-[220px] md:min-w-[220px] md:max-w-[220px] h-[232px] md:h-[268px] shrink-0 bg-white dark:bg-[#1a1d23] rounded-[16px] border border-gray-100 dark:border-white/5 hover:border-cyan-500/30 transition-all shadow-sm overflow-hidden"
                                >
                                    <div className="w-full aspect-[1/1.04] md:aspect-square mb-1 relative shrink-0 overflow-hidden rounded-t-[16px]">
                                        <img
                                            src={optimizeImageUrl(cat.image || "/catalog.png", 440)}
                                            alt={cat.name}
                                            className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                                            loading={catIndex < 3 ? "eager" : "lazy"}
                                            fetchPriority={catIndex === 0 ? "high" : "auto"}
                                            decoding="async"
                                        />
                                    </div>
                                    <span className="text-gray-900 dark:text-white font-black text-[11px] md:text-[12px] text-center leading-tight line-clamp-2 w-full min-h-[28px] mt-2 md:mt-0 mb-1 px-2 flex items-center justify-center">{cat.name}</span>
                                </Link>
                            ))}
                            </div>
                        </div>
                    </div>
                </section>
            )}

            {/* Main Content: Categories & Products */}
            {
                showProductSections && (
                    <div className="w-full px-0 space-y-0 md:space-y-2 mt-2 md:mt-4 pt-1">
                        {categories.map((cat, catIdx) => {
                            const categoryProducts = productsByCategory.get(cat) || [];

                            if (categoryProducts.length === 0 && !loading) return null;

                            return (
                                <section key={catIdx} id={`cat-${cat}`} className="-mt-2 md:-mt-2">
                                    <div className="flex items-center justify-between mb-2 px-3">
                                        <div className="flex items-center gap-2"> {/* Distinct gap */}
                                            <div className="h-4 w-1 bg-[#ce2b37] rounded-full"></div>
                                            <h2 className="text-sm md:text-xl font-black">{cat}</h2>
                                        </div>
                                    </div>


                                    <DraggableScrollContainer className="relative top-1 flex gap-1 overflow-x-auto pb-6 pt-5 scrollbar-hide">
                                        {loading ? (
                                            [1, 2, 3, 4].map(i => (
                                                <div key={i} className="min-w-[200px] md:min-w-[260px] snap-start aspect-[4/5] bg-zinc-900/50 rounded-3xl animate-pulse" />
                                            ))
                                        ) : (
                                            categoryProducts.map((product, productIndex) => (
                                                <Link
                                                    to={`/product/${product.id}`}
                                                    key={product.id}
                                                    onPointerDown={() => preloadProductImage(product.mainImage || product.gallery?.[0], product.updatedAt?.toMillis?.() || product.updatedAt?.seconds || product.updatedAt?._seconds)}
                                                    className={`w-[180px] md:w-[250px] shrink-0 relative flex flex-col justify-between h-full bg-white dark:bg-[#0f1114] rounded-[24px] md:rounded-[32px] border-2 border-gray-100 dark:border-white/10 group transition-transform duration-300 hover:scale-[1.02] shadow-md dark:shadow-none Select-none`}
                                                    draggable="false"
                                                    onDragStart={(e) => e.preventDefault()}
                                                >
                                                    {/* Upper Block: Image & Title */}
                                                    <div className="bg-gray-50 dark:bg-[#1a1d23] rounded-[20px] md:rounded-[28px] overflow-hidden border border-gray-100 dark:border-white/5 relative z-10 flex-1 flex flex-col">
                                                        {/* Image Container */}
                                                        <div className="relative w-full bg-gray-200 dark:bg-[#2b2d31]">
                                                            <ProductCardImageCarousel
                                                                product={product}
                                                                getImageUrl={(url) => optimizeImageUrl(url, 560, product.updatedAt?.toMillis?.() || product.updatedAt?.seconds || product.updatedAt?._seconds)}
                                                                alt={product.name}
                                                                inline
                                                                loading={catIdx === 0 && productIndex < 2 ? 'eager' : 'lazy'}
                                                                fetchPriority={catIdx === 0 && productIndex === 0 ? 'high' : 'auto'}
                                                            />

                                                            {/* Discount Badge */}
                                                            {product.priceAfterDiscount && product.priceAfterDiscount < product.price && (
                                                                <div className="absolute top-2 right-1 bg-[#f43f5e] text-white text-[10px] font-black px-2 py-1 rounded-lg flex items-center gap-0.5 shadow-md z-10">
                                                                    <span className="transform rotate-45 text-[10px]">🏷️</span>
                                                                    <span>{t('product.discount')} {product.discount ? `${product.discount}%` : ''}</span>
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* Title Section */}
                                                        <div className="px-3 pt-3 pb-1 flex-grow">
                                                            <h3 className="text-gray-900 dark:text-white font-bold text-[12px] md:text-[15px] leading-tight text-right line-clamp-2 min-h-[32px] md:min-h-[40px]">
                                                                {product.name}
                                                            </h3>
                                                        </div>
                                                    </div>

                                                    {/* Price Section */}
                                                    <div className="px-3 py-3 flex flex-col items-start justify-center min-h-[60px] md:min-h-[82px] w-full text-right" dir="rtl">
                                                        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                                                            <span className={`${(product.priceAfterDiscount && product.priceAfterDiscount < product.price) ? 'text-[#16a34a] dark:text-[#4ade80]' : 'text-gray-900 dark:text-white'} font-bold text-[14px] md:text-[17px] tracking-wide`}>
                                                                {formatPrice((product.priceAfterDiscount && product.priceAfterDiscount < product.price) ? product.priceAfterDiscount : product.price)}
                                                            </span>
                                                        </div>
                                                        {product.priceAfterDiscount && product.priceAfterDiscount < product.price && (
                                                            <div className="flex items-center gap-1 text-gray-500 dark:text-white/60 text-[10px] md:text-[12px] font-bold line-through decoration-1 opacity-90 whitespace-nowrap">
                                                                <span>{formatPrice(product.price)}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </Link>
                                            ))
                                        )}
                                    </DraggableScrollContainer>
                                </section>
                        );
                    })}
                </div>
            )
        }

        {promotionalVideos.length > 0 && (
            <section className="w-full px-2 md:px-3 mt-4 mb-0 pb-0" dir="rtl">
                    <div className="relative -top-4 left-2 flex items-center justify-between mb-1 px-2">
                    <div className="flex items-center gap-2"><div className="h-6 w-1 rounded-full bg-gradient-to-b from-purple-500 to-blue-500" /><h2 className="text-lg md:text-xl font-black text-gray-900 dark:text-white">فيديوهات المتجر</h2></div>
                    <span className="text-xs md:text-sm font-black text-gray-500 dark:text-gray-300">إعلانات ميلانو</span>
                </div>
                <div className="relative -mx-2 w-[calc(100%+1rem)] overflow-hidden rounded-none border-0 bg-transparent px-0 shadow-none md:-mx-3 md:w-[calc(100%+1.5rem)]" style={{ marginLeft: 'auto' }}>
                    <div ref={videoScrollRef} dir="ltr" onPointerDown={(event) => { videoPressedCardRef.current = event.target.closest?.('[data-promotional-card]'); document.querySelectorAll('.promotional-video-external').forEach((video) => { video.muted = true; video.play().catch(() => {}); }); const drag = videoDragRef.current; drag.active = true; drag.moved = false; drag.startX = event.clientX; drag.lastX = event.clientX; drag.startPosition = videoPositionRef.current; videoDragTargetRef.current = videoPositionRef.current; event.currentTarget.setPointerCapture?.(event.pointerId); }} onPointerMove={(event) => { const drag = videoDragRef.current; if (!drag.active) return; const distance = Math.max(0, (videoTrackRef.current?.scrollWidth || 0) - (videoScrollRef.current?.clientWidth || 0)); const delta = event.clientX - drag.startX; if (Math.abs(delta) > 5) drag.moved = true; drag.lastX = event.clientX; videoDragTargetRef.current = Math.max(0, Math.min(distance, drag.startPosition - delta)); }} onPointerUp={(event) => { const drag = videoDragRef.current; if (!drag.active) return; const delta = event.clientX - drag.startX; const pressedCard = videoPressedCardRef.current; const isDesktopPointer = window.innerWidth >= 768 && window.matchMedia('(pointer: fine)').matches; if (isDesktopPointer && pressedCard && !drag.moved) { const selectedVideo = promotionalVideos.find(video => video.id === pressedCard.dataset.promotionalVideoId); if (selectedVideo) { setSelectedPromotionalVideo(selectedVideo); setSelectedVideoMuted(false); setIsVideoFullscreen(false); } } videoPressedCardRef.current = null; videoDirectionRef.current = delta > 0 ? -1 : 1; drag.active = false; videoTouchStartRef.current = null; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); window.setTimeout(() => { drag.moved = false; }, 80); }} onPointerCancel={(event) => { const drag = videoDragRef.current; drag.active = false; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} className="relative w-full overflow-hidden py-0 touch-pan-y select-none">
                        <div ref={videoTrackRef} className="promotional-video-track ml-auto flex w-max gap-2 md:gap-3 will-change-transform">
                        {isVideoSectionVisible && [...promotionalVideos].reverse().map((video, index) => (
                            <div data-promotional-card data-promotional-video-id={video.id} key={video.id} onClick={() => { if (videoDragRef.current.moved) return; setSelectedPromotionalVideo(video); setSelectedVideoMuted(false); setIsVideoFullscreen(false); }} className="relative shrink-0 w-[190px] min-w-[190px] md:w-[250px] md:min-w-[250px] lg:w-[270px] lg:min-w-[270px] aspect-[9/14] snap-center overflow-hidden rounded-[20px] bg-transparent shadow-md ring-1 ring-black/10 dark:ring-white/10 cursor-pointer">
                                <video ref={(node) => { if (node) { node.muted = true; node.defaultMuted = true; node.controls = false; node.setAttribute('playsinline', ''); node.setAttribute('webkit-playsinline', ''); } }} src={optimizeVideoUrl(video.url)} muted autoPlay loop playsInline controls={false} controlsList="nodownload noplaybackrate" disablePictureInPicture disableRemotePlayback preload="none" onCanPlay={(event) => event.currentTarget.play().catch(() => {})} onLoadedData={(event) => event.currentTarget.play().catch(() => {})} className="promotional-video-external w-full h-full object-cover rounded-[20px]" aria-label={video.title || `فيديو المتجر ${index + 1}`} />
                                <button type="button" aria-label="الفيديو صامت" onClick={(event) => { event.stopPropagation(); setSelectedPromotionalVideo(video); setSelectedVideoMuted(false); setIsVideoFullscreen(false); }} className="absolute left-1.5 bottom-3 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"><VolumeX size={14} strokeWidth={2.5} /></button>
                            </div>
                        ))}
                        </div>
                    </div>
                </div>
            </section>
        )}

        {selectedPromotionalVideo && (
            <div className={`fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 backdrop-blur-sm ${isVideoFullscreen ? 'p-0' : 'p-3 md:p-6'}`} onClick={() => { setSelectedPromotionalVideo(null); setIsVideoFullscreen(false); }} dir="rtl">
                <div ref={selectedVideoContainerRef} style={isVideoFullscreen ? { height: '100dvh', minHeight: '100vh', width: '100vw', maxWidth: 'none', borderRadius: 0 } : undefined} className={`relative overflow-hidden bg-transparent shadow-2xl ring-1 ring-white/20 ${isVideoFullscreen ? 'h-[100dvh] min-h-screen w-screen rounded-none' : 'h-[min(86vh,720px)] w-[min(92vw,460px)] -translate-y-6 rounded-[24px] md:translate-y-0'}`} onClick={(event) => event.stopPropagation()}>
                        <video ref={selectedVideoElementRef} src={optimizeVideoUrl(selectedPromotionalVideo.url)} autoPlay loop playsInline preload="auto" muted={selectedVideoMuted} onLoadedData={(event) => event.currentTarget.play().catch(() => {})} onCanPlay={(event) => event.currentTarget.play().catch(() => {})} onWebkitEndFullscreen={(event) => { event.currentTarget.playsInline = true; event.currentTarget.setAttribute('webkit-playsinline', ''); setIsVideoFullscreen(false); }} className="h-full w-full object-contain will-change-transform" />
                    <div dir="ltr" className="absolute right-3 top-3 flex items-center gap-1.5">
                        <button type="button" onClick={() => { const index = promotionalVideos.findIndex(video => video.id === selectedPromotionalVideo.id); const next = promotionalVideos[(index - 1 + promotionalVideos.length) % promotionalVideos.length]; setSelectedPromotionalVideo(next); setSelectedVideoMuted(false); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"><ArrowLeftRight size={17} /></button>
                        <button type="button" aria-label="تكبير الفيديو" onClick={toggleVideoFullscreen} className="relative z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"><Maximize2 size={17} /></button>
                        <button type="button" onClick={() => { setSelectedPromotionalVideo(null); setIsVideoFullscreen(false); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"><X size={20} /></button>
                    </div>
                </div>
            </div>
        )}

        {trackingOpen && (
            <div className="fixed inset-0 z-[280] flex items-center justify-center bg-black/45 px-4 backdrop-blur-sm" dir="rtl" onClick={() => setTrackingOpen(false)}>
                <div className="w-full max-w-xs rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-[#171b26]" onClick={(event) => event.stopPropagation()}>
                    <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="text-sm font-black text-slate-900 dark:text-white">{language === 'ar' ? 'تتبع طلبك' : 'Track your order'}</h2>
                    <button type="button" aria-label={language === 'ar' ? 'إغلاق' : 'Close'} onClick={() => setTrackingOpen(false)} className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow-md transition-colors hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700"><X size={16} /></button>
                    </div>
                    <p className="mb-3 text-right text-[10px] font-bold text-slate-500 dark:text-slate-400">{language === 'ar' ? 'ادخل رقم طلبك لمعرفة حالة الطلب.' : 'Enter your order number to check its status.'}</p>
                    <form onSubmit={handleInvoiceTracking} className="space-y-2">
                        <div className="relative">
                            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input autoFocus dir="ltr" value={trackingInvoice} onChange={(event) => { setTrackingInvoice(event.target.value); setTrackingError(''); }} placeholder={language === 'ar' ? 'رقم الطلب' : 'Order number'} className={`h-10 w-full rounded-xl border bg-slate-50 py-2 pl-3 pr-9 text-center text-xs font-black outline-none focus:border-cyan-400 dark:bg-white/5 dark:text-white ${trackingError ? 'border-red-500 dark:border-red-400' : 'border-slate-200 dark:border-white/10'}`} />
                            {trackingError && <p className="mt-1 text-right text-[11px] font-bold text-red-600 dark:text-red-400">{trackingError}</p>}
                        </div>
                    <button type="submit" disabled={!trackingInvoice.trim() || trackingChecking} className="h-10 w-full rounded-xl bg-cyan-600 text-xs font-black text-white transition-colors hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50">{trackingChecking ? (language === 'ar' ? 'جاري البحث...' : 'Searching...') : (language === 'ar' ? 'بحث عن الطلب' : 'Search order')}</button>
                    </form>
                </div>
            </div>
        )}



        </div >


    );
};

export default Home;
