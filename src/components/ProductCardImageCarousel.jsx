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
    interval = 4000,
    inline = false,
}) => {
    const images = useMemo(() => {
        const candidates = [product?.mainImage, ...(product?.gallery || [])].filter(Boolean);
        return candidates.filter((url, index) => candidates.indexOf(url) === index);
    }, [product?.mainImage, product?.gallery]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [isTransitioning, setIsTransitioning] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [activeImageReady, setActiveImageReady] = useState(false);
    const [nextImageReady, setNextImageReady] = useState(images.length < 2);
    const imageSignature = images.join('|');
    const activeImageRef = useRef(null);

    useEffect(() => {
        setActiveIndex(0);
        setIsTransitioning(false);
        setHasError(false);
        setActiveImageReady(false);
        setNextImageReady(images.length < 2);
    }, [product?.id, imageSignature]);

    useEffect(() => {
        if (images.length < 2) return undefined;

        let finishTimer;
        const timer = window.setInterval(() => {
            if (!activeImageReady || !nextImageReady || isTransitioning) return;
            setIsTransitioning(true);
            finishTimer = window.setTimeout(() => {
                setActiveIndex((current) => (current + 1) % images.length);
                setIsTransitioning(false);
                setNextImageReady(false);
            }, 550);
        }, interval);

        return () => {
            window.clearInterval(timer);
            window.clearTimeout(finishTimer);
        };
    }, [images.length, interval, activeImageReady, nextImageReady]);

    useEffect(() => {
        if (images.length < 2) return;
        setNextImageReady(false);
        const nextImage = new Image();
        nextImage.onload = () => setNextImageReady(true);
        nextImage.onerror = () => setNextImageReady(true);
        nextImage.src = getImageUrl(images[(activeIndex + 1) % images.length]);
        return () => {
            nextImage.onload = null;
            nextImage.onerror = null;
        };
    }, [activeIndex, getImageUrl, images]);

    const hasMultipleImages = images.length > 1;
    const activeImage = images.length ? getImageUrl(images[activeIndex]) : '';
    const nextImage = hasMultipleImages ? getImageUrl(images[(activeIndex + 1) % images.length]) : activeImage;
    const activeOpacityClass = activeImageReady && !isTransitioning ? 'opacity-100' : 'opacity-0';
    const nextOpacityClass = isTransitioning ? 'opacity-100' : 'opacity-0';

    useEffect(() => {
        setActiveImageReady(false);
        const image = activeImageRef.current;
        if (image?.complete) {
            setActiveImageReady(image.naturalWidth > 0);
        }
    }, [activeImage]);

    const fallback = (
        <div className={`${inline ? 'relative aspect-square w-full' : 'h-full w-full'} flex items-center justify-center rounded-lg bg-gray-100 text-gray-400 dark:bg-gray-800`}>
            <ShoppingBag size={28} strokeWidth={1.8} />
        </div>
    );

    if (images.length === 0) return fallback;

    if (hasError) return fallback;

    return (
        <div className={inline ? 'relative flex w-full flex-col' : 'absolute inset-0 flex min-h-0 flex-col overflow-hidden'}>
            <div className={inline ? 'relative aspect-square w-full overflow-hidden' : 'relative min-h-0 flex-1 overflow-hidden'}>
                <img
                    key={`active-${product?.id || 'product'}-${activeIndex}-${activeImage}`}
                    ref={activeImageRef}
                    src={activeImage}
                    alt={alt}
                    className={`${imageClassName} ${className} transition-opacity duration-500 ease-in-out ${activeOpacityClass}`}
                    style={{ willChange: 'opacity', backfaceVisibility: 'hidden' }}
                    draggable="false"
                    loading={loading}
                    fetchPriority={fetchPriority}
                    decoding={decoding}
                    onLoad={() => setActiveImageReady(true)}
                    onError={() => { setHasError(true); setActiveImageReady(false); }}
                />
                {hasMultipleImages && (
                    <img
                        key={`next-${product?.id || 'product'}-${activeIndex}-${nextImage}`}
                        src={nextImage}
                        alt=""
                        aria-hidden="true"
                        className={`${imageClassName} ${className} transition-opacity duration-500 ease-in-out ${nextOpacityClass}`}
                        style={{ willChange: 'opacity', backfaceVisibility: 'hidden' }}
                        draggable="false"
                        loading="eager"
                        fetchPriority="auto"
                        decoding="async"
                        onLoad={() => setNextImageReady(true)}
                        onError={() => setHasError(true)}
                    />
                )}
            </div>
        </div>
    );
};

export default ProductCardImageCarousel;
