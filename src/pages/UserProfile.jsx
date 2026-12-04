import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ArrowRight, Check, Clock3, Copy, Download, FileText, MapPin, Package, Printer, Search, Truck, X } from 'lucide-react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import { db } from '../lib/firebase';
import { useLanguage } from '../context/LanguageContext';
import { useCurrency } from '../context/CurrencyContext';
import { getCustomerWalletId } from '../lib/wallet';
import { useSettings } from '../hooks/useSettings';
import InvoiceTemplate from '../components/InvoiceTemplate';
import { formatOrderId } from '../lib/orderUtils';

import { getCustomerStorage } from '../lib/customerStorage';
const toMillis = (value) => {
    if (!value) return 0;
    if (typeof value?.toMillis === 'function') return value.toMillis();
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    if (value?.seconds) return value.seconds * 1000;
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
};

const UserProfile = () => {
    const { direction, language } = useLanguage();
    const en = language === 'en';
    const { formatPrice } = useCurrency();
    const { generalSettings } = useSettings();
    const navigate = useNavigate();
    const [orders, setOrders] = useState([]);
    const [queryText, setQueryText] = useState('');
    const [copied, setCopied] = useState('');
    const [printOrder, setPrintOrder] = useState(null);
    const [invoiceRevealPhase, setInvoiceRevealPhase] = useState('idle');
    const [downloadingInvoice, setDownloadingInvoice] = useState(false);
    const [savingInvoiceImage, setSavingInvoiceImage] = useState(false);
    const [preparingInvoiceImage, setPreparingInvoiceImage] = useState(false);
    const preparedInvoiceImageRef = useRef(null);
    const invoiceImageGenerationRef = useRef(0);
    const mobileInvoicePreview = useMemo(() => typeof navigator !== 'undefined' && (
        /Android|iPad|iPhone|iPod/i.test(navigator.userAgent) ||
        navigator.userAgentData?.platform === 'Android' ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    ), []);
    const mobileInvoiceOverlayRef = useRef(null);
    const mobileInvoiceStageRef = useRef(null);

    // Measure only the phone/tablet presentation scale; the captured invoice remains 794px wide.
    useLayoutEffect(() => {
        if (!printOrder || !mobileInvoicePreview) return undefined;
        const overlay = mobileInvoiceOverlayRef.current;
        const stage = mobileInvoiceStageRef.current;
        if (!overlay || !stage) return undefined;
        let disposed = false;
        const fit = () => {
            if (disposed) return;
            const style = window.getComputedStyle(overlay);
            const width = overlay.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const height = overlay.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            const widthScale = Math.min(1, width / 794);
            const page = overlay.querySelector('.invoice-preview-page');
            const currentScale = parseFloat(style.getPropertyValue('--mobile-invoice-scale')) || 1;
            const pageHeight = page ? page.getBoundingClientRect().height / currentScale : 0;
            const heightScale = pageHeight > 0 ? height / pageHeight : widthScale;
            // Fit ordinary invoices in landscape; long invoices scroll instead of becoming unreadable.
            const scale = heightScale >= Math.min(widthScale, .65) ? Math.min(widthScale, heightScale) : widthScale;
            if (scale <= 0) return;
            overlay.style.setProperty('--mobile-invoice-scale', String(scale));
            overlay.style.setProperty('--mobile-invoice-grid', `${1 / scale}px`);
        };
        fit();
        document.fonts?.ready.then(fit);
        const observer = new ResizeObserver(fit);
        observer.observe(overlay);
        return () => { disposed = true; observer.disconnect(); };
    }, [printOrder, mobileInvoicePreview]);

    useEffect(() => {
        if (!printOrder) {
            setInvoiceRevealPhase('idle');
            return undefined;
        }
        setInvoiceRevealPhase('launching');
        const touchDevice = window.innerWidth <= 1024;
        const mobileDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 200 : 3800;
        const revealTimer = window.setTimeout(() => setInvoiceRevealPhase('shown'), mobileInvoicePreview ? mobileDuration : (touchDevice ? 2400 : 1800));
        return () => {
            window.clearTimeout(revealTimer);
        };
    }, [printOrder, mobileInvoicePreview]);

    const openInvoicePreview = (order) => {
        setInvoiceRevealPhase('launching');
        if (mobileInvoicePreview) setPreparingInvoiceImage(true);
        setPrintOrder(order);
    };

    const closeInvoicePreview = () => {
        if (mobileInvoicePreview) {
            invoiceImageGenerationRef.current += 1;
            preparedInvoiceImageRef.current = null;
        }
        setPrintOrder(null);
    };

    useEffect(() => {
        const walletId = getCustomerWalletId();
        let savedOrders = [];
        try {
            const stored = JSON.parse(getCustomerStorage().getItem('myOrders') || '[]');
            savedOrders = Array.isArray(stored)
                ? stored.filter(order => Boolean(walletId) && order?.customerWalletId === walletId)
                : [];
        } catch {
            savedOrders = [];
        }

        const orderKey = order => String(order?.orderId || order?.sourceOrderId || order?.id || '');
        const sortOrders = list => [...list].sort((a, b) => toMillis(b.createdAt || b.timestamp || b.date) - toMillis(a.createdAt || a.timestamp || a.date));
        const mergeOrders = remoteOrders => {
            const merged = new Map();
            savedOrders.forEach(order => {
                const key = orderKey(order);
                if (key) merged.set(key, order);
            });
            remoteOrders.forEach(order => {
                const key = orderKey(order);
                if (key) merged.set(key, { ...(merged.get(key) || {}), ...order });
            });
            return sortOrders([...merged.values()].filter(order => !order?.deleted));
        };

        setOrders(sortOrders(savedOrders));
        if (!walletId) return undefined;

        // Orders are permanently mirrored under the customer phone/device wallet.
        // The list is never removed locally by the storefront; only an administrator
        // deleting the original invoice removes its durable record.
        const historyQuery = query(
            collection(db, 'customer_wallets', walletId, 'orders'),
            orderBy('createdAt', 'desc')
        );
        const unsubscribe = onSnapshot(historyQuery, snapshot => {
            const remoteOrders = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
            const merged = mergeOrders(remoteOrders);
            setOrders(merged);
            try {
                getCustomerStorage().setItem('myOrders', JSON.stringify(merged.map(order => ({
                    ...order,
                    createdAt: typeof order.createdAt?.toDate === 'function' ? order.createdAt.toDate().toISOString() : order.createdAt,
                    updatedAt: typeof order.updatedAt?.toDate === 'function' ? order.updatedAt.toDate().toISOString() : order.updatedAt,
                }))));
            } catch (error) {
                console.warn('Unable to cache customer order history:', error);
            }
        }, error => {
            // Keep already cached invoices visible during a network interruption.
            console.error('Customer order history listener:', error);
        });

        return () => unsubscribe();
    }, []);

    const filteredOrders = useMemo(() => {
        const needle = queryText.trim().toLowerCase();
        if (!needle) return orders;
        return orders.filter(order => [order.orderId, order.formData?.name, order.formData?.phone].some(value => String(value || '').toLowerCase().includes(needle)));
    }, [orders, queryText]);

    const statusKey = (status) => {
        const value = String(status || 'new').toLowerCase();
        if (value.includes('complete') || value.includes('مكتمل') || value.includes('تم التوصيل')) return 'completed';
        if (value.includes('ship') || value.includes('توصيل') || value.includes('delivery')) return 'shipping';
        if (value.includes('process') || value.includes('تجهيز')) return 'processing';
        return 'new';
    };
    const statusMeta = (status) => ({
        new: { label: en ? 'Under review' : 'قيد المراجعة', pill: 'border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-400/45 dark:bg-orange-400/15 dark:text-orange-200' },
        processing: { label: en ? 'Preparing' : 'قيد التجهيز', pill: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-400/45 dark:bg-violet-400/15 dark:text-violet-200' },
        shipping: { label: en ? 'Shipping' : 'قيد التوصيل', pill: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-400/45 dark:bg-blue-400/15 dark:text-blue-200' },
        completed: { label: en ? 'Completed' : 'مكتمل', pill: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-400/45 dark:bg-emerald-400/15 dark:text-emerald-200' }
    }[statusKey(status)]);
    const dateLabelEnglish = (order) => {
        const value = order.createdAt || order.timestamp || order.date;
        const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value || Date.now());
        if (Number.isNaN(date.getTime())) return order.date || '---';
        const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date);
        const getPart = type => parts.find(part => part.type === type)?.value || '';
        const hour24 = Number(getPart('hour'));
        const hour12 = String(hour24 % 12 || 12).padStart(2, '0');
        return `${getPart('day')}/${getPart('month')}/${getPart('year')} ${hour12}:${getPart('minute')} ${en ? (hour24 < 12 ? 'AM' : 'PM') : (hour24 < 12 ? 'ص' : 'م')}`;
    };
    const datePartsEnglish = (order) => {
        const [date = '---', time = '', period = ''] = dateLabelEnglish(order).split(' ');
        return { date, time: `${time} ${period}`.trim() };
    };
    const copyTracking = async (orderId) => {
        const cleanOrderId = formatOrderId(orderId);
        await navigator.clipboard?.writeText(cleanOrderId);
        setCopied(cleanOrderId);
        setTimeout(() => setCopied(''), 1600);
    };

    const prepareMobileInvoiceImage = async () => {
        const element = document.querySelector('[data-customer-invoice-preview] .invoice-preview-page');
        if (!element) throw new Error('Invoice preview is unavailable');
        await document.fonts.ready;
        await Promise.all(Array.from(element.querySelectorAll('img')).map(image => image.decode?.().catch(() => {})));
        const canvas = await html2canvas(element, {
            scale: 2,
            width: 794,
            useCORS: true,
            allowTaint: false,
            backgroundColor: '#ffffff',
            logging: false,
            scrollX: 0,
            scrollY: 0,
            windowWidth: window.innerWidth,
            windowHeight: window.innerHeight,
            onclone: (clonedDocument, page) => {
                const set = (node, property, value) => node.style.setProperty(property, value, 'important');
                // Undo screen scaling only inside the capture clone, never on the visible invoice.
                for (let node = page; node; node = node.parentElement) {
                    Object.entries({ zoom: '1', transform: 'none', animation: 'none', transition: 'none', opacity: '1', overflow: 'visible', 'max-height': 'none' }).forEach(([property, value]) => set(node, property, value));
                }
                const overlay = page.closest('.invoice-print-overlay');
                const preview = page.closest('[data-customer-invoice-preview]');
                const stage = page.closest('.invoice-mobile-stage');
                const container = page.closest('.print-container');
                [overlay, stage, preview, container, page].filter(Boolean).forEach(node => {
                    set(node, 'width', '794px');
                    set(node, 'max-width', '794px');
                });
                if (overlay) {
                    Object.entries({ '--mobile-invoice-scale': '1', '--mobile-invoice-grid': '1px', position: 'absolute', inset: 'auto', left: '0', top: '0', padding: '0', height: 'auto' }).forEach(([property, value]) => set(overlay, property, value));
                }
                set(page, 'height', 'auto');
                set(page, 'min-height', '0');
                set(page, 'margin', '0');
                // Give the captured Arabic header glyphs a complete line box.
                page.querySelectorAll('.invoice-items-table th').forEach(cell => set(cell, 'line-height', '1.4'));
                page.querySelectorAll('.invoice-table-header-label').forEach(label => {
                    set(label, 'line-height', '1.4');
                    set(label, 'vertical-align', 'middle');
                });
                page.querySelectorAll('[data-invoice-product-title]').forEach(title => {
                    Object.entries({ 'white-space': 'normal', 'overflow-wrap': 'anywhere', 'min-width': '0', flex: '1 1 0%' }).forEach(([property, value]) => set(title, property, value));
                });
            },
        });
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png', 1));
        if (!blob) throw new Error('Invoice image could not be created');
        return new File([blob], `Milano-Invoice-${String(printOrder?.orderId || printOrder?.id || 'Order').replace('#', '')}.png`, { type: 'image/png' });
    };

    useEffect(() => {
        preparedInvoiceImageRef.current = null;
        invoiceImageGenerationRef.current += 1;
        if (!printOrder || !mobileInvoicePreview || invoiceRevealPhase !== 'shown') return undefined;
        let disposed = false;
        const generation = invoiceImageGenerationRef.current;
        setPreparingInvoiceImage(true);
        // Prepare before the tap so native sharing retains its required user gesture.
        prepareMobileInvoiceImage().then(file => {
            if (!disposed && generation === invoiceImageGenerationRef.current) preparedInvoiceImageRef.current = { order: printOrder, file };
        }).catch(error => {
            if (!disposed) console.warn('Invoice image preparation failed:', error);
        }).finally(() => {
            if (!disposed && generation === invoiceImageGenerationRef.current) setPreparingInvoiceImage(false);
        });
        return () => { disposed = true; preparedInvoiceImageRef.current = null; invoiceImageGenerationRef.current += 1; };
    }, [printOrder, mobileInvoicePreview, invoiceRevealPhase, language, generalSettings]);

    const saveMobileInvoiceImage = async () => {
        if (savingInvoiceImage || preparingInvoiceImage) return;
        setSavingInvoiceImage(true);
        const generation = invoiceImageGenerationRef.current;
        try {
            let file = preparedInvoiceImageRef.current?.order === printOrder ? preparedInvoiceImageRef.current.file : null;
            if (!file) {
                file = await prepareMobileInvoiceImage();
                if (generation !== invoiceImageGenerationRef.current) return;
                preparedInvoiceImageRef.current = { order: printOrder, file };
                alert(en ? 'The image is ready. Tap Save to Photos again.' : 'تم تجهيز الصورة. اضغط حفظ إلى معرض الصور مرة أخرى.');
                return;
            }
            if (navigator.share && navigator.canShare?.({ files: [file] })) {
                try {
                    await navigator.share({ files: [file], title: en ? 'Invoice preview' : 'معاينة الفاتورة' });
                    return;
                } catch (error) {
                    if (error?.name === 'AbortError' || generation !== invoiceImageGenerationRef.current) return;
                    // Unsupported or rejected sharing falls back to the same complete PNG.
                }
            }
            const url = URL.createObjectURL(file);
            const link = document.createElement('a');
            link.href = url;
            link.download = file.name;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (error) {
            if (generation !== invoiceImageGenerationRef.current) return;
            console.error('Invoice image save failed:', error);
            alert(en ? 'Unable to save the invoice image. Please try again.' : 'تعذّر حفظ صورة الفاتورة، يرجى المحاولة مرة أخرى.');
        } finally {
            setSavingInvoiceImage(false);
        }
    };

    const saveInvoiceImage = async () => {
        if (mobileInvoicePreview) return saveMobileInvoiceImage();
        if (savingInvoiceImage) return;
        const element = document.querySelector('[data-customer-invoice-preview] .invoice-preview-page');
        if (!element) return;
        setSavingInvoiceImage(true);
        try {
            await document.fonts.ready;
            const canvas = await html2canvas(element, {
                scale: Math.min(2, window.devicePixelRatio || 1.5),
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#ffffff',
                logging: false,
                onclone: clonedDocument => {
                    const clonedPage = clonedDocument.querySelector('.invoice-preview-page');
                    if (clonedPage) {
                        clonedPage.style.width = '794px';
                        clonedPage.style.maxWidth = '794px';
                        clonedPage.style.margin = '0 auto';
                        clonedPage.style.minHeight = '0';
                        clonedPage.style.height = 'auto';
                    }
                },
            });
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png', 1));
            if (!blob) throw new Error('Invoice image could not be created');
            const fileName = `Milano-Invoice-${String(printOrder?.orderId || printOrder?.id || 'Order').replace('#', '')}.png`;
            const file = new File([blob], fileName, { type: 'image/png' });
            if (navigator.canShare?.({ files: [file] }) && navigator.share) {
                await navigator.share({ files: [file], title: en ? 'Invoice preview' : 'معاينة الفاتورة' });
            } else {
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = fileName;
                link.click();
                URL.revokeObjectURL(url);
            }
        } catch (error) {
            if (error?.name !== 'AbortError') console.error('Invoice image save failed:', error);
        } finally {
            setSavingInvoiceImage(false);
        }
    };

    const downloadInvoicePdf = async () => {
        if (downloadingInvoice) return;
        const element = document.querySelector('[data-customer-invoice-preview] .invoice-preview-page');
        if (!element) return;
        setDownloadingInvoice(true);
        const parent = element.parentElement;
        const original = {
            display: parent.style.display,
            position: parent.style.position,
            visibility: parent.style.visibility,
            top: parent.style.top,
            left: parent.style.left,
            zIndex: parent.style.zIndex,
            pointerEvents: parent.style.pointerEvents,
        };
        try {
            await document.fonts.ready;
            parent.style.display = 'block';
            parent.style.position = 'fixed';
            parent.style.visibility = 'visible';
            parent.style.top = '0';
            parent.style.left = '0';
            parent.style.zIndex = '-9999';
            parent.style.pointerEvents = 'none';
            const canvas = await html2canvas(element, {
                scale: 2.5,
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#ffffff',
                logging: false,
                windowWidth: 1200,
                windowHeight: 1600,
                onclone: clonedDocument => {
                    const clonedPage = clonedDocument.querySelector('.invoice-preview-page');
                    if (clonedPage) {
                        clonedPage.style.width = '794px';
                        clonedPage.style.maxWidth = '794px';
                        clonedPage.style.margin = '0 auto';
                        clonedPage.style.minHeight = '0';
                        clonedPage.style.height = 'auto';
                    }
                    const customerCard = clonedDocument.querySelector('[data-invoice-customer-card]');
                    if (customerCard) {
                        customerCard.style.fontSize = '16px';
                        customerCard.style.lineHeight = '1.4';
                        customerCard.querySelector('h3')?.style.setProperty('font-size', '20px', 'important');
                        customerCard.querySelectorAll('span').forEach(span => {
                            span.style.setProperty('font-size', span.classList.contains('text-gray-500') ? '13px' : '16px', 'important');
                            span.style.setProperty('line-height', '1.4', 'important');
                            span.style.setProperty('white-space', 'normal', 'important');
                            span.style.setProperty('overflow', 'visible', 'important');
                        });
                    }
                    if (window.innerWidth >= 1025) {
                        const table = clonedDocument.querySelector('.invoice-preview-page table');
                        if (table) {
                            table.querySelectorAll('th, td').forEach(cell => {
                                cell.style.setProperty('vertical-align', 'middle', 'important');
                                cell.style.setProperty('line-height', '1.25', 'important');
                                // Keep the cell height and borders fixed while lifting its content 2px.
                                cell.style.setProperty('padding-top', '6px', 'important');
                                cell.style.setProperty('padding-bottom', '10px', 'important');
                            });
                            table.querySelectorAll('th').forEach(cell => {
                                cell.style.setProperty('text-align', 'center', 'important');
                                cell.style.setProperty('height', '42px', 'important');
                            });
                            table.querySelectorAll('tbody td').forEach(cell => {
                                cell.style.setProperty('text-align', 'center', 'important');
                                cell.style.setProperty('height', '58px', 'important');
                            });
                            const productCell = table.querySelector('tbody td:first-child');
                            const productContent = productCell?.firstElementChild;
                            if (productContent) {
                                productContent.style.setProperty('align-items', 'center', 'important');
                                productContent.style.setProperty('justify-content', 'flex-start', 'important');
                                productContent.style.setProperty('height', '100%', 'important');
                            }
                        }
                    }
                },
            });
            const pdf = new jsPDF('p', 'mm', 'a4');
            const desktopPdf = window.innerWidth >= 1025;
            if (desktopPdf) {
                pdf.setDisplayMode(0.5, 'continuous', 'UseThumbs');
            }
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const imageHeight = (canvas.height * pageWidth) / canvas.width;
            const verticalMargin = desktopPdf ? 8 : 4;
            const scale = Math.min(1, (pageHeight - (verticalMargin * 2)) / imageHeight);
            const width = pageWidth * scale;
            const height = imageHeight * scale;
            pdf.addImage(canvas.toDataURL('image/png', 1), 'PNG', (pageWidth - width) / 2, verticalMargin, width, height, '', 'FAST');
            pdf.save(`Milano-Invoice-${String(printOrder?.orderId || printOrder?.id || 'Order').replace('#', '')}.pdf`);
        } catch (error) {
            console.error('Invoice PDF download failed:', error);
            alert('حدث خطأ أثناء تنزيل الفاتورة، يرجى المحاولة مرة أخرى.');
        } finally {
            Object.entries(original).forEach(([key, value]) => { parent.style[key] = value; });
            setDownloadingInvoice(false);
        }
    };

    const timeline = [
        { key: 'new', label: en ? 'Under review' : 'قيد المراجعة', Icon: Clock3, tone: 'border-orange-400 bg-orange-100 text-orange-600 dark:bg-orange-400/15 dark:text-orange-300' },
        { key: 'processing', label: en ? 'Preparing' : 'قيد التجهيز', Icon: Package, tone: 'border-violet-400 bg-violet-100 text-violet-600 dark:bg-violet-400/15 dark:text-violet-300' },
        { key: 'shipping', label: en ? 'Shipping' : 'قيد التوصيل', Icon: Truck, tone: 'border-blue-400 bg-blue-100 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300' },
        { key: 'completed', label: en ? 'Completed' : 'مكتمل', Icon: MapPin, tone: 'border-emerald-400 bg-emerald-100 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300' }
    ];

    const saveInvoiceButton = <button type="button" onClick={saveInvoiceImage} disabled={savingInvoiceImage || (mobileInvoicePreview && (preparingInvoiceImage || invoiceRevealPhase !== 'shown'))} className="invoice-gallery-save-button fixed left-3 top-3 z-[110] inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[10px] font-black text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"><Download size={14}/>{savingInvoiceImage ? (en ? 'Saving...' : 'جاري الحفظ...') : mobileInvoicePreview && preparingInvoiceImage ? (en ? 'Preparing...' : 'جاري التجهيز...') : (en ? 'Save to Photos' : 'حفظ إلى معرض الصور')}</button>;
    const invoiceContent = printOrder && <>
                <div className="invoice-reveal-bar"><button type="button" onClick={closeInvoicePreview} aria-label={en ? 'Back' : 'رجوع'} className="invoice-mobile-close-button">{mobileInvoicePreview ? <ArrowRight size={24} strokeWidth={3} /> : <><ArrowRight size={16} strokeWidth={3} /><span>{en ? 'Back' : 'رجوع'}</span></>}</button>{mobileInvoicePreview && saveInvoiceButton}</div>
                <div className="invoice-reveal-flight" aria-hidden="true" onAnimationEnd={mobileInvoicePreview ? event => { if (event.animationName === 'invoice-mobile-plane-rise') setInvoiceRevealPhase('shown'); } : undefined}><span className="invoice-reveal-smoke smoke-one" /><span className="invoice-reveal-smoke smoke-two" /><span className="invoice-reveal-smoke smoke-three" /><span className="invoice-reveal-plane">✈</span></div>
                <div data-customer-invoice-preview className="customer-orders-invoice-preview invoice-reveal-invoice mx-auto min-h-full w-full max-w-4xl"><InvoiceTemplate customerOrdersPreview orders={[printOrder]} lang={language} generalSettings={generalSettings} onClose={closeInvoicePreview} onDownload={downloadInvoicePdf} /></div>
    </>;
    const invoiceOverlay = printOrder && <div ref={mobileInvoiceOverlayRef} dir={direction} className={`invoice-print-overlay invoice-reveal-overlay${mobileInvoicePreview ? ' invoice-mobile-preview' : ''} phase-${invoiceRevealPhase} fixed inset-0 z-[100] overflow-y-auto bg-slate-100 p-4 sm:p-6 md:p-8 dark:bg-[#0d1017]`}>
        {!mobileInvoicePreview && saveInvoiceButton}
        {mobileInvoicePreview ? <div ref={mobileInvoiceStageRef} className="invoice-mobile-stage">{invoiceContent}</div> : invoiceContent}
    </div>;

    return (
        <div className="min-h-screen bg-[#f6f7f8] px-3 py-5 font-['Cairo'] text-slate-900 dark:bg-[#0d1017] dark:text-white md:px-5" dir={direction}>
            {mobileInvoicePreview && invoiceOverlay ? createPortal(invoiceOverlay, document.body) : invoiceOverlay}
            <main className={`${printOrder ? 'max-lg:hidden' : ''} invoice-orders-page mx-auto w-full max-w-2xl rounded-[26px] border border-slate-200 bg-white shadow-xl dark:border-white/10 dark:bg-[#171b26]`}>
                <header className="relative flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 dark:border-white/10 md:px-6"><button onClick={() => navigate(-1)} className="absolute left-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white shadow-md transition-colors hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700"><X size={18}/></button><div dir="ltr" className="flex w-full items-start justify-between gap-3 pl-12"><div dir="rtl" className="flex-1 pt-0.5 text-right"><h1 className="text-base font-black md:text-lg">{en ? 'Your Orders and Previous Invoices' : 'طلباتك وفواتيرك السابقة'}</h1><p className="text-[10px] font-bold text-slate-400"><span className="block">{en ? 'View your invoice details to track shipments.' : 'استعرض تفاصيل فواتيرك لتتبع شحناتك.'}</span><span className="block">{en ? 'Earn rewards when your orders are completed.' : 'واربح مكافآت عند اكتمال طلباتك.'}</span><span className="block">{en ? 'Your invoices appear after signing in.' : 'لن تظهر فواتيرك الجديدة والسابقة إلا عند تسجيل الدخول.'}</span></p></div><div dir="rtl" className="flex shrink-0 flex-col items-center gap-0.5 text-center"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-500 shadow-sm dark:bg-emerald-400/15"><Package size={18}/></div><div className="rounded-lg bg-violet-100 px-2.5 py-1 text-[10px] font-black text-violet-700 dark:bg-violet-400/15 dark:text-violet-200">{orders.length} {en ? 'Invoices' : 'فواتير'}</div>{orders[0] && <><span dir="ltr" className="font-mono text-[9px] font-black leading-3 text-slate-500 dark:text-slate-300">{datePartsEnglish(orders[0]).date}</span><span dir="ltr" className="font-mono text-[9px] font-black leading-3 text-slate-500 dark:text-slate-300">{datePartsEnglish(orders[0]).time}</span></>}</div></div></header>
                <div className="border-b border-slate-100 px-4 py-3 dark:border-white/10 md:px-6"><div className="relative"><Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={queryText} onChange={event => setQueryText(event.target.value)} placeholder={en ? "Search invoice by order or phone number." : "ابحث عن الفاتورة : برقم الطلب أو برقم الهاتف."} className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 text-right text-[10px] max-[1024px]:text-[9px] orders-search-input font-bold outline-none focus:border-emerald-400 dark:border-white/10 dark:bg-white/5"/></div></div>
                <section className="max-h-[72vh] space-y-3 overflow-y-auto p-3 md:p-5">{filteredOrders.length === 0 ? <div className="py-14 text-center text-sm font-bold text-slate-400">{en ? 'No matching invoices on this device. Please sign in with your phone number and wallet password.' : 'لا توجد فواتير مطابقة على هذا الجهاز يرجى تسجيل رقم هاتفك وكلمة المرور داخل المحفظة.'}</div> : filteredOrders.map(order => {
                    const status = statusKey(order.status); const meta = statusMeta(order.status); const step = timeline.findIndex(item => item.key === status); const reward = Number(order.walletRewardAmount || order.rewardAmount || 0); const hasReward = status === 'completed' && (order.walletRewardGranted || reward > 0); const itemCurrencyLabel = order.currency === 'SAR' ? (en ? 'SAR' : 'ريال سعودي') : (en ? 'YER' : 'ريال يمني');
                    return <article key={formatOrderId(order.orderId || order.id)} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#111722]">
                        <div dir="ltr" className="relative flex min-h-[58px] items-start justify-between border-b border-slate-100 px-3 py-2.5 dark:border-white/10"><div dir="rtl" className="flex items-center gap-2"><button type="button" onClick={() => openInvoicePreview(order)} className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] font-black text-slate-600 hover:border-emerald-300 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"><Printer size={13}/> {en ? 'Print' : 'طباعة'}</button><span className={`rounded-lg border px-2 py-1 text-[10px] font-black ${meta.pill}`}>الحالة: {meta.label}</span></div><div dir="rtl" className="absolute right-3 top-2.5 flex flex-col items-end gap-0.5 text-right"><div className="flex items-center gap-1.5"><FileText size={16} className="text-blue-500"/><span className="font-sans text-[13px] font-black text-slate-800 dark:text-white">رقم الطلب: <b dir="ltr" className="relative right-1 mr-0 inline-block font-mono text-[12px] font-black tracking-wide">{formatOrderId(order.orderId || order.id)}</b></span></div></div></div>
                        <div dir="rtl" className="grid grid-cols-3 gap-x-4 gap-y-2 border-b border-slate-100 px-3 py-3 text-right text-[9px] dark:border-white/10"><div><p className="text-slate-400">{en ? 'Customer name' : 'اسم العميل'}</p><p className="mt-0.5 font-black">{order.formData?.name || '---'}</p></div><div><p className="text-slate-400">{en ? 'Phone number' : 'رقم الهاتف'}</p><p dir="ltr" className="mt-0.5 font-mono font-black">{order.formData?.phone || '---'}</p></div><div><p className="text-slate-400">{en ? 'City and delivery:' : 'المدينة والتوصيل:'}</p><p className="mt-0.5 font-black">{order.formData?.city || '---'}{order.formData?.address ? ` - ${order.formData.address}` : ''}</p></div><div><p className="text-slate-400">{en ? 'Payment method' : 'طريقة الدفع'}</p><p className="mt-0.5 font-black">{order.paymentMethod === 'whatsapp' ? (en ? 'WhatsApp payment' : 'الدفع عبر واتساب') : (en ? 'Cash on delivery' : 'الدفع عند الاستلام / كاش')}</p></div><div><p className="text-slate-400">{en ? 'Delivery:' : 'التوصيل:'}</p><p className="mt-0.5 font-black text-slate-600 dark:text-slate-300">{formatPrice(order.deliveryCost || order.deliveryFee || 0, order.currency || 'YER')}</p></div><div><p className="text-slate-400">{en ? 'Invoice total' : 'إجمالي الفاتورة'}</p><p className="mt-0.5 font-black text-emerald-600 dark:text-emerald-300">{formatPrice(order.total || 0, order.currency || 'YER')}</p></div></div>
                        <div className="divide-y divide-slate-100 border-y border-slate-100 px-3 dark:divide-white/5 dark:border-white/10">{(order.cartItems || []).map((item, index) => <div key={`${item.id || item.title}-${index}`} className="flex w-full items-center justify-between gap-3 py-2" dir="rtl"><div dir="rtl" className="flex flex-1 items-center justify-start gap-2 text-right">{item.image && <img src={item.image} className="h-8 w-8 shrink-0 rounded-md object-cover" onError={event => { event.currentTarget.style.display = 'none'; }}/>}<div className="text-right"><p className="text-[10px] font-black">{item.title}</p><p className="text-[8px] font-bold text-slate-400">{item.size ? `مقاس ${String(item.size).replace(/مقاس|المقاس|Size|size/g, '').trim()} : ` : ''}الكمية: {item.quantity || 1}</p></div></div><span dir="rtl" className="flex shrink-0 items-center gap-1 text-[11px] font-black text-emerald-600 dark:text-emerald-300"><span>{formatPrice(Number(item.price || 0) * Number(item.quantity || 1), order.currency || 'YER').split(' ')[0]}</span><span>{itemCurrencyLabel}</span></span></div>)}</div>
                        <div className="mx-3 mt-3 flex items-center justify-between rounded-xl border border-violet-200 bg-violet-50/80 px-3 py-2 dark:border-violet-400/30 dark:bg-violet-400/10"><div className="text-right"><p className="text-[8px] font-bold text-violet-500">{en ? 'Invoice tracking number' : 'رقم التتبع الخاص بالفاتورة'}</p><p dir="ltr" className="font-mono text-[11px] font-black text-violet-700 dark:text-violet-200">{formatOrderId(order.orderId || '---')}</p></div><button onClick={() => copyTracking(order.orderId || '')} className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[9px] font-black text-violet-700 shadow-sm dark:bg-white/10 dark:text-violet-200"><Copy size={12}/>{copied === formatOrderId(order.orderId) ? (en ? 'Copied' : 'تم النسخ') : (en ? 'Copy tracking number' : 'نسخ رقم التتبع')}</button></div>
                        <div className="relative mx-3 my-4 flex items-start justify-between gap-1"><div className="absolute top-3 right-5 left-5 h-[3px] rounded-full" style={{ background: 'linear-gradient(to right, rgba(34,197,94,0.5) 0%, rgba(34,197,94,0.5) 37.5%, rgba(59,130,246,0.5) 37.5%, rgba(59,130,246,0.5) 62.5%, rgba(139,92,246,0.5) 62.5%, rgba(139,92,246,0.5) 87.5%, rgba(249,115,22,0.5) 87.5%, rgba(249,115,22,0.5) 100%)' }}/><div className="absolute top-3 right-5 h-[3px] rounded-full bg-transparent" style={{ width: `${Math.max(0, step) / 3 * 100}%` }}/>{timeline.map((item, index) => <div key={item.key} className="relative z-10 flex w-1/4 flex-col items-center gap-1 text-center"><div className={`flex h-6 w-6 items-center justify-center rounded-full border ${index <= step ? item.tone : 'border-slate-200 bg-white text-slate-300 dark:border-white/10 dark:bg-[#171b26]'}`}>{item.key === 'completed' && status === 'completed' ? <Check size={12}/> : <item.Icon size={12} className={item.key === 'shipping' ? 'scale-x-[-1]' : ''}/>}</div><span className={`text-[8px] font-black ${index <= step ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'}`}>{item.label}</span></div>)}</div>
                        {hasReward && <div dir="rtl" className="mx-3 mb-3 flex w-auto items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-center text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-400/10 dark:text-emerald-200"><span className="block w-full text-[10px] font-black text-center">{en ? 'Reward for this invoice was deposited into your wallet' : 'تم إيداع مكافأة هذه الفاتورة إلى محفظتك'}</span></div>}
                    </article>;
                })}</section>
                <footer className="border-t border-slate-100 px-4 py-3 dark:border-white/10"><button onClick={() => navigate(-1)} className="rounded-lg bg-slate-100 px-4 py-2 text-[10px] font-black text-slate-600 dark:bg-white/10 dark:text-slate-200">{en ? 'Close' : 'إغلاق'}</button></footer>
            </main>
        </div>
    );
};

export default UserProfile;
