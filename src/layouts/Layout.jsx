import { Outlet, useLocation } from 'react-router-dom';
import { Suspense, lazy, useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import WhatsAppButton from '../components/WhatsAppButton';
import StoreStatusGuardian from '../components/StoreStatusGuardian';
import ScrollToTop from '../components/ScrollToTop';
const Home = lazy(() => import('../pages/Home'));

const Layout = () => {
    const [categoryDrawerOpen, setCategoryDrawerOpen] = useState(false);
    const [videoPreviewOpen, setVideoPreviewOpen] = useState(false);
    const [showStoreIntro, setShowStoreIntro] = useState(true);
    const { pathname } = useLocation();
    const isHomeRoute = pathname === '/';

    useEffect(() => {
        const timer = window.setTimeout(() => setShowStoreIntro(false), 5000);
        return () => window.clearTimeout(timer);
    }, []);

    useEffect(() => {
        const introColor = '#0b1220';
        const browsingColor = '#ffffff';
        const activeColor = showStoreIntro ? introColor : browsingColor;
        document.documentElement.style.backgroundColor = activeColor;
        document.body.style.backgroundColor = activeColor;

        const themeColorMeta = document.querySelector('meta[name="theme-color"]');
        if (themeColorMeta) themeColorMeta.setAttribute('content', activeColor);

        const statusBarMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
        if (statusBarMeta) statusBarMeta.setAttribute('content', showStoreIntro ? 'black' : 'default');

        return () => {
            document.documentElement.style.backgroundColor = browsingColor;
            document.body.style.backgroundColor = browsingColor;
        };
    }, [showStoreIntro]);

    useEffect(() => {
        const handleVideoPreview = (event) => setVideoPreviewOpen(Boolean(event.detail?.open));
        window.addEventListener('milano-video-preview', handleVideoPreview);
        return () => window.removeEventListener('milano-video-preview', handleVideoPreview);
    }, []);

    if (showStoreIntro) {
        return (
            <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#0b1220] via-[#111827] to-[#1e3a8a] px-6 font-['Cairo']" dir="rtl">
                <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-blue-500/20 blur-3xl" />
                <div className="absolute -bottom-32 -right-24 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />
                <div className="relative flex flex-col items-center text-center">
                    <div className="mb-7 flex h-32 w-32 items-center justify-center rounded-[34px] border border-white/20 bg-white/10 p-2 shadow-2xl shadow-blue-950/50 backdrop-blur-md">
                        <img src="/icon-192-rounded.png" alt="شعار متجر ميلانو" className="h-full w-full rounded-[27px] object-cover" />
                    </div>
                    <h1 className="text-3xl font-black tracking-tight text-white">متجر ميلانو</h1>
                    <p className="mt-2 text-sm font-bold text-blue-100">جاري تجهيز المتجر</p>
                    <div className="mt-7 h-1.5 w-28 overflow-hidden rounded-full bg-white/15" dir="rtl">
                        <div className="h-full w-0 rounded-full bg-blue-300" style={{ animation: 'milanoStoreIntroProgress 5s linear forwards' }} />
                    </div>
                </div>
                <style>{`@keyframes milanoStoreIntroProgress { from { width: 0; } to { width: 100%; } }`}</style>
            </div>
        );
    }

    return (
        <div className="storefront-root min-h-screen flex flex-col bg-brand-gray dark:bg-black">
            <ScrollToTop />
            <StoreStatusGuardian />
            <Navbar onCategoryDrawerChange={setCategoryDrawerOpen} />
            <main className="relative flex-grow pb-2">
                <Suspense fallback={
                    <div className="min-h-[60vh] flex items-center justify-center bg-brand-gray dark:bg-[#0f1218]" aria-label="جاري التحميل">
                        <div className="h-9 w-9 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
                    </div>
                }>
                    {/* Keep Home mounted between route changes.  Unmounting it rebuilt the
                        full product grid and made every image repaint when a visitor returned. */}
                    <div
                        className={isHomeRoute
                            ? 'relative z-0'
                            : 'absolute inset-0 z-0 overflow-hidden opacity-0 pointer-events-none'}
                        aria-hidden={!isHomeRoute}
                    >
                        <Home isActive={isHomeRoute} />
                    </div>
                    <div className={isHomeRoute ? 'hidden' : 'relative z-10'}>
                        <Outlet />
                    </div>
                </Suspense>
            </main>
            {!videoPreviewOpen && <Footer />}
            <WhatsAppButton hidden={false} />
        </div>
    );
};

export default Layout;
