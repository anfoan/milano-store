const FIRESTORE_PROJECT = 'milano-anfoan-store-2026';
const APP_NAME = 'متجر ميلانو';

const escapeHtml = (value = '') => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const firestoreValue = (value) => {
    if (!value || typeof value !== 'object') return value;
    if ('stringValue' in value) return value.stringValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return Number(value.doubleValue);
    if ('booleanValue' in value) return value.booleanValue;
    if ('timestampValue' in value) return value.timestampValue;
    if ('nullValue' in value) return null;
    if ('referenceValue' in value) return value.referenceValue;
    if ('arrayValue' in value) return (value.arrayValue.values || []).map(firestoreValue);
    if ('mapValue' in value) return Object.fromEntries(
        Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, firestoreValue(item)])
    );
    return value;
};

const cleanDescription = (value) => String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const formatPrice = (priceInYER, currency) => {
    const numericPrice = Number(priceInYER) || 0;
    const converted = currency === 'SAR' ? numericPrice / 140 : numericPrice;
    const amount = Math.round(converted).toLocaleString('en-US');
    return `${amount} ${currency === 'SAR' ? 'ريال سعودي' : 'ريال يمني'}`;
};

const previewResponse = (html) => new Response(html, {
    status: 200,
    headers: {
        'content-type': 'text/html; charset=UTF-8',
        'cache-control': 'public, max-age=300, s-maxage=3600'
    }
});

const productPreview = async (request, id) => {
    const requestUrl = new URL(request.url);
    const appOrigin = requestUrl.origin;
    const currency = requestUrl.searchParams.get('currency') === 'SAR' ? 'SAR' : 'YER';
    const productUrl = `${appOrigin}/product/${encodeURIComponent(id)}`;
    let product = {};

    try {
        const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT}/databases/(default)/documents/products/${encodeURIComponent(id)}`;
        const response = await fetch(firestoreUrl);
        if (response.ok) {
            const document = await response.json();
            product = Object.fromEntries(
                Object.entries(document.fields || {}).map(([key, value]) => [key, firestoreValue(value)])
            );
        }
    } catch (error) {
        console.error('Product share preview error:', error);
    }

    const name = product.name || 'منتج ميلانو';
    const description = cleanDescription(product.description || product.details || '');
    const price = product.priceAfterDiscount && Number(product.priceAfterDiscount) < Number(product.price)
        ? product.priceAfterDiscount
        : product.price;
    const hasPrice = price !== undefined && price !== null && price !== '' && Number.isFinite(Number(price));
    const formattedPrice = hasPrice ? formatPrice(price, currency) : '';
    const image = product.mainImage || product.image || `${appOrigin}/logo.jpg`;
    const shareDescription = [
        description,
        hasPrice ? `السعر: ${formattedPrice}` : '',
        product.code ? `رمز المنتج: ${product.code}` : ''
    ].filter(Boolean).join('\n');
    const safeName = escapeHtml(name);
    const safeDescription = escapeHtml(shareDescription).replace(/\n/g, '&#10;');
    const safeImage = escapeHtml(image);
    const safeProductUrl = escapeHtml(productUrl);

    return previewResponse(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <title>${safeName} - ${APP_NAME}</title>
  <meta name="description" content="${safeDescription}">
  <meta property="og:type" content="product">
  <meta property="og:site_name" content="${APP_NAME}">
  <meta property="og:title" content="${safeName}">
  <meta property="og:description" content="${safeDescription}">
  <meta property="og:image" content="${safeImage}">
  <meta property="og:image:alt" content="${safeName}">
  <meta property="og:url" content="${safeProductUrl}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${safeName}">
  <meta name="twitter:description" content="${safeDescription}">
  <meta name="twitter:image" content="${safeImage}">
  <link rel="canonical" href="${safeProductUrl}">
  <meta http-equiv="refresh" content="0;url=${safeProductUrl}">
</head>
<body>
  <p>جاري فتح المنتج...</p>
  <p><a href="${safeProductUrl}">${safeName}</a></p>
  <script>location.replace(${JSON.stringify(productUrl)});</script>
</body>
</html>`);
};

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const match = url.pathname.match(/^\/share\/product\/([^/]+)\/?$/);

        if (request.method === 'GET' && match) {
            return productPreview(request, decodeURIComponent(match[1]));
        }

        const assetResponse = await env.ASSETS.fetch(request);
        if (assetResponse.status !== 404 || request.method !== 'GET') return assetResponse;

        // Keep React Router deep links working in Pages advanced mode.
        return env.ASSETS.fetch(new Request(new URL('/index.html', request.url), request));
    }
};
