import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

import { useSettings } from '../hooks/useSettings';

const PageMetadataHandler = () => {
    const location = useLocation();
    const { generalSettings, imageSettings, storeUrl } = useSettings();
    const visualMetadataSignatureRef = useRef('');

    useEffect(() => {
        // Initial Routing Labels
        let pageTitle = "";
        let pageDesc = "";

        const path = location.pathname;
        const isAdminRoute = path.startsWith('/milano-secure-gate-99') || path.startsWith('/milano-dashboard-vault-77');
        if (path === '/') {
           const storeName = generalSettings?.storeName || "متجر ميلانو";
            pageTitle = storeName; // Added this line to ensure pageTitle is set
            pageDesc = "متجر ميلانو لجميع المستلزمات الرياضية للاعبين كرة القدم. بضاعة فيتنامية أعلى خامة في العالم، بواتي حبوب وطرح، فنايل نسخة اللاعبين، وتوصيل لجميع محافظات اليمن.";
        } else if (path === '/offers') {
            pageTitle = `عروض المستلزمات الرياضية - ${generalSettings?.storeName || "متجر ميلانو"}`;
            pageDesc = "أقوى العروض على الأحذية الرياضية (البواتي)، الترنجات، والفنايل من نايك وأديداس وبوما حصرياً في متجر ميلانو.";
        } else if (path.startsWith('/category/')) {
            const catName = decodeURIComponent(path.split('/')[2] || "");
            pageTitle = `${catName} درجة أولى - ${generalSettings?.storeName || "متجر ميلانو"}`;
            pageDesc = `تسوق أفضل ${catName} بخامة فيتنامية وتوصيل سريع في متجر ميلانو للمستلزمات الرياضية.`;
        } else if (path === '/cart') {
            pageTitle = `سلة التسوق - ${generalSettings?.storeName || "متجر ميلانو"}`;
        } else if (path.startsWith('/product/')) {
            // For products, ProductDetail sets the title.
            // We only set a fallback if title is not yet specific.
            if (!document.title.includes(" - ")) {
                pageTitle = `شراء منتج رياضي - ${generalSettings?.storeName || "متجر ميلانو"}`;
            } else {
                pageTitle = document.title;
            }
            pageDesc = "تسوق أفضل المستلزمات الرياضية لكرة القدم (بواتي، فنايل نسخة اللاعبين، ترنكات صوف) بخامة فيتنامية في متجر ميلانو. جودة عالمية وتوصيل لكل اليمن.";
        } else if (path.startsWith('/milano-secure-gate-99') || path.startsWith('/milano-dashboard-vault-77')) {
            pageTitle = "إعدادات ميلانو";
            pageDesc = "لوحة تحكم مدير متجر ميلانو.";
        } else {
            pageTitle = generalSettings?.storeName || "متجر ميلانو";
        }

        // Apply Metadata
        document.title = pageTitle;

        const updateMeta = (name, content, isProperty = false) => {
            if (!content) return;
            let meta = document.querySelector(isProperty ? `meta[property="${name}"]` : `meta[name="${name}"]`);
            if (!meta) {
                meta = document.createElement('meta');
                if (isProperty) meta.setAttribute('property', name);
                else meta.name = name;
                document.head.appendChild(meta);
            }
            meta.content = content;
        };

        // Basic Meta
        updateMeta('description', pageDesc);

        updateMeta('theme-color', isAdminRoute ? '#ffffff' : '#0b1220');
        updateMeta('apple-mobile-web-app-status-bar-style', isAdminRoute ? 'default' : 'black-translucent');

        // Open Graph (Facebook, WhatsApp)
        updateMeta('og:title', pageTitle, true);
        updateMeta('og:description', pageDesc, true);
        updateMeta('og:type', 'website', true);
        updateMeta('og:url', storeUrl + location.pathname, true);
        updateMeta('og:site_name', generalSettings?.storeName || "متجر ميلانو", true);

        // Image Handling: Don't overwrite if product page already has an image
        const currentOgImage = document.querySelector('meta[property="og:image"]')?.content;
        const isProductPath = path.startsWith('/product/');
        if (!isProductPath || !currentOgImage || currentOgImage.includes('logo.jpg')) {
            const defaultImg = storeUrl + "/logo.jpg";
            updateMeta('og:image', defaultImg, true);
            updateMeta('twitter:image', defaultImg);
        }

        // Twitter Cards
        updateMeta('twitter:card', 'summary_large_image');
        updateMeta('twitter:title', pageTitle);
        updateMeta('twitter:description', pageDesc);

        // Canonical URL
        let canonical = document.querySelector('link[rel="canonical"]');
        if (!canonical) {
            canonical = document.createElement('link');
            canonical.rel = 'canonical';
            document.head.appendChild(canonical);
        }
        canonical.href = storeUrl + location.pathname;

        // JSON-LD Schema (Organization/LocalBusiness)
        let schemaScript = document.querySelector('#schema-org');
        if (!schemaScript) {
            schemaScript = document.createElement('script');
            schemaScript.id = 'schema-org';
            schemaScript.type = 'application/ld+json';
            document.head.appendChild(schemaScript);
        }

        const schemaData = {
            "@context": "https://schema.org",
            "@type": "Store",
            "name": generalSettings?.storeName || "متجر ميلانو",
            "description": "متجر ميلانو لجميع المستلزمات الرياضية للاعبين كرة القدم من شركات (نايك، أديداس، بوما، لاكوست). بضاعة صناعة فيتنامية نضمن لك الحصول على أعلى خامة وجودة في العالم.",
            "url": storeUrl,
            "telephone": generalSettings?.storePhone || "",
            "image": storeUrl + "/logo.jpg",
            "priceRange": "$$",
            "address": {
                "@type": "PostalAddress",
                "addressLocality": "اليمن",
                "addressCountry": "YE"
            },
            "hasOfferCatalog": {
                "@type": "OfferCatalog",
                "name": "مستلزمات كرة قدم",
                "itemListElement": [
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "بواتي حبوب وطرح درجة أولى" } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "فنايل نسخة اللاعبين وكلاسيك" } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "ترنكات وبجايم صوف تركي" } }
                ]
            }
        };
        schemaScript.textContent = JSON.stringify(schemaData);

        // Security: Inject noindex for admin routes
        if (isAdminRoute) {
            updateMeta('robots', 'noindex, nofollow');
        } else {
            // Remove noindex if moving away from admin (to be safe)
            const existingRobots = document.querySelector('meta[name="robots"]');
            if (existingRobots && existingRobots.content === 'noindex, nofollow') {
                existingRobots.remove();
            }
        }

        // Handle Icon Selection (Reverted to stable logo.jpg as requested)
        const updateFavicon = () => {
            const transparentIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
            const sourceHref = isAdminRoute
                ? '/admin-icon-192.png'
                : imageSettings?.navLogo;
            if (!isAdminRoute) {
                window.__milanoInstallIcon = null;
                document.querySelectorAll("link[rel='manifest']").forEach(link => link.remove());
            }
            const iconHref = sourceHref?.includes('/image/upload/')
                ? sourceHref.replace('/image/upload/', '/image/upload/f_png,c_fill,g_auto,w_128,h_128,r_24/')
                : (sourceHref || transparentIcon);

            const setIcon = href => {
                const iconLinks = document.querySelectorAll("link[rel*='icon']");
                const link = iconLinks[0] || document.createElement('link');
                if (!iconLinks.length) { link.rel = 'icon'; document.head.appendChild(link); }
                link.type = 'image/png';
                link.href = href;
                iconLinks.forEach(existing => { existing.href = href; });
            };
            if (!sourceHref) return;
            setIcon(iconHref);
            const image = new Image();
            image.crossOrigin = 'anonymous';
            image.onload = () => {
                const side = Math.min(image.naturalWidth, image.naturalHeight) * 0.92;
                const canvas = document.createElement('canvas');
                canvas.width = 128; canvas.height = 128;
                const context = canvas.getContext('2d');
                context.beginPath();
                context.roundRect(1, 1, 126, 126, 24);
                context.clip();
                context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 128, 128);
                const iconData = canvas.toDataURL('image/png');
                window.__milanoInstallIcon = iconData;
                setIcon(iconData);
                const manifestLink = document.querySelector("link[rel='manifest']") || document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'manifest' }));
                const manifest = { name: generalSettings?.storeName || 'متجر ميلانو', short_name: generalSettings?.storeName || 'متجر ميلانو', id: '/', start_url: '/', scope: '/', display: 'standalone', background_color: isAdminRoute ? '#ffffff' : '#0b1220', theme_color: isAdminRoute ? '#ffffff' : '#0b1220', icons: [{ src: iconData, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: iconData, sizes: '512x512', type: 'image/png', purpose: 'any' }] };
                if (manifestLink.dataset.blobUrl) URL.revokeObjectURL(manifestLink.dataset.blobUrl);
                const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
                manifestLink.dataset.blobUrl = blobUrl;
                manifestLink.href = blobUrl;
                let latestAppleIcon = document.querySelector("link[rel='apple-touch-icon']");
                if (!latestAppleIcon) {
                    latestAppleIcon = document.createElement('link');
                    latestAppleIcon.rel = 'apple-touch-icon';
                    document.head.appendChild(latestAppleIcon);
                }
                latestAppleIcon.href = iconData;
            };
            image.onerror = () => {};
            image.src = iconHref;
            return;

            // Update Favicon Link
            const iconLinks = document.querySelectorAll("link[rel*='icon']");
            const link = iconLinks[0] || document.createElement('link');
            if (!iconLinks.length) {
                link.rel = 'icon';
                document.head.appendChild(link);
            }
            link.type = iconHref.endsWith('.png') ? 'image/png' : 'image/jpeg';
            link.href = iconHref;
            iconLinks.forEach(existing => { existing.href = iconHref; });
        };

        // 3. Dynamic PWA Manifest Selection
        const updateManifest = () => {
            const isAdmin = location.pathname.startsWith('/milano-secure-gate-99') ||
                location.pathname.startsWith('/milano-dashboard-vault-77');
            if (!isAdmin && !window.__milanoInstallIcon) return;

            let manifestLink = document.querySelector('link[rel="manifest"]');
            if (!manifestLink) {
                manifestLink = document.createElement('link');
                manifestLink.rel = 'manifest';
                document.head.appendChild(manifestLink);
            }
            const iconSource = isAdmin
                ? null
                : imageSettings?.navLogo;
            const transparentInstallIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
            const installIcon = iconSource?.includes('/image/upload/')
                ? iconSource.replace('/image/upload/', '/image/upload/f_png,c_fill,g_auto,w_192,h_192,r_24/')
                : (iconSource || transparentInstallIcon);
            const currentInstallIcon = window.__milanoInstallIcon || installIcon;
            const manifest = {
                name: isAdmin ? 'إعدادات ميلانو' : (generalSettings?.storeName || 'متجر ميلانو'),
                short_name: isAdmin ? 'إعدادات ميلانو' : (generalSettings?.storeName || 'متجر ميلانو'),
                start_url: isAdmin ? '/milano-secure-gate-99' : '/',
                scope: '/', display: 'standalone', background_color: isAdminRoute ? '#ffffff' : '#0b1220', theme_color: isAdminRoute ? '#ffffff' : '#0b1220',
                icons: [
                    { src: currentInstallIcon, sizes: '192x192', type: 'image/png', purpose: 'any' },
                    { src: currentInstallIcon, sizes: '512x512', type: 'image/png', purpose: 'any' }
                ]
            };
            if (manifestLink.dataset.blobUrl) URL.revokeObjectURL(manifestLink.dataset.blobUrl);
            const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
            manifestLink.dataset.blobUrl = blobUrl;
            manifestLink.href = blobUrl;
            let appleIcon = document.querySelector("link[rel='apple-touch-icon']");
            if (!appleIcon) { appleIcon = document.createElement('link'); appleIcon.rel = 'apple-touch-icon'; document.head.appendChild(appleIcon); }
            appleIcon.href = currentInstallIcon;
        };
        const visualMetadataSignature = [
            isAdminRoute ? 'admin' : 'store',
            isAdminRoute ? '/admin-icon-192.png' : (imageSettings?.navLogo || ''),
            generalSettings?.storeName || ''
        ].join('|');
        if (visualMetadataSignatureRef.current !== visualMetadataSignature) {
            updateFavicon();
            updateManifest();
            visualMetadataSignatureRef.current = visualMetadataSignature;
        }

        // Listen for system theme changes
        const matcher = window.matchMedia('(prefers-color-scheme: dark)');
        matcher.addEventListener('change', updateFavicon);

        return () => {
            matcher.removeEventListener('change', updateFavicon);
        };
    }, [location.pathname, storeUrl, generalSettings?.storeName, generalSettings?.storePhone, imageSettings?.navLogo]);

    return null; // This component renders nothing
};

export default PageMetadataHandler;
