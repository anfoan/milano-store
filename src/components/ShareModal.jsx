import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Link2 } from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';

const ShareModal = ({ isOpen, onClose, product }) => {
    const { activeCurrency } = useCurrency();
    if (!isOpen) return null;

    const productUrl = product?.id
        ? `${window.location.origin}/share/product/${encodeURIComponent(product.id)}?currency=${activeCurrency}&v=6`
        : window.location.href;
    const productName = product?.name || 'منتج ميلانو';

    const writeProductLink = async () => {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(productUrl);
            } else {
                const textarea = document.createElement('textarea');
                textarea.value = productUrl;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.select();
                const copied = document.execCommand('copy');
                textarea.remove();
                if (!copied) throw new Error('Copy command failed');
            }
            return true;
        } catch {
            return false;
        }
    };

    const copyProductLink = async () => {
        if (await writeProductLink()) alert('تم النسخ');
        else alert('تعذر نسخ الرابط.');
    };

    const shareProductLink = async () => {
        if (navigator.share) {
            try {
                await navigator.share({ title: productName, text: productUrl, url: productUrl });
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
            }
        }
        await copyProductLink();
    };

    const shareOptions = [
        {
            title: "رابط المنتج",
            subtitle: "اضغط على رابط المتجر للمشاركة.",
            icon: <Link2 className="w-6 h-6" />,
            onClick: shareProductLink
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
                        <p className="text-gray-400 text-center font-bold text-sm">اضغط على رابط المتجر للمشاركة.</p>
                    </div>

                    {/* Options Grid */}
                    <div className="p-6 md:p-8 flex justify-center bg-[#1c1c1e]">
                        {shareOptions.map((opt, idx) => (
                            <button
                                key={idx}
                                onClick={opt.onClick}
                                className="w-full max-w-sm flex flex-col items-center justify-center p-6 rounded-[24px] bg-[#252529] border border-white/5 hover:border-blue-500/50 hover:bg-[#2a2a2e] transition-all group"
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
