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
    interval = 5000,
    inline = false,
}) => {
    const images = useMemo(() => {
        const candidates = [product?.mainImage, ...(product?.gallery || [])].filter(Boolean);
        return candidates.filter((url, index) => candidates.indexOf(url) === index);
    }, [product?.mainImage, product?.gallery]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [hasError, setHasError] = useState(false);
    const [activeImageReady, setActiveImageReady] = useState(false);
    const [nextImageReady, setNextImageReady] = useState(images.length < 2);
    const [isTransitioning, setIsTransitioning] = useState(false);
    const imageSignature = images.join('|');
    const activeImageRef = useRef(null);
    const transitionTimerRef = useRef(null);
    const transitionLockRef = useRef(false);

    useEffect(() => {
        setActiveIndex(0);
        setHasError(false);
        setActiveImageReady(false);
        setNextImageReady(images.length < 2);
        setIsTransitioning(false);
        transitionLockRef.current = false;
        if (transitionTimerRef.current) {
            window.clearTimeout(transitionTimerRef.current);
            transitionTimerRef.current = null;
        }
    }, [product?.id, imageSignature]);

    useEffect(() => () => {
        if (transitionTimerRef.current) {
            window.clearTimeout(transitionTimerRef.current);
        }
    }, []);

    useEffect(() => {
        if (images.length < 2) return undefined;

        if (!activeImageReady || !nextImageReady || transitionLockRef.current) return undefined;

        const timer = window.setTimeout(() => {
            if (transitionLockRef.current) return;
            transitionLockRef.current = true;
            setIsTransitioning(true);
            transitionTimerRef.current = window.setTimeout(() => {
                setActiveIndex((current) => (current + 1) % images.length);
                setNextImageReady(false);
                setIsTransitioning(false);
                transitionLockRef.current = false;
                transitionTimerRef.current = null;
            }, 600);
        }, interval);

        return () => {
            window.clearTimeout(timer);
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

    const activeImage = images.length ? getImageUrl(images[activeIndex]) : '';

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
                    ref={activeImageRef}
                    src={activeImage}
                    alt={alt}
                    className={`${imageClassName} ${className}`}
                    style={{
                        transition: 'opacity 600ms ease-in-out',
                        opacity: isTransitioning ? 0 : 1,
                        backfaceVisibility: 'hidden',
                    }}
                    draggable="false"
                    loading={loading}
                    fetchPriority={fetchPriority}
                    decoding={decoding}
                    onLoad={() => setActiveImageReady(true)}
                    onError={() => { setHasError(true); setActiveImageReady(false); }}
                />
                {images.length > 1 && (
                    <img
                        src={getImageUrl(images[(activeIndex + 1) % images.length])}
                        alt=""
                        aria-hidden="true"
                        className={`${imageClassName} ${className} pointer-events-none`}
                        style={{
                            transition: 'opacity 600ms ease-in-out',
                            opacity: isTransitioning ? 1 : 0,
                            backfaceVisibility: 'hidden',
                        }}
                        draggable="false"
                        loading="eager"
                        fetchPriority="low"
                        decoding={decoding}
                    />
                )}
            </div>
        </div>
    );
};

export default ProductCardImageCarousel;
