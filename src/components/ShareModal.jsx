import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Image as ImageIcon, FileText, Link2, Share2 } from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';

const ShareModal = ({ isOpen, onClose, product }) => {
    const { formatPrice } = useCurrency();
    if (!isOpen) return null;

    const productName = product?.name || 'منتج ميلانو';
    const productUrl = window.location.href;
    const productPrice = Number(product?.priceAfterDiscount && product.priceAfterDiscount < product.price
        ? product.priceAfterDiscount
        : product?.price || 0);
    const formattedPrice = formatPrice(productPrice);
    const description = String(product?.description || product?.details || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const shareText = [
        productName,
        description,
        `السعر: ${formattedPrice}`
    ].filter(Boolean).join('\n');
    const sharePayloadText = `${shareText}\n${productUrl}`;

    const copyShareText = async () => {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(sharePayloadText);
            } else {
                const textarea = document.createElement('textarea');
                textarea.value = sharePayloadText;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.select();
                const copied = document.execCommand('copy');
                textarea.remove();
                if (!copied) throw new Error('Copy command failed');
            }
            alert('تم نسخ بيانات المنتج!');
        } catch {
            alert('تعذر نسخ بيانات المنتج.');
        }
    };

    const shareProductImage = async () => {
        if (!product?.mainImage) return;
        try {
            const response = await fetch(product.mainImage, { mode: 'cors' });
            if (!response.ok) throw new Error('Unable to load product image');
            const blob = await response.blob();
            const extension = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
            const file = new File([blob], `${productName.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 48) || 'milano-product'}.${extension}`, { type: blob.type || 'image/jpeg' });
            const shareData = { files: [file], title: productName, text: shareText, url: productUrl };
            if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
                await navigator.share(shareData);
                return;
            }
        } catch (error) {
            if (error?.name === 'AbortError') return;
            console.warn('Product image sharing unavailable:', error);
        }
        window.open(product.mainImage, '_blank', 'noopener,noreferrer');
    };

    const shareOptions = [
        {
            title: "صور المنتج",
            subtitle: `عدد الصور: ${[product?.mainImage, ...(product?.gallery || [])].filter(Boolean).length}`,
            badge: `${[product?.mainImage, ...(product?.gallery || [])].filter(Boolean).length}`,
            icon: <ImageIcon className="w-6 h-6" />,
            onClick: shareProductImage
        },
        {
            title: "مشاركة النص",
            subtitle: "مشاركة وصف المنتج",
            icon: <FileText className="w-6 h-6" />,
            onClick: async () => {
                if (navigator.share) {
                    try {
                        await navigator.share({ title: productName, text: sharePayloadText, url: productUrl });
                    } catch (error) {
                        if (error?.name !== 'AbortError') await copyShareText();
                    }
                } else await copyShareText();
            }
        },
        {
            title: "رابط المنتج",
            subtitle: "مشاركة أو نسخ الرابط",
            icon: <Link2 className="w-6 h-6" />,
            onClick: async () => {
                if (navigator.share) {
                    try {
                        await navigator.share({ title: productName, text: sharePayloadText, url: productUrl });
                    } catch (error) {
                        if (error?.name !== 'AbortError') await copyShareText();
                    }
                } else await copyShareText();
            }
        }
    ];

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
                <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: 20 }}
                    className="w-full max-w-2xl bg-[#1c1c1e] rounded-[28px] overflow-hidden shadow-2xl border border-white/5"
                    dir="rtl"
                >
                    {/* Header */}
                    <div className="relative p-6 pt-8 bg-[#252529]">
                        <button
                            onClick={onClose}
                            className="absolute top-6 left-6 w-10 h-10 bg-white/10 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                        >
                            <X size={20} />
                        </button>

                        <div className="flex items-center justify-center gap-3 mb-2">
                            <h2 className="text-white text-2xl font-black">مشاركة</h2>
                            <div className="w-0 h-0 border-t-[10px] border-t-transparent border-b-[10px] border-b-transparent border-r-[15px] border-r-blue-500"></div>
                        </div>
                        <p className="text-gray-400 text-center font-bold text-sm">اختر طريقة واحدة للمشاركة.</p>
                    </div>

                    {/* Options Grid */}
                    <div className="p-6 md:p-8 grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#1c1c1e]">
                        {shareOptions.map((opt, idx) => (
                            <button
                                key={idx}
                                onClick={opt.onClick}
                                className="flex flex-col items-center justify-center p-6 rounded-[24px] bg-[#252529] border border-white/5 hover:border-blue-500/50 hover:bg-[#2a2a2e] transition-all group"
                            >
                                <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center text-white mb-4 group-hover:scale-110 transition-transform">
                                    {opt.icon}
                                </div>
                                <span className="text-white font-black text-lg mb-1">{opt.title}</span>
                                <div className="flex items-center gap-2">
                                    <span className="text-gray-500 text-xs font-bold">{opt.subtitle}</span>
                                    {opt.badge && (
                                        <span className="bg-blue-600 text-white text-[10px] font-black h-5 w-5 rounded-full flex items-center justify-center">
                                            {opt.badge}
                                        </span>
                                    )}
                                </div>
                            </button>
                        ))}
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
};

export default ShareModal;
