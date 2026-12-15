import { useEffect, useMemo, useState } from 'react';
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
    interval = 4000,
    showFallback = false,
}) => {
    const images = useMemo(() => {
        const candidates = [product?.mainImage, ...(product?.gallery || [])].filter(Boolean);
        return candidates.filter((url, index) => candidates.indexOf(url) === index);
    }, [product?.mainImage, product?.gallery]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [isTransitioning, setIsTransitioning] = useState(false);
    const [hasError, setHasError] = useState(false);

    useEffect(() => {
        setActiveIndex(0);
        setIsTransitioning(false);
        setHasError(false);
    }, [product?.id, images.length]);

    useEffect(() => {
        if (images.length < 2) return undefined;

        let finishTimer;
        const timer = window.setInterval(() => {
            setIsTransitioning(true);
            finishTimer = window.setTimeout(() => {
                setActiveIndex((current) => (current + 1) % images.length);
                setIsTransitioning(false);
            }, 550);
        }, interval);

        return () => {
            window.clearInterval(timer);
            window.clearTimeout(finishTimer);
        };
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

    const hasMultipleImages = images.length > 1;
    const activeImage = getImageUrl(images[activeIndex]);
    const nextImage = hasMultipleImages ? getImageUrl(images[(activeIndex + 1) % images.length]) : activeImage;
    const transitionClass = isTransitioning ? 'transition-transform duration-500 ease-in-out' : 'transition-none';
    const imageBottom = hasMultipleImages ? '24px' : '0';
    const imageHeight = hasMultipleImages ? 'calc(100% - 24px)' : '100%';

    return (
        <div className="absolute inset-0 overflow-hidden">
            <img
                src={activeImage}
                alt={alt}
                className={`${imageClassName} ${transitionClass} ${className}`}
                style={{ bottom: imageBottom, height: imageHeight, transform: isTransitioning ? 'translateX(-100%)' : 'translateX(0)' }}
                draggable="false"
                loading={loading}
                fetchPriority={fetchPriority}
                decoding={decoding}
                onError={() => setHasError(true)}
            />
            {hasMultipleImages && (
                <img
                    src={nextImage}
                    alt=""
                    aria-hidden="true"
                    className={`${imageClassName} ${transitionClass} ${className}`}
                    style={{ bottom: imageBottom, height: imageHeight, transform: isTransitioning ? 'translateX(0)' : 'translateX(100%)' }}
                    draggable="false"
                    loading="eager"
                    fetchPriority="auto"
                    decoding="async"
                    onError={() => setHasError(true)}
                />
            )}
            {hasMultipleImages && (
                <div className="absolute bottom-1 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full px-1.5 py-1" aria-label="صور المنتج">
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
