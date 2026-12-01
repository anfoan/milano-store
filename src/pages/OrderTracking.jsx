import { formatOrderId } from '../lib/orderUtils';
import { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { collection, query, where, getDocs, getDoc, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Check, ShoppingBag, Download, Star, Truck, MapPin, Package, FileText, ArrowRight, ArrowLeft, AlertCircle, Wallet } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useCurrency } from '../context/CurrencyContext';
import { useSettings } from '../hooks/useSettings';
import { getLocalizedCurrency } from '../lib/currencyUtils';
import InvoiceTemplate from '../components/InvoiceTemplate';
import { getCustomerWalletId } from '../lib/wallet';
import { createWhatsAppInvoiceBlob } from '../lib/whatsappInvoiceCapture';

const OrderTracking = () => {
    const { orderId } = useParams();
    const navigate = useNavigate();
    const [order, setOrder] = useState(null);
    const [loading, setLoading] = useState(true);
    const [downloading, setDownloading] = useState(false);
    const [whatsappInvoiceFile, setWhatsappInvoiceFile] = useState(null);
    const [whatsappInvoiceReady, setWhatsappInvoiceReady] = useState(false);
    const whatsappInvoiceFileRef = useRef(null);
    const whatsappShareInProgressRef = useRef(false);
    const [error, setError] = useState(null);
    const invoiceRef = useRef();
    const invoiceCaptureHostRef = useRef();
    const { t, direction, language } = useLanguage();
    const { formatPrice } = useCurrency();
    const { generalSettings, storeUrl, socialLinks } = useSettings();
    const [paymentSettings, setPaymentSettings] = useState({
        cod_title: '',
        cod_icon: '',
        whatsapp_title: '',
        whatsapp_label: '',
        whatsapp_icon: '',
        custom_methods: []
    });
    const [walletTransferOpen, setWalletTransferOpen] = useState(false);

    useEffect(() => {
        getDoc(doc(db, 'settings', 'payments')).then(snapshot => {
            if (snapshot.exists()) setPaymentSettings(prev => ({ ...prev, ...snapshot.data() }));
        }).catch(error => console.error('Order tracking payment settings error:', error));
    }, []);

    useEffect(() => {
        let unsubscribe = () => {};
        let localOrder = null;

        const setupRealtimeListener = async () => {
            try {
                const rawId = decodeURIComponent(orderId || '').trim();
                const normalizedId = rawId
                    .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
                    .replace(/\s+/g, '')
                    .replace(/^#+/, '');
                const possibleIds = [normalizedId, `#${normalizedId}`].filter(Boolean);
                const uniqueIds = [...new Set(possibleIds)];
                const numericId = /^\d+$/.test(normalizedId) ? Number(normalizedId) : null;
                const lookupValues = [...new Set([...uniqueIds, ...(numericId !== null ? [numericId] : [])])];

                try {
                    const deviceOrders = JSON.parse(localStorage.getItem('myOrders') || '[]');
                    localOrder = Array.isArray(deviceOrders)
                        ? deviceOrders.find(item => {
                            const itemId = String(item.orderId || item.id || '')
                                .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
                                .replace(/\s+/g, '')
                                .replace(/^#+/, '');
                            return itemId === normalizedId;
                        })
                        : null;
                    if (localOrder) {
                        setOrder(localOrder);
                        setLoading(false);
                    }
                } catch (localError) {
                    console.warn('Unable to read local order history:', localError);
                }

                const walletId = getCustomerWalletId();
                if (!walletId || uniqueIds.length === 0) {
                    if (!localOrder) {
                        setError(`${t('tracking.order_not_found')}: ${normalizedId}`);
                        setLoading(false);
                    }
                    return;
                }

                // Only query this customer's own durable invoice history. The global
                // orders collection stays private to the administrator.
                const historyRef = collection(db, 'customer_wallets', walletId, 'orders');
                const historyQuery = query(historyRef, where('orderId', 'in', lookupValues));
                const historySnapshot = await getDocs(historyQuery);
                let targetDocRef = historySnapshot.docs[0]?.ref || null;

                // Older records may be addressed by the source order ID rather than
                // the displayed invoice number. Check that known document key too.
                if (!targetDocRef) {
                    for (const candidate of uniqueIds) {
                        const candidateSnapshot = await getDoc(doc(historyRef, candidate));
                        if (candidateSnapshot.exists()) {
                            targetDocRef = candidateSnapshot.ref;
                            break;
                        }
                    }
                }

                if (targetDocRef) {
                    unsubscribe = onSnapshot(targetDocRef, snapshot => {
                        if (snapshot.exists()) {
                            setOrder({ id: snapshot.id, ...snapshot.data() });
                            setError(null);
                            setLoading(false);
                        } else if (!localOrder) {
                            setError('تم حذف الطلب أو غير موجود.');
                            setLoading(false);
                        }
                    }, err => {
                        console.error('Customer order history listener:', err);
                        if (!localOrder) {
                            setError(t('checkout.error_message'));
                            setLoading(false);
                        }
                    });
                } else if (!localOrder) {
                    setError(`${t('tracking.order_not_found')}: ${normalizedId}`);
                    setLoading(false);
                }
            } catch (err) {
                console.error('Customer order tracking setup error:', err);
                if (!localOrder) {
                    setError(t('checkout.error_message'));
                    setLoading(false);
                }
            }
        };

        if (orderId) setupRealtimeListener();
        else { setError(t('tracking.order_not_found')); setLoading(false); }

        return () => unsubscribe();
    }, [orderId, t]);

    useEffect(() => {
        if (!order || !invoiceRef.current) return undefined;
        let cancelled = false;
        const prepareInvoiceFile = async () => {
            const element = invoiceRef.current;
            const parent = invoiceCaptureHostRef.current;
            if (!element || !parent) return;
            const originalStyles = {
                display: parent.style.display,
                position: parent.style.position,
                visibility: parent.style.visibility,
                top: parent.style.top,
                left: parent.style.left,
                zIndex: parent.style.zIndex,
                pointerEvents: parent.style.pointerEvents
            };
            try {
                await document.fonts.ready;
                parent.style.display = 'block';
                parent.style.position = 'fixed';
                parent.style.visibility = 'visible';
                parent.style.top = '-10000px';
                parent.style.left = '-10000px';
                parent.style.zIndex = '-1';
                parent.style.pointerEvents = 'none';
                const blob = await createWhatsAppInvoiceBlob(element);
                if (!cancelled) {
                    const invoiceId = formatOrderId(order.orderId || order.id);
                    const file = new File([blob], `Milano-Invoice-${invoiceId}.png`, { type: 'image/png' });
                    whatsappInvoiceFileRef.current = file;
                    setWhatsappInvoiceFile(file);
                    setWhatsappInvoiceReady(true);
                }
            } catch (prepareError) {
                console.warn('Invoice pre-generation was not available:', prepareError);
            } finally {
                Object.assign(parent.style, originalStyles);
            }
        };
        whatsappInvoiceFileRef.current = null;
        setWhatsappInvoiceFile(null);
        setWhatsappInvoiceReady(false);
        prepareInvoiceFile();
        return () => {
            cancelled = true;
            // The invoice is rendered off-screen only for image generation.
            // Always restore the original hidden state if the effect is
            // cancelled while an earlier generation is still running.
            const parent = invoiceCaptureHostRef.current;
            if (parent) {
                parent.style.display = 'none';
                parent.style.position = '';
                parent.style.visibility = '';
                parent.style.top = '';
                parent.style.left = '';
                parent.style.zIndex = '';
                parent.style.pointerEvents = '';
            }
        };
    }, [order]);

    const handleDownloadInvoice = async () => {
        if (!invoiceRef.current || !invoiceCaptureHostRef.current || downloading) return;
        setDownloading(true);

        const originalOverflow = document.body.style.overflow;
        const originalBg = document.body.style.backgroundColor;
        const parent = invoiceCaptureHostRef.current;

        try {
            await document.fonts.ready;
            parent.style.display = 'block';
            parent.style.position = 'fixed';
            parent.style.visibility = 'visible';
            parent.style.top = '-10000px';
            parent.style.left = '-10000px';
            parent.style.zIndex = '-1';
            parent.style.pointerEvents = 'none';

            const blob = await createWhatsAppInvoiceBlob(invoiceRef.current);
            const fileName = `Milano-Invoice-${order?.orderId?.replace('#', '') || 'Order'}.png`;
            const invoiceFile = new File([blob], fileName, { type: 'image/png' });

            // The native share sheet lets iPhone and Android users choose
            // Save Image/Photos for the generated PNG.
            if (navigator.share && navigator.canShare?.({ files: [invoiceFile] })) {
                await navigator.share({
                    files: [invoiceFile],
                    title: language === 'ar' ? 'فاتورة الطلب' : 'Order invoice',
                });
            } else {
                const url = URL.createObjectURL(invoiceFile);
                const link = document.createElement('a');
                link.href = url;
                link.download = fileName;
                document.body.appendChild(link);
                link.click();
                link.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            }
        } catch (error) {
            if (error?.name !== 'AbortError') {
                console.error('Invoice image save failed:', error);
                alert(language === 'ar' ? 'تعذّر حفظ صورة الفاتورة، يرجى المحاولة مرة أخرى.' : 'Unable to save the invoice image. Please try again.');
            }
        } finally {
            setDownloading(false);
            document.body.style.overflow = originalOverflow;
            document.body.style.backgroundColor = originalBg;
            parent.style.display = 'none';
            parent.style.position = '';
            parent.style.visibility = '';
            parent.style.top = '';
            parent.style.left = '';
            parent.style.zIndex = '';
            parent.style.pointerEvents = '';
        }
    };

    const handleWhatsAppClick = async (e) => {
        e.preventDefault();
        if (downloading || whatsappShareInProgressRef.current || !order) return;
        const invoiceId = formatOrderId(order.orderId || order.id);
        const preparedFile = whatsappInvoiceFileRef.current || whatsappInvoiceFile;
        if (preparedFile && navigator.share) {
            whatsappShareInProgressRef.current = true;
            setDownloading(true);
            try {
                await navigator.share({
                    files: [preparedFile],
                    title: `فاتورة الطلب ${invoiceId}`,
                    text: `مرحباً ارغب في إكمال عملية الدفع.\nرقم الطلب: ${invoiceId}`
                });
            } catch (error) {
                if (error?.name !== 'AbortError') console.error('WhatsApp invoice share error:', error);
            } finally {
                whatsappShareInProgressRef.current = false;
                setDownloading(false);
            }
            return;
        }
        // The invoice is prepared before this button becomes usable so that
        // navigator.share() remains inside the original user gesture.
    };
    if (loading) return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-[#111317] p-4 font-['Cairo']">
            <div className="flex flex-col items-center gap-4">
                <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-gray-500 dark:text-gray-400 font-bold text-sm">{t('tracking.loading') || 'جاري تحميل الطلب...'}</p>
            </div>
        </div>
    );

    if (error || !order) return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-[#111317] p-4 font-['Cairo']">
            <div className="bg-white dark:bg-[#1a1d23] p-8 rounded-2xl shadow-sm border border-gray-100 dark:border-white/5 text-center max-w-md w-full">
                <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
                    <AlertCircle size={32} className="text-red-500" />
                </div>
                <h1 className="text-xl font-black text-gray-900 dark:text-white mb-2">{t('tracking.order_not_found')}</h1>
                <p className="text-gray-500 dark:text-gray-400 mb-6">{error}</p>
                <Link to="/" className="inline-flex items-center justify-center gap-2 bg-blue-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-blue-700 transition-colors w-full">
                    <ArrowRight size={18} className={direction === 'rtl' ? 'rotate-180' : ''} />
                    {t('tracking.return_home')}
                </Link>
            </div>
        </div>
    );

    const { formData, cartItems, total, subTotal, discount, discountPercentage, deliveryCost, orderId: displayedId, date, couponCode, currency } = order;
    const invoiceSubtotal = Number(subTotal || 0);
    const percentageDiscount = Math.round(invoiceSubtotal * (Number(discountPercentage || 0) / 100));
    const invoiceDiscount = Math.max(0, Number(discount || 0) || percentageDiscount);
    const walletDiscount = Math.max(0, Number(order.walletApplied ?? formData?.walletApplied ?? 0));
    const invoiceTotal = Math.max(0, Number(order.amountDueAfterWallet ?? Number(total || 0) - walletDiscount));
    const walletWasUsed = Number(order.walletApplied || formData?.walletApplied || 0) > 0;
    const selectedPaymentMethod = walletWasUsed
        ? 'wallet'
        : String(order.paymentMethod || formData?.paymentMethod || '').trim().toLowerCase();
    const isWhatsAppPayment = selectedPaymentMethod === 'whatsapp';
    const isJibWalletPayment = ['wallet', 'jib', 'jib_wallet'].includes(selectedPaymentMethod);
    const selectedCustomMethod = (Array.isArray(paymentSettings.custom_methods) ? paymentSettings.custom_methods : [])
        .find(method => String(method?.id || '').trim().toLowerCase() === selectedPaymentMethod);
    const paymentLabel = selectedPaymentMethod === 'cod'
        ? (paymentSettings.cod_title || t('checkout.cod'))
        : selectedPaymentMethod === 'whatsapp'
            ? (paymentSettings.whatsapp_title || paymentSettings.whatsapp_label || 'واتساب')
            : ['wallet', 'jib', 'jib_wallet'].includes(selectedPaymentMethod)
                ? 'محفظة جيب'
                : (selectedCustomMethod?.title || selectedPaymentMethod || '—');
    const paymentIcon = selectedPaymentMethod === 'cod'
        ? (paymentSettings.cod_icon || '/cash-on-delivery.png')
        : selectedPaymentMethod === 'whatsapp'
            ? (paymentSettings.whatsapp_icon || 'https://cdn-icons-png.flaticon.com/512/733/733585.png')
            : selectedCustomMethod?.iconUrl || '';

    const stepLabels = [
        { label: t('tracking.status_label.new'), status: 'new', icon: Check },
        { label: t('tracking.status_label.processing'), status: 'processing', icon: Package },
        { label: t('tracking.status_label.shipping'), status: 'shipping', icon: Truck },
        { label: t('tracking.status_label.completed'), status: 'completed', icon: MapPin },
    ];

    const currentStepIndex = stepLabels.findIndex(s => s.status === order.status) !== -1
        ? stepLabels.findIndex(s => s.status === order.status)
        : 0;
    const stepTone = {
        new: { active: 'bg-orange-500 border-orange-500 text-white shadow-[0_0_15px_rgba(249,115,22,0.4)]', label: 'text-orange-500', line: 'bg-orange-500' },
        processing: { active: 'bg-violet-500 border-violet-500 text-white shadow-[0_0_15px_rgba(139,92,246,0.4)]', label: 'text-violet-500', line: 'bg-violet-500' },
        shipping: { active: 'bg-blue-500 border-blue-500 text-white shadow-[0_0_15px_rgba(59,130,246,0.4)]', label: 'text-blue-500', line: 'bg-blue-500' },
        completed: { active: 'bg-green-500 border-green-500 text-white shadow-[0_0_15px_rgba(34,197,94,0.4)]', label: 'text-green-500', line: 'bg-green-500' },
    };
    const currentTone = stepTone[stepLabels[currentStepIndex]?.status] || stepTone.new;

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-[#111317] text-gray-900 dark:text-white pb-0 font-['Cairo'] transition-colors duration-300">

            {/* Hidden invoice for capture */}
            <div ref={invoiceCaptureHostRef} style={{ display: 'none' }}>
                <InvoiceTemplate ref={invoiceRef} orders={order ? [order] : []} lang={language} generalSettings={generalSettings} hideHeader={true} customerOrdersPreview />
            </div>

            <div className="pb-8">
                <div className="bg-[#4f46e5] h-64 md:h-72 px-4 text-center relative overflow-hidden shadow-2xl">
                    <Link
                        to="/"
                        className={`absolute top-8 z-30 w-10 h-10 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center text-white hover:bg-white/20 transition-all shadow-sm border border-white/5 ${direction === 'rtl' ? 'right-6' : 'left-6'}`}
                    >
                        <ArrowLeft size={20} className="flip-rtl" />
                    </Link>
                    <div className="absolute top-0 left-0 w-full h-full bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
                    <div className="relative z-10 h-full flex flex-col justify-center pb-8">
                        <div className="w-20 h-20 bg-[#22c55e] rounded-full flex items-center justify-center mx-auto mb-6 shadow-lg shadow-green-900/20 animate-bounce">
                            <Check size={40} className="text-white" strokeWidth={3} />
                        </div>
                        <h1 className="relative -top-1 text-2xl md:text-3xl font-black text-white mb-2">{t('tracking.thanks')}</h1>
                        <p className="relative -top-2 text-blue-100 font-bold text-sm md:text-base">{t('checkout.success_message')}</p>
                    </div>
                </div>

                <div className="max-w-3xl mx-auto px-4 -mt-16 relative z-20 space-y-3">

                    <div className="bg-white dark:bg-[#1a1d23] rounded-2xl p-6 border border-gray-100 dark:border-white/5 shadow-xl transition-colors duration-300">
                        <div className="flex justify-between items-center mb-6 border-b border-gray-100 dark:border-white/5 pb-4">
                            <h3 className="font-black text-blue-500 dark:text-blue-400 flex items-center gap-2">
                                <Truck size={18} />
                                {t('tracking.track_order')}
                            </h3>
                            <button
                                onClick={() => {
                                    navigator.clipboard.writeText(formatOrderId(displayedId));
                                    alert('تم نسخ رقم الفاتورة');
                                }}
                                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors shadow-lg shadow-blue-500/20"
                            >
                                <span className="hidden md:inline">نسخ رقم الفاتورة</span>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>
                            </button>
                        </div>

                        <div className="bg-gray-50 dark:bg-[#111317] border border-gray-200 dark:border-white/5 rounded-xl p-4 mb-6 flex items-center justify-between gap-4 text-sm text-gray-600 dark:text-gray-400 select-all">
                            <span className="font-bold">رقم الفاتورة</span>
                            <span dir="ltr" className="font-mono font-black">{formatOrderId(displayedId)}</span>
                        </div>

                        <div className="relative flex justify-between items-center px-2 md:px-6">
                            <div
                                className="absolute top-1/2 left-0 w-full h-1 -translate-y-1/2 rounded-full bg-gray-200 dark:bg-white/10"
                            ></div>
                            <div className={`absolute top-1/2 right-0 h-1 -translate-y-1/2 rounded-full transition-all duration-500 ${currentTone.line}`} style={{ width: `${(currentStepIndex / (stepLabels.length - 1)) * 100}%` }}></div>

                            {stepLabels.map((step, idx) => (
                                <div key={idx} className="flex flex-col items-center gap-2 relative z-10">
                                    <div className={`w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center border-2 transition-colors ${idx <= currentStepIndex ? stepTone[step.status].active : 'bg-gray-100 dark:bg-[#2b2d31] border-gray-200 dark:border-white/10 text-gray-500'}`}>
                                        <step.icon size={16} className={step.status === 'shipping' ? 'scale-x-[-1]' : ''} />
                                    </div>
                                    <span className={`text-[10px] md:text-xs font-bold ${idx <= currentStepIndex ? stepTone[step.status].label : 'text-gray-500'}`}>{step.label}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {isJibWalletPayment && (
                    <div className="max-w-3xl mx-auto w-full print:hidden">
                        <button
                            type="button"
                            onClick={() => setWalletTransferOpen(prev => !prev)}
                            aria-expanded={walletTransferOpen}
                            className="tracking-wave-bar w-full rounded-xl border border-[#8f3047]/60 bg-[#7f1735]/75 px-4 py-3.5 text-white shadow-lg shadow-[#7f1735]/15 transition-all hover:bg-[#7f1735]/90 active:scale-[0.99]"
                        >
                            <span className="flex items-center justify-between gap-3" dir="ltr">
                                <span className="flex-1 text-right text-sm font-black md:text-base" dir="rtl">اضغط هنا لإكمال عملية الدفع عبر محفظة جيب</span>
                                <img src="/jib-wallet-white.png" alt="محفظة جيب" className="h-7 w-7 shrink-0 object-contain" />
                            </span>
                        </button>
                        {walletTransferOpen && (
                            <div className="mt-2 rounded-xl border border-[#8f3047]/40 bg-[#7f1735]/10 px-5 py-4 text-center shadow-sm dark:bg-[#7f1735]/25">
                                <p className="text-xs font-black leading-6 text-[#7f1735] dark:text-white">قم بتحويل مبلغ الطلب الى هاذي البيانات وإرسال الإيصال عبر واتساب</p>
                                <div className="mt-3 space-y-1.5 border-t border-white/90 pt-3 text-sm font-bold text-gray-700 dark:text-gray-100" dir="rtl">
                                    <p>الاسم : حمزه فاضل محسن الزقري</p>
                                    <p>رقم الحساب : 783700707</p>
                                    <p>الرقم البديل : 377234</p>
                                </div>
                            </div>
                        )}
                    </div>
                    )}

                    {/* WhatsApp Payment Prompt - Simplified */}
                    {isWhatsAppPayment && (
                        <div className="max-w-3xl mx-auto px-0 print:hidden">
                            <button
                                onClick={handleWhatsAppClick}
                                disabled={downloading || !whatsappInvoiceReady}
                                className={`w-full py-3.5 px-5 bg-[#25D366] rounded-xl text-white font-black flex items-center justify-center gap-3 hover:bg-[#128C7E] transition-all shadow-lg active:scale-95 ${downloading || !whatsappInvoiceReady ? 'opacity-70 cursor-wait' : ''}`}
                            >
                                <div className="flex items-center justify-center gap-2">
                                    <img src="https://cdn-icons-png.flaticon.com/512/733/733585.png" className={`w-6 h-6 md:w-7 md:h-7 shrink-0 object-contain ${downloading || !whatsappInvoiceReady ? 'animate-pulse' : ''}`} alt="WhatsApp" />
                                    <span className="text-sm md:text-lg whitespace-nowrap leading-tight">{downloading || !whatsappInvoiceReady ? 'جاري تجهيز الفاتورة...' : t('tracking.whatsapp_button')}</span>
                                </div>
                            </button>
                        </div>
                    )}

                    <div className="bg-white dark:bg-[#1a1d23] rounded-2xl p-6 border border-gray-100 dark:border-white/5 shadow-xl transition-colors duration-300">
                        <div className="flex justify-between items-center mb-6 border-b border-gray-100 dark:border-white/5 pb-4">
                            <h3 className="font-black text-blue-500 dark:text-blue-400 flex items-center gap-2 mt-1">
                                <ShoppingBag size={18} />
                                {t('tracking.order_details')}
                            </h3>
                        </div>

                        <div className="space-y-4 mb-6">
                            {cartItems?.map((item, idx) => (
                                <div key={idx} className="flex gap-4 bg-gray-50 dark:bg-[#111317] p-3 rounded-xl border border-gray-200 dark:border-white/5 transition-colors">
                                    <div className="w-16 h-16 bg-white dark:bg-white/5 rounded-lg overflow-hidden border border-gray-200 dark:border-white/10 shrink-0">
                                        <img
                                            src={item.image}
                                            alt={item.title}
                                            className="w-full h-full object-cover"
                                            onError={(e) => {
                                                e.target.onerror = null;
                                                e.target.src = '/nav-logo.png';
                                            }}
                                        />
                                    </div>
                                    <div className="flex-1">
                                        <h4 className="text-gray-900 dark:text-white font-bold text-sm mb-1">{item.title}</h4>
                                        <div className="flex items-center gap-3">
                                            <p className="text-gray-500 dark:text-gray-400 text-xs">{t('tracking.qty')}: {item.quantity}</p>
                                            {item.size && <p className="text-blue-500 dark:text-blue-400 text-xs font-bold bg-blue-50 dark:bg-blue-900/20 px-2 rounded">{item.size.toString().replace(/مقاس|المقاس|Size|size/g, '').trim()}</p>}
                                        </div>
                                        <div className="mt-1">
                                            <p className="text-[#16a34a] dark:text-[#4ADE80] font-bold text-sm">
                                                {formatPrice(item.price * (1 - (Number(discountPercentage || 0) / 100)), currency || 'YER')}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="bg-gray-50 dark:bg-[#111317] rounded-xl p-4 border border-gray-200 dark:border-white/5 space-y-3 transition-colors">
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500 dark:text-gray-400">{t('tracking.payment_method')}</span>
                                <span className="text-gray-900 dark:text-white font-bold flex items-center gap-1.5">
                                    <span>{paymentLabel}</span>
                                    {paymentIcon ? (
                                        <img src={paymentIcon} className="w-4 h-4 rounded object-cover" alt="" />
                                    ) : ['wallet', 'jib', 'jib_wallet'].includes(selectedPaymentMethod) ? (
                                        <Wallet size={16} strokeWidth={2.5} />
                                    ) : null}
                                </span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500 dark:text-gray-400">{t('tracking.order_number')}</span>
                                <span className="text-gray-900 dark:text-white font-mono font-bold tracking-wider">{formatOrderId(displayedId)}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500 dark:text-gray-400">{t('tracking.order_date')}</span>
                                <span className="text-gray-900 dark:text-white font-mono font-bold">{date}</span>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-[#1a1d23] rounded-2xl pt-8 px-6 pb-6 border border-gray-100 dark:border-white/5 shadow-xl space-y-4 transition-colors duration-300">
                        <h3 className="font-black text-blue-500 dark:text-blue-400 text-start mb-4 mt-1 flex items-center gap-2">
                            <FileText size={18} />
                            {t('tracking.customer_info')}
                        </h3>

                        <div className="grid gap-2">
                            <div className="bg-gray-50 dark:bg-[#111317] p-4 rounded-xl border border-gray-200 dark:border-white/5 flex justify-between items-center transition-colors">
                                <span className="text-gray-500 dark:text-gray-400 text-sm">{t('tracking.buyer_name')}</span>
                                <span className="text-gray-900 dark:text-white font-bold">{formData?.name}</span>
                            </div>
                            <div className="bg-gray-50 dark:bg-[#111317] p-4 rounded-xl border border-gray-200 dark:border-white/5 flex justify-between items-center transition-colors">
                                <span className="text-gray-500 dark:text-gray-400 text-sm">{t('tracking.phone')}</span>
                                <span className="text-gray-900 dark:text-white font-bold">{formData?.phone}</span>
                            </div>
                            <div className="bg-gray-50 dark:bg-[#111317] p-4 rounded-xl border border-gray-200 dark:border-white/5 flex justify-between items-center transition-colors">
                                <span className="text-gray-500 dark:text-gray-400 text-sm">{t('tracking.country')}</span>
                                <span className="text-gray-900 dark:text-white font-bold">{formData?.country}</span>
                            </div>
                            <div className="bg-gray-50 dark:bg-[#111317] p-4 rounded-xl border border-gray-200 dark:border-white/5 flex justify-between items-center transition-colors">
                                <span className="text-gray-500 dark:text-gray-400 text-sm">{t('tracking.city')}</span>
                                <span className="text-gray-900 dark:text-white font-bold">{formData?.city}</span>
                            </div>
                            <div className="bg-gray-50 dark:bg-[#111317] p-4 rounded-xl border border-gray-200 dark:border-white/5 flex justify-between items-center transition-colors">
                                <span className="text-gray-500 dark:text-gray-400 text-sm">{t('tracking.address')}</span>
                                <span className="text-gray-900 dark:text-white font-bold text-sm">{formData?.address}</span>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-[#1a1d23] rounded-2xl p-6 border border-gray-100 dark:border-white/5 shadow-xl transition-colors duration-300">
                        <h3 className="font-black text-blue-500 dark:text-blue-400 mb-6 flex items-center gap-2 text-start">
                            <FileText size={18} />
                            {t('tracking.invoice_summary')}
                        </h3>
                        <div className="space-y-3">
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500 dark:text-gray-400 font-bold">{t('tracking.products_price')}</span>
                                <span className="text-gray-900 dark:text-white font-bold text-left">
                                    {formatPrice(subTotal || (total - (deliveryCost || 0) + (discount || 0)), currency || 'YER')}
                                </span>
                            </div>
                            <div className="flex justify-between items-center text-sm">
                                <div className="flex items-center gap-2 font-bold">
                                    <span className="text-gray-500 dark:text-gray-400">{t('tracking.discount')}:</span>
                                    {couponCode && <span className="text-[10px] text-blue-500 bg-blue-50 dark:bg-blue-900/20 px-1.5 py-0.5 rounded-md">#{couponCode}</span>}
                                    {(() => {
                                        if (invoiceSubtotal > 0 && invoiceDiscount > 0) {
                                            return (
                                                <span className="text-[10px] bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 px-2 py-0.5 rounded-full border border-red-200 dark:border-red-800/50 font-black">
                                                    {(Math.round((invoiceDiscount / invoiceSubtotal) * 100))}%
                                                </span>
                                            );
                                        }
                                        return null;
                                    })()}
                                </div>
                                <span className="text-red-500 dark:text-red-400 font-bold">
                                    {invoiceDiscount > 0 ? `- ${formatPrice(invoiceDiscount, currency || 'YER')}` : '0'}
                                </span>
                            </div>
                            {walletDiscount > 0 && (
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-gray-500 dark:text-gray-400 font-bold">خصم المحفظة:</span>
                                    <span className="text-red-500 dark:text-red-400 font-bold">- {formatPrice(walletDiscount, currency || 'YER')}</span>
                                </div>
                            )}
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-500 dark:text-gray-400 font-bold">{t('tracking.delivery_fees')}</span>
                                <span className="text-gray-900 dark:text-white font-bold text-left">
                                    {formatPrice(deliveryCost, currency || 'YER')}
                                </span>
                            </div>
                            <div className="border-t border-gray-200 dark:border-white/10 pt-4 mt-4 flex justify-between text-lg text-blue-600 dark:text-brand-blue font-black transition-colors">
                                <span>{language === 'ar' ? 'الإجمالي النهائي:' : 'Final total:'}</span>
                                <span>
                                    {formatPrice(invoiceTotal, currency || 'YER')}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-3">
                        <Link to="/" className="w-full py-4 bg-[#6366f1] rounded-xl text-white font-black text-center flex items-center justify-center gap-2 hover:bg-[#4f46e5] transition-colors shadow-lg shadow-indigo-500/20">
                            <ShoppingBag size={20} /> {t('tracking.continue_shopping')}
                        </Link>

                        <button
                            onClick={handleDownloadInvoice}
                            disabled={downloading}
                            className={`w-full py-4 bg-blue-600 dark:bg-blue-500 text-white rounded-xl font-black flex items-center justify-center gap-2 hover:bg-blue-700 transition-all shadow-lg active:scale-[0.98] ${downloading ? 'opacity-70 cursor-wait' : ''}`}
                        >
                            <Download size={20} className={downloading ? 'animate-bounce' : ''} />
                            {downloading ? (language === 'ar' ? 'جاري التحميل...' : 'Downloading...') : (language === 'ar' ? 'حفظ الفاتورة الى معرض الصور' : 'Download Invoice (PDF)')}
                        </button>

                        <Link to="/rate-order" className="w-full py-4 bg-white dark:bg-[#1a1d23] border border-gray-200 dark:border-white/10 rounded-xl text-yellow-500 dark:text-yellow-400 font-bold flex items-center justify-center gap-2 hover:bg-gray-50 dark:hover:bg-white/5 transition-colors shadow-md dark:shadow-none">
                            <Star size={20} fill="currentColor" /> {t('tracking.rate_store')}
                        </Link>
                    </div>

                </div>
            </div>
        </div>
    );
};

export default OrderTracking;
