import { useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag } from 'lucide-react';

const ProductCardImageCarousel = ({
    product,
    getImageUrl = (url) => url,
    alt = '',
    className = '',
    imageClassName = 'absolute inset-0 h-full w-full object-cover',
    loading = 'lazy',
    fetchPriority = 'auto',
    decoding = 'async',
    interval = 1000,
    showFallback = false,
}) => {
    const images = useMemo(() => {
        const candidates = [product?.mainImage, ...(product?.gallery || [])].filter(Boolean);
        return candidates.filter((url, index) => candidates.indexOf(url) === index);
    }, [product?.mainImage, product?.gallery]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [isEntering, setIsEntering] = useState(false);
    const [hasError, setHasError] = useState(false);
    const hasMounted = useRef(false);

    useEffect(() => {
        setActiveIndex(0);
        setIsEntering(false);
        setHasError(false);
    }, [product?.id, images.length]);

    useEffect(() => {
        if (!hasMounted.current) {
            hasMounted.current = true;
            return undefined;
        }
        if (images.length < 2) return undefined;

        setIsEntering(true);
        const frame = window.requestAnimationFrame(() => setIsEntering(false));
        return () => window.cancelAnimationFrame(frame);
    }, [activeIndex, images.length]);

    useEffect(() => {
        if (images.length < 2) return undefined;

        const timer = window.setInterval(() => {
            setActiveIndex((current) => (current + 1) % images.length);
        }, interval);

        return () => window.clearInterval(timer);
    }, [images.length, interval]);

    useEffect(() => {
        if (images.length < 2) return;
        const nextImage = new Image();
        nextImage.src = getImageUrl(images[(activeIndex + 1) % images.length]);
    }, [activeIndex, getImageUrl, images]);

    if (images.length === 0) return null;

    if (hasError && showFallback) {
        return <div className="flex h-full w-full items-center justify-center rounded-lg bg-gray-100 text-gray-400"><ShoppingBag size={24} /></div>;
    }

    const activeImage = getImageUrl(images[activeIndex]);
    const hasMultipleImages = images.length > 1;

    return (
        <div className="absolute inset-0">
            <img
                key={`${activeImage}-${activeIndex}`}
                src={activeImage}
                alt={alt}
                className={`${imageClassName} transition-transform duration-500 ease-out ${className}`}
                style={hasMultipleImages ? { transform: `translateX(${isEntering ? '100%' : '0'})` } : undefined}
                draggable="false"
                loading={loading}
                fetchPriority={fetchPriority}
                decoding={decoding}
                onError={() => setHasError(true)}
            />
            {hasMultipleImages && (
                <div className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/15 px-1.5 py-1" aria-label="صور المنتج">
                    {images.map((image, index) => (
                        <span
                            key={`${image}-${index}`}
                            className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${index === activeIndex ? 'bg-[#ce2b37]' : 'bg-gray-300/90'}`}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

export default ProductCardImageCarousel;
