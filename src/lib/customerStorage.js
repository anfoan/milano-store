const CUSTOMER_STORAGE_KEYS = [
    'milano_customer_wallet_phone_id',
    'milano_customer_wallet_device_id',
    'milano_customer_profile',
    'milano_customer_auth',
    'milano_customer_session',
    'myOrders',
    'cart',
    'cart_coupon',
    'daily_orders',
    'milano_chat_device_key',
    'milano_active_chat'
];

const TAB_SESSION_KEY = 'milano_customer_tab_session';

export const initializeCustomerStorage = () => {
    if (typeof window === 'undefined') return;
    try {
        const session = window.sessionStorage;
        if (session.getItem(TAB_SESSION_KEY)) return;

        const navigation = performance.getEntriesByType?.('navigation')?.[0];
        const isReload = navigation?.type === 'reload';
        if (isReload) {
            CUSTOMER_STORAGE_KEYS.forEach(key => {
                const value = window.localStorage.getItem(key);
                if (value !== null) session.setItem(key, value);
            });
        }
        if (!session.getItem('milano_customer_session')) {
            session.setItem('milano_customer_session', 'logged_out');
        }
        session.setItem(TAB_SESSION_KEY, '1');
    } catch {
        // Storage may be unavailable in privacy-restricted browsers.
    }
};

export const getCustomerStorage = () => {
    if (typeof window === 'undefined') return null;
    try {
        return window.sessionStorage;
    } catch {
        return window.localStorage;
    }
};

export const clearCustomerTabStorage = () => {
    const storage = getCustomerStorage();
    if (!storage) return;
    CUSTOMER_STORAGE_KEYS.forEach(key => storage.removeItem(key));
};
