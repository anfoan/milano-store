import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, setDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { CheckCircle2, Eye, EyeOff, Gift, MapPin, Package, Pencil, ShieldCheck, Truck, Upload, Wallet, X, XCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useCurrency } from '../context/CurrencyContext';
import { db } from '../lib/firebase';
import { clearCustomerPhoneWalletId, getPhoneWalletId, hashWalletPin, isValidWalletPin, setCustomerPhoneWalletId } from '../lib/wallet';

import { getCustomerStorage } from '../lib/customerStorage';
const PROFILE_STORAGE_KEY = 'milano_customer_profile';
const AUTH_STORAGE_KEY = 'milano_customer_auth';
const SESSION_STORAGE_KEY = 'milano_customer_session';
const DEFAULT_PROFILE = {
    name: 'عنفوان',
    phone: '',
    walletId: '',
    avatar: '/account-avatar.webp'
};

const PHONE_PREFIXES = ['77', '73', '78', '71', '70', '72'];

const isValidPhone = (phone) => (
    phone.length === 9 && PHONE_PREFIXES.some(prefix => phone.startsWith(prefix))
);

const saveCustomerAccountToCloud = async ({ phone, password, name }) => {
    const walletId = getPhoneWalletId(phone);
    if (!walletId || !isValidWalletPin(password)) throw new Error('INVALID_ACCOUNT_DATA');
    const credentialRef = doc(db, 'wallet_customer_credentials', walletId);
    const walletRef = doc(db, 'customer_wallets', walletId);
    const existingWallet = await getDoc(walletRef);
    if (existingWallet.exists()) throw new Error('PHONE_ALREADY_REGISTERED');
    const walletSettingsSnapshot = await getDoc(doc(db, 'settings', 'wallet'));
    const walletSettings = walletSettingsSnapshot.exists() ? walletSettingsSnapshot.data() : {};
    const initialBalance = walletSettings.enabled === false
        ? 0
        : Math.max(0, Number(walletSettings.welcomeReward ?? walletSettings.defaultReward ?? 0));
    await setDoc(walletRef, {
        walletId,
        phone,
        customerName: name || DEFAULT_PROFILE.name,
        balance: initialBalance,
        pinHash: await hashWalletPin(password),
        pinConfigured: true,
        deviceBound: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    }, { merge: true });
    await setDoc(credentialRef, { walletId, phone, password, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true });
};

const moveCustomerAccountToNewPhone = async ({ currentWalletId, requestedWalletId, phone, password, name, existingWallet }) => {
    const oldOrdersSnapshot = await getDocs(collection(db, 'customer_wallets', currentWalletId, 'orders'));
    const nextWallet = {
        ...existingWallet,
        walletId: requestedWalletId,
        phone,
        customerName: name || DEFAULT_PROFILE.name,
        pinHash: await hashWalletPin(password),
        pinConfigured: true,
        deviceBound: true,
        updatedAt: serverTimestamp()
    };
    const firstBatch = writeBatch(db);
    firstBatch.set(doc(db, 'customer_wallets', requestedWalletId), nextWallet);
    firstBatch.set(doc(db, 'wallet_customer_credentials', requestedWalletId), {
        walletId: requestedWalletId,
        phone,
        password,
        updatedAt: serverTimestamp()
    }, { merge: true });
    await firstBatch.commit();

    const orderWrites = [];
    oldOrdersSnapshot.docs.forEach(orderSnapshot => {
        const nextOrderRef = doc(db, 'customer_wallets', requestedWalletId, 'orders', orderSnapshot.id);
        const oldOrderRef = doc(db, 'customer_wallets', currentWalletId, 'orders', orderSnapshot.id);
        orderWrites.push({ nextOrderRef, oldOrderRef, data: orderSnapshot.data() });
    });
    for (let start = 0; start < orderWrites.length; start += 200) {
        const batch = writeBatch(db);
        orderWrites.slice(start, start + 200).forEach(({ nextOrderRef, oldOrderRef, data }) => {
            batch.set(nextOrderRef, data);
            batch.delete(oldOrderRef);
        });
        await batch.commit();
    }

    await deleteDoc(doc(db, 'customer_wallets', currentWalletId));
    await deleteDoc(doc(db, 'wallet_customer_credentials', currentWalletId));
    return requestedWalletId;
};

const verifyCustomerAccountFromCloud = async (phone, password) => {
    const walletId = getPhoneWalletId(phone);
    if (!walletId) return false;
    const walletSnapshot = await getDoc(doc(db, 'customer_wallets', walletId));
    if (!walletSnapshot.exists()) return false;
    if (walletSnapshot.data()?.pinHash !== await hashWalletPin(password)) return false;
    return { ...walletSnapshot.data(), walletId };
};

const syncCustomerProfileToCloud = async ({ walletId: savedWalletId, previousPhone, phone, password, name }) => {
    const walletId = savedWalletId || getPhoneWalletId(previousPhone);
    if (!walletId || !isValidWalletPin(password)) throw new Error('INVALID_ACCOUNT_DATA');
    const walletRef = doc(db, 'customer_wallets', walletId);
    const requestedWalletId = getPhoneWalletId(phone);
    if (requestedWalletId && requestedWalletId !== walletId) {
        const requestedWallet = await getDoc(doc(db, 'customer_wallets', requestedWalletId));
        if (requestedWallet.exists()) throw new Error('PHONE_ALREADY_REGISTERED');
    }
    const pinHash = await hashWalletPin(password);
    const existingWallet = await getDoc(walletRef);
    if (existingWallet.exists()) {
        if (requestedWalletId && requestedWalletId !== walletId) {
            return moveCustomerAccountToNewPhone({
                currentWalletId: walletId,
                requestedWalletId,
                phone,
                password,
                name,
                existingWallet: existingWallet.data()
            });
        }
        await updateDoc(walletRef, { phone, customerName: name || DEFAULT_PROFILE.name, pinHash, pinConfigured: true, deviceBound: true, updatedAt: serverTimestamp() });
    } else throw new Error('ACCOUNT_RECORD_NOT_FOUND');
    await setDoc(doc(db, 'wallet_customer_credentials', walletId), {
        walletId,
        phone,
        password,
        updatedAt: serverTimestamp()
    }, { merge: true });
};

const loadSession = () => {
    if (typeof window === 'undefined') return true;
    return getCustomerStorage().getItem(SESSION_STORAGE_KEY) !== 'logged_out';
};

const loadProfile = () => {
    if (typeof window === 'undefined') return DEFAULT_PROFILE;
    try {
        const saved = JSON.parse(getCustomerStorage().getItem(PROFILE_STORAGE_KEY) || 'null');
        return saved && typeof saved === 'object'
            ? {
                ...DEFAULT_PROFILE,
                name: saved.name || DEFAULT_PROFILE.name,
                phone: saved.phone || '',
                walletId: saved.walletId || '',
                avatar: saved.avatar || DEFAULT_PROFILE.avatar
            }
            : DEFAULT_PROFILE;
    } catch {
        return DEFAULT_PROFILE;
    }
};

const Account = () => {
    const { language } = useLanguage();
    const { activeCurrency, convertPrice } = useCurrency();
    const isArabic = language === 'ar';
    const [profile, setProfile] = useState(loadProfile);
    const [draft, setDraft] = useState(loadProfile);
    const [isEditing, setIsEditing] = useState(false);
    const [isAuthenticated, setIsAuthenticated] = useState(loadSession);
    const [authMode, setAuthMode] = useState('login');
    const [authName, setAuthName] = useState('');
    const [authPhone, setAuthPhone] = useState('');
    const [authPassword, setAuthPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [authError, setAuthError] = useState('');
    const [authLoading, setAuthLoading] = useState(false);
    const [profileError, setProfileError] = useState('');
    const [profileSaving, setProfileSaving] = useState(false);
    const [currentPassword, setCurrentPassword] = useState('');
    const [showProfilePassword, setShowProfilePassword] = useState(false);
    const [showAuthPassword, setShowAuthPassword] = useState(false);
    const [wallet, setWallet] = useState(null);
    const [walletSettings, setWalletSettings] = useState({ defaultReward: 500, enabled: true });
    const [walletExpanded, setWalletExpanded] = useState(false);
    const [trackingInvoice, setTrackingInvoice] = useState('');
    const [trackingOrder, setTrackingOrder] = useState(null);
    const [trackingError, setTrackingError] = useState('');
    const [trackingLoading, setTrackingLoading] = useState(false);

    useEffect(() => {
        if (!isAuthenticated || !profile.walletId) {
            setWallet(null);
            return undefined;
        }
        const stopWallet = onSnapshot(doc(db, 'customer_wallets', profile.walletId), snapshot => {
            setWallet(snapshot.exists() ? snapshot.data() : null);
        }, error => console.error('Account wallet listener:', error));
        const stopSettings = onSnapshot(doc(db, 'settings', 'wallet'), snapshot => {
            if (snapshot.exists()) setWalletSettings(previous => ({ ...previous, ...snapshot.data() }));
        }, error => console.error('Account wallet settings listener:', error));
        return () => { stopWallet(); stopSettings(); };
    }, [isAuthenticated, profile.walletId]);

    const openEditor = () => {
        let savedPassword = '';
        try { savedPassword = JSON.parse(getCustomerStorage().getItem(AUTH_STORAGE_KEY) || 'null')?.password || ''; } catch { savedPassword = ''; }
        setDraft({ ...profile, password: savedPassword });
        setCurrentPassword('');
        setProfileError('');
        setShowProfilePassword(false);
        setIsEditing(true);
    };

    const closeEditor = () => {
        setDraft(profile);
        setCurrentPassword('');
        setProfileError('');
        setIsEditing(false);
    };

    const saveProfile = async () => {
        const nextProfile = {
            avatar: draft.avatar,
            name: draft.name.trim() || DEFAULT_PROFILE.name,
            phone: draft.phone,
            walletId: profile.walletId || getPhoneWalletId(profile.phone)
        };
        if (!isValidPhone(nextProfile.phone)) return;
        if (!/^[0-9]{6}$/.test(String(draft.password || ''))) {
            setProfileError(isArabic ? 'كلمة المرور يجب أن تتكون من 6 أرقام' : 'Password must contain exactly 6 digits');
            return;
        }
        setProfileSaving(true);
        setProfileError('');
        try {
            if (nextProfile.phone !== profile.phone) {
                if (!isValidWalletPin(currentPassword)) {
                    setProfileError(isArabic ? 'أدخل كلمة المرور الحالية بشكل صحيح قبل تغيير رقم الهاتف' : 'Enter the current password before changing the phone number');
                    setProfileSaving(false);
                    return;
                }
                const currentWalletId = profile.walletId || getPhoneWalletId(profile.phone);
                const currentWalletSnapshot = currentWalletId ? await getDoc(doc(db, 'customer_wallets', currentWalletId)) : null;
                const currentPasswordMatches = currentWalletSnapshot?.exists()
                    && currentWalletSnapshot.data()?.pinHash === await hashWalletPin(currentPassword);
                if (!currentPasswordMatches) {
                    setProfileError(isArabic ? 'كلمة المرور الحالية غير صحيحة' : 'The current password is incorrect');
                    setProfileSaving(false);
                    return;
                }
            }
            const savedWalletId = await syncCustomerProfileToCloud({ walletId: profile.walletId, previousPhone: profile.phone, phone: nextProfile.phone, password: draft.password, name: nextProfile.name });
            nextProfile.walletId = savedWalletId || getPhoneWalletId(nextProfile.phone);
            getCustomerStorage().setItem(AUTH_STORAGE_KEY, JSON.stringify({ phone: nextProfile.phone, password: draft.password }));
            setProfile(nextProfile);
            getCustomerStorage().setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
            setCustomerPhoneWalletId(nextProfile.phone);
            setIsEditing(false);
        } catch (error) {
            console.error('Customer profile sync failed:', error);
            setProfileError(error?.message === 'PHONE_ALREADY_REGISTERED'
                ? (isArabic ? 'عذراً هذا الرقم مسجل من قبل.' : 'Sorry, this phone number is already registered.')
                : error?.message === 'ACCOUNT_RECORD_NOT_FOUND'
                    ? (isArabic ? 'لم يتم العثور على سجل حساب العميل' : 'Customer account record was not found')
                    : (isArabic ? 'تعذر حفظ بيانات الحساب' : 'Unable to save account details'));
        } finally {
            setProfileSaving(false);
        }
    };

    const handleAvatarChange = (event) => {
        const file = event.target.files?.[0];
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => setDraft(previous => ({ ...previous, avatar: reader.result }));
        reader.readAsDataURL(file);
    };

    const normalizeOrderNumber = value => String(value || '')
        .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
        .replace(/^#+/, '')
        .replace(/\s+/g, '')
        .trim();

    const orderStatusKey = status => {
        const value = String(status || '').toLowerCase();
        if (value.includes('complete') || value.includes('مكتمل') || value.includes('تم التوصيل')) return 'completed';
        if (value.includes('ship') || value.includes('توصيل') || value.includes('delivery')) return 'shipping';
        if (value.includes('process') || value.includes('تجهيز')) return 'processing';
        return 'new';
    };

    const searchForOrder = async event => {
        event.preventDefault();
        const invoiceNumber = normalizeOrderNumber(trackingInvoice);
        if (!invoiceNumber) return;
        setTrackingLoading(true);
        setTrackingOrder(null);
        setTrackingError('');
        try {
            let orders = [];
            try {
                const storedOrders = JSON.parse(getCustomerStorage().getItem('myOrders') || '[]');
                orders = Array.isArray(storedOrders) ? storedOrders : [];
            } catch {
                orders = [];
            }
            let remoteOrders = [];
            if (profile.walletId) {
                const snapshot = await getDocs(collection(db, 'customer_wallets', profile.walletId, 'orders'));
                remoteOrders = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
            }
            const orderKey = order => normalizeOrderNumber(order?.orderId || order?.sourceOrderId || order?.id);
            const remoteKeys = new Set(remoteOrders.map(orderKey).filter(Boolean));
            const mergedOrders = [...remoteOrders, ...orders.filter(order => !remoteKeys.has(orderKey(order)))];
            const foundOrder = mergedOrders.find(order => [order.orderId, order.sourceOrderId, order.id]
                .some(value => normalizeOrderNumber(value) === invoiceNumber));
            if (!foundOrder) {
                setTrackingError(isArabic ? 'لم يتم العثور على فاتورة بهذا الرقم.' : 'No invoice was found with this number.');
                return;
            }
            setTrackingOrder(foundOrder);
        } catch (error) {
            console.error('Account order tracking search failed:', error);
            setTrackingError(isArabic ? 'تعذر البحث عن الطلب. حاول مرة أخرى.' : 'Unable to search for the order. Please try again.');
        } finally {
            setTrackingLoading(false);
        }
    };

    const handlePhoneChange = (event) => {
        const phone = event.target.value.replace(/\D/g, '').slice(0, 9);
        setDraft(previous => ({ ...previous, phone }));
    };

    const phoneIsValid = isValidPhone(draft.phone);
    const phoneHasValue = draft.phone.length > 0;

    const handleAuthPhoneChange = (event) => {
        const phone = event.target.value.replace(/\D/g, '').slice(0, 9);
        if (phone && phone[0] !== '7') {
            setAuthError(isArabic ? 'الرقم غير صحيح' : 'Invalid phone number');
            return;
        }
        if (phone.length >= 2 && !PHONE_PREFIXES.some(prefix => prefix.startsWith(phone.slice(0, 2)))) {
            setAuthPhone('7');
            setAuthError(isArabic ? 'الرقم غير صحيح' : 'Invalid phone number');
            return;
        }
        setAuthPhone(phone);
        setAuthError('');
    };

    const showAuthMode = (mode) => {
        setAuthMode(mode);
        setAuthName('');
        setAuthPhone('');
        setAuthPassword('');
        setConfirmPassword('');
        setAuthError('');
        setShowAuthPassword(false);
    };

    const handleLogout = () => {
        getCustomerStorage().setItem(SESSION_STORAGE_KEY, 'logged_out');
        clearCustomerPhoneWalletId();
        setIsEditing(false);
        setIsAuthenticated(false);
        showAuthMode('login');
    };

    const handleLogin = async () => {
        if (!isValidPhone(authPhone)) {
            setAuthError(isArabic ? 'الرقم غير صحيح' : 'Invalid phone number');
            return;
        }
        setAuthLoading(true);
        try {
            let cloudAccount = false;
            try {
                cloudAccount = await verifyCustomerAccountFromCloud(authPhone, authPassword);
            } catch {
                // Keep existing local sessions usable while Firebase reconnects.
            }
            if (cloudAccount) {
                const nextProfile = {
                    ...profile,
                    name: cloudAccount.customerName || profile.name || DEFAULT_PROFILE.name,
                    phone: cloudAccount.phone || authPhone,
                    walletId: cloudAccount.walletId || getPhoneWalletId(authPhone)
                };
                getCustomerStorage().setItem(AUTH_STORAGE_KEY, JSON.stringify({ phone: authPhone, password: authPassword }));
                getCustomerStorage().setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
                setProfile(nextProfile);
                setDraft(nextProfile);
                setCustomerPhoneWalletId(authPhone);
                getCustomerStorage().setItem(SESSION_STORAGE_KEY, 'logged_in');
                setIsAuthenticated(true);
                setAuthError('');
                return;
            }
            const savedAuth = JSON.parse(getCustomerStorage().getItem(AUTH_STORAGE_KEY) || 'null');
            if (!savedAuth || savedAuth.phone !== authPhone || savedAuth.password !== authPassword) {
                setAuthError(isArabic ? 'رقم الهاتف أو كلمة المرور غير صحيحة' : 'Incorrect phone number or password');
                return;
            }
            getCustomerStorage().setItem(SESSION_STORAGE_KEY, 'logged_in');
            setIsAuthenticated(true);
            setAuthError('');
        } catch {
            setAuthError(isArabic ? 'تعذر تسجيل الدخول' : 'Unable to log in');
        } finally {
            setAuthLoading(false);
        }
    };

    const handleSignup = async () => {
        if (!isValidPhone(authPhone)) {
            setAuthError(isArabic ? 'الرقم غير صحيح' : 'Invalid phone number');
            return;
        }
        if (!/^[0-9]{6}$/.test(authPassword)) {
            setAuthError(isArabic ? 'الرمز السري يجب أن يتكون من 6 أرقام' : 'Password must contain exactly 6 digits');
            return;
        }
        if (authPassword !== confirmPassword) {
            setAuthError(isArabic ? 'الرمز السري وتأكيده غير متطابقين' : 'Passwords do not match');
            return;
        }
        setAuthLoading(true);
        try {
            await saveCustomerAccountToCloud({ phone: authPhone, password: authPassword, name: authName.trim() || profile.name });
            getCustomerStorage().setItem(AUTH_STORAGE_KEY, JSON.stringify({ phone: authPhone, password: authPassword }));
            const nextProfile = { ...profile, name: authName.trim() || profile.name, phone: authPhone, walletId: getPhoneWalletId(authPhone) };
            setProfile(nextProfile);
            setDraft(nextProfile);
            getCustomerStorage().setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
            setCustomerPhoneWalletId(authPhone);
            getCustomerStorage().setItem(SESSION_STORAGE_KEY, 'logged_in');
            setIsAuthenticated(true);
            setAuthError('');
        } catch (error) {
            setAuthError(error?.message === 'PHONE_ALREADY_REGISTERED'
                ? (isArabic ? 'عذراً هذا الرقم مسجل من قبل.' : 'Sorry, this phone number is already registered.')
                : (isArabic ? 'تعذر إنشاء الحساب' : 'Unable to create the account'));
        } finally {
            setAuthLoading(false);
        }
    };

    if (!isAuthenticated) {
        return (
            <section className="min-h-[70vh] bg-brand-gray px-4 pt-2 pb-5 dark:bg-[#0f1218] sm:px-6 sm:pt-3 sm:pb-8" dir={isArabic ? 'rtl' : 'ltr'}>
                <div className="mx-auto max-w-3xl">
                    <div className="rounded-[22px] border border-gray-100 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#1c1c1e] sm:p-7">
                        <h1 className="text-center text-xl font-black text-gray-900 dark:text-white sm:text-2xl">
                            {authMode === 'login' ? (isArabic ? 'قم بتسجيل الدخول إلى حسابك' : 'Log in to your account') : (isArabic ? 'إنشاء حساب جديد' : 'Create a new account')}
                        </h1>

                        <div className="mt-6 space-y-3">
                            {authMode === 'signup' && (
                                <input
                                    type="text"
                                    value={authName}
                                    onChange={event => setAuthName(event.target.value)}
                                    placeholder={isArabic ? 'الاسم' : 'Name'}
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-right text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-green-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                />
                            )}
                            <input
                                type="tel"
                                inputMode="numeric"
                                value={authPhone}
                                onChange={handleAuthPhoneChange}
                                maxLength={9}
                                placeholder={isArabic ? 'رقم الهاتف' : 'Phone number'}
                                pattern="7(7|3|8|1|0|2)[0-9]{7}"
                                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-right text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-green-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                dir="ltr"
                            />

                            {authMode === 'login' ? (
                                <>
                                    <div className="relative">
                                        <input
                                            type={showAuthPassword ? 'text' : 'password'}
                                            inputMode="numeric"
                                            maxLength={6}
                                            value={authPassword}
                                            onChange={event => { setAuthPassword(event.target.value.replace(/[^0-9]/g, '').slice(0, 6)); setAuthError(''); }}
                                            placeholder={isArabic ? 'كلمة المرور' : 'Password'}
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 py-3 pl-11 pr-3 text-right text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-green-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                        />
                                        <button type="button" onClick={() => setShowAuthPassword(value => !value)} aria-label={showAuthPassword ? (isArabic ? 'إخفاء كلمة المرور' : 'Hide password') : (isArabic ? 'إظهار كلمة المرور' : 'Show password')} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-500 transition hover:bg-gray-200 hover:text-blue-600 dark:hover:bg-white/10 dark:hover:text-blue-400">
                                            {showAuthPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                                        </button>
                                    </div>
                                    <button type="button" disabled={authLoading} onClick={handleLogin} className="w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-black text-white transition-colors hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60">
                                        {isArabic ? 'تسجيل دخول' : 'Log in'}
                                    </button>
                                    <button type="button" onClick={() => showAuthMode('signup')} className="w-full pt-1 text-sm font-black text-green-600 hover:text-green-700 dark:text-green-400">
                                        {isArabic ? 'إنشاء حساب جديد' : 'Create a new account'}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <div className="grid gap-3 sm:grid-cols-2" dir="rtl">
                                        <input
                                            type="password"
                                            inputMode="numeric"
                                            maxLength={6}
                                            value={authPassword}
                                            onChange={event => { setAuthPassword(event.target.value.replace(/[^0-9]/g, '').slice(0, 6)); setAuthError(''); }}
                                            placeholder={isArabic ? 'الرمز السري' : 'Password'}
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-right text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-green-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                        />
                                        <input
                                            type="password"
                                            inputMode="numeric"
                                            maxLength={6}
                                            value={confirmPassword}
                                            onChange={event => { setConfirmPassword(event.target.value.replace(/[^0-9]/g, '').slice(0, 6)); setAuthError(''); }}
                                            placeholder={isArabic ? 'تأكيد الرمز' : 'Confirm password'}
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-right text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-green-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                        />
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button type="button" disabled={authLoading} onClick={handleSignup} className="flex-1 rounded-xl bg-green-600 px-4 py-3 text-sm font-black text-white transition-colors hover:bg-green-700 disabled:cursor-wait disabled:opacity-60">
                                            {isArabic ? 'تأكيد' : 'Confirm'}
                                        </button>
                                        <button type="button" onClick={() => showAuthMode('login')} className="rounded-xl px-4 py-3 text-sm font-black text-red-500 hover:bg-red-50 dark:hover:bg-red-400/10">
                                            {isArabic ? 'إلغاء' : 'Cancel'}
                                        </button>
                                    </div>
                                </>
                            )}

                            {authError && <p className="text-center text-xs font-bold text-red-500" aria-live="polite">{authError}</p>}
                        </div>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="flex min-h-[70vh] flex-col bg-brand-gray px-4 pt-2 pb-5 dark:bg-[#0f1218] sm:px-6 sm:pt-3 sm:pb-8" dir={isArabic ? 'rtl' : 'ltr'}>
            <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
                <div className="flex min-h-[92px] items-center justify-between gap-4 rounded-[22px] border border-gray-100 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-[#1c1c1e] sm:min-h-[108px] sm:px-6">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-50 dark:bg-white/5 sm:h-20 sm:w-20">
                            <img src={profile.avatar} alt={isArabic ? 'صورة الحساب' : 'Account avatar'} className="h-full w-full object-contain" />
                        </div>
                        <div className="min-w-0 text-right">
                            <h1 className="text-lg font-black leading-[1.8] text-gray-900 dark:text-white sm:text-xl">{profile.name}</h1>
                            <p className="mt-[9px] truncate text-xs font-bold leading-relaxed text-gray-500 dark:text-gray-400 sm:text-sm" dir="ltr">
                                {profile.phone || (isArabic ? 'لم يتم تسجيل رقم الهاتف' : 'Phone number not registered')}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={openEditor}
                        aria-label={isArabic ? 'تعديل بيانات الحساب' : 'Edit account details'}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition-colors hover:bg-blue-100 dark:bg-blue-400/10 dark:text-blue-400 dark:hover:bg-blue-400/20 sm:h-11 sm:w-11"
                    >
                        <Pencil size={22} strokeWidth={2.5} />
                    </button>
                </div>

                <section className="mt-4 overflow-hidden rounded-[22px] border border-emerald-200 bg-white shadow-sm dark:border-emerald-400/25 dark:bg-[#1c1c1e]">
                    <button type="button" onClick={() => setWalletExpanded(value => !value)} className="flex w-full items-center justify-between gap-3 bg-emerald-50/60 px-4 py-3 text-right transition dark:bg-emerald-400/5" aria-expanded={walletExpanded}>
                        <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300"><Wallet size={20} strokeWidth={2.4} /></span>
                            <span className="min-w-0">
                                <span className="block text-sm font-black text-gray-900 dark:text-white">{isArabic ? 'محفظتي' : 'My wallet'}</span>
                                <span className="block text-[10px] font-bold text-gray-400">{isArabic ? 'اضغط لعرض بيانات المحفظة' : 'Tap to view wallet details'}</span>
                            </span>
                        </div>
                        <span dir="ltr" className="shrink-0 text-sm font-black tabular-nums text-emerald-600 dark:text-emerald-300">$ {Math.round(convertPrice(Number(wallet?.balance || 0), activeCurrency)).toLocaleString('en-US')}</span>
                    </button>
                    {walletExpanded && (
                        <div className="border-t border-emerald-100 px-4 pb-4 pt-3 dark:border-emerald-400/15">
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-center dark:border-emerald-400/25 dark:bg-emerald-400/10">
                                <p className="text-[10px] font-black text-emerald-800 dark:text-emerald-200">{isArabic ? 'رصيد المحفظة الحالي' : 'Current wallet balance'}</p>
                                <p dir="ltr" className="mt-1 font-mono text-3xl font-black text-emerald-600 dark:text-emerald-300">{Math.round(convertPrice(Number(wallet?.balance || 0), activeCurrency)).toLocaleString('en-US')}</p>
                                <p className="mt-1 text-[10px] font-black text-emerald-700/75 dark:text-emerald-200/75">{activeCurrency === 'SAR' ? (isArabic ? 'ريال سعودي' : 'SAR') : (isArabic ? 'ريال يمني' : 'YER')}</p>
                            </div>
                            <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 p-3 dark:border-emerald-400/25">
                                <ShieldCheck size={18} className="mt-0.5 shrink-0 text-emerald-500" />
                                <div>
                                    <p className="text-xs font-black text-gray-900 dark:text-white">{isArabic ? 'محفظتك مؤمنة' : 'Your wallet is secured'}</p>
                                    <p className="mt-0.5 text-[10px] font-bold text-gray-400">{isArabic ? `رقم الهاتف ${profile.phone} مرتبط ومحمي بكلمة المرور.` : `Phone number ${profile.phone} is linked and protected by your password.`}</p>
                                </div>
                            </div>
                            <div className="mt-3 flex items-start gap-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
                                <Gift size={17} className="mt-0.5 shrink-0 text-emerald-500" />
                                <div>
                                    <p className="text-xs font-black text-gray-900 dark:text-white">{isArabic ? 'مكافآت المحفظة' : 'Wallet rewards'}</p>
                                    <p className="mt-0.5 text-[10px] font-bold leading-5 text-gray-500 dark:text-gray-300">{isArabic ? 'تُضاف مكافأة المتجر تلقائياً عند اكتمال الطلب وتسليمه بنجاح.' : 'Store rewards are added automatically when an order is completed and delivered.'}</p>
                                    <p className="text-[10px] font-bold text-gray-400">{isArabic ? `قيمة المكافأة الحالية: ${Math.max(0, Number(walletSettings.defaultReward || 0)).toLocaleString('en-US')} ريال يمني / ${Math.round(Math.max(0, Number(walletSettings.defaultReward || 0)) / 140).toLocaleString('en-US')} ريال سعودي` : `Current reward: ${Math.max(0, Number(walletSettings.defaultReward || 0)).toLocaleString('en-US')} YER / ${Math.round(Math.max(0, Number(walletSettings.defaultReward || 0)) / 140).toLocaleString('en-US')} SAR`}</p>
                                </div>
                            </div>
                        </div>
                    )}
                </section>

                <section className="mt-4 rounded-[22px] border border-cyan-200 bg-white p-4 shadow-sm dark:border-cyan-400/25 dark:bg-[#1c1c1e] sm:p-5">
                    <form onSubmit={searchForOrder} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={trackingInvoice}
                            onChange={event => { setTrackingInvoice(event.target.value.replace(/[^0-9٠-٩#\s]/g, '')); setTrackingError(''); setTrackingOrder(null); }}
                            placeholder={isArabic ? 'ادخل رقم الطلب لتتبع طلبك' : 'Enter the order number to track your order'}
                            className="h-11 flex-1 rounded-xl border border-cyan-200 bg-cyan-50/50 px-3 text-center text-sm font-black text-gray-900 outline-none placeholder:text-cyan-500 focus:border-cyan-500 dark:border-cyan-400/25 dark:bg-cyan-400/10 dark:text-white"
                        />
                        <button type="submit" disabled={trackingLoading || !trackingInvoice.trim()} className="h-11 rounded-xl bg-cyan-600 px-5 text-sm font-black text-white transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50">
                            {trackingLoading ? (isArabic ? 'جاري البحث...' : 'Searching...') : (isArabic ? 'تتبع الطلب' : 'Track order')}
                        </button>
                    </form>
                    {trackingError && <p className="mt-2 text-center text-xs font-bold text-red-500" aria-live="polite">{trackingError}</p>}
                    {trackingOrder && (() => {
                        const status = orderStatusKey(trackingOrder.status);
                        const currentStep = ['new', 'processing', 'shipping', 'completed'].indexOf(status);
                        const stages = [
                            { key: 'new', label: isArabic ? 'قيد المراجعة' : 'Under review', icon: CheckCircle2, activeTone: 'border-orange-500 bg-orange-50 text-orange-600 dark:bg-orange-400/15 dark:text-orange-300', lineTone: 'bg-orange-400' },
                            { key: 'processing', label: isArabic ? 'قيد التجهيز' : 'Preparing', icon: Package, activeTone: 'border-purple-500 bg-purple-50 text-purple-600 dark:bg-purple-400/15 dark:text-purple-300', lineTone: 'bg-purple-400' },
                            { key: 'shipping', label: isArabic ? 'قيد التوصيل' : 'Out for delivery', icon: Truck, activeTone: 'border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300', lineTone: 'bg-blue-400' },
                            { key: 'completed', label: isArabic ? 'مكتمل' : 'Completed', icon: MapPin, activeTone: 'border-green-500 bg-green-50 text-green-600 dark:bg-green-400/15 dark:text-green-300', lineTone: 'bg-green-400' }
                        ];
                        return <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 px-2 py-4 dark:border-white/10 dark:bg-white/5" aria-live="polite">
                            <div className="flex items-start" dir="rtl">
                                {stages.map((stage, index) => {
                                    const StageIcon = stage.icon;
                                    const active = index <= currentStep;
                                    return <div key={stage.key} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
                                        {index < stages.length - 1 && <span className={`absolute right-1/2 top-4 h-0.5 w-full ${index < currentStep ? stages[index].lineTone : 'bg-slate-200 dark:bg-white/10'}`} />}
                                        <span className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 ${active ? stages[index].activeTone : 'border-slate-200 bg-white text-slate-300 dark:border-white/10 dark:bg-[#1c1c1e] dark:text-slate-500'}`}><StageIcon size={14} /></span>
                                        <span className={`mt-2 whitespace-nowrap text-[9px] font-black ${active ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'}`}>{stage.label}</span>
                                    </div>;
                                })}
                            </div>
                        </div>;
                    })()}
                </section>

                {isEditing && (
                    <div className="mt-4 rounded-[22px] border border-blue-100 bg-white p-4 shadow-sm dark:border-blue-400/20 dark:bg-[#1c1c1e] sm:p-5">
                        <div className="mb-4 flex items-center justify-between">
                            <h2 className="text-base font-black text-gray-900 dark:text-white">
                                {isArabic ? 'تعديل بيانات الحساب' : 'Edit account details'}
                            </h2>
                            <button type="button" onClick={closeEditor} aria-label={isArabic ? 'إغلاق' : 'Close'} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1.5">
                                <span className="relative -translate-x-[5px] block text-xs font-black text-gray-600 dark:text-gray-300">{isArabic ? 'الاسم' : 'Name'}</span>
                                <input
                                    type="text"
                                    value={draft.name}
                                    onChange={event => setDraft(previous => ({ ...previous, name: event.target.value }))}
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                />
                            </label>
                            <label className="space-y-1.5">
                                <span className="relative -translate-x-[5px] block text-xs font-black text-gray-600 dark:text-gray-300">{isArabic ? 'رقم الهاتف' : 'Phone number'}</span>
                                <div className="relative">
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        value={draft.phone}
                                        onChange={handlePhoneChange}
                                        maxLength={9}
                                        placeholder={isArabic ? 'أدخل رقم الهاتف' : 'Enter phone number'}
                                        className={`w-full rounded-xl border bg-gray-50 py-2.5 pl-11 pr-3 text-right text-sm font-bold leading-relaxed text-gray-900 outline-none focus:border-blue-500 dark:bg-white/5 dark:text-white ${phoneHasValue && !phoneIsValid ? 'border-red-400 dark:border-red-400' : phoneIsValid ? 'border-green-500 dark:border-green-500' : 'border-gray-200 dark:border-white/10'}`}
                                        dir="ltr"
                                    />
                                    {phoneHasValue && (
                                        <span className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${phoneIsValid ? 'text-green-500' : 'text-red-500'}`}>
                                            {phoneIsValid ? <CheckCircle2 size={20} strokeWidth={2.5} /> : <XCircle size={20} strokeWidth={2.5} />}
                                        </span>
                                    )}
                                </div>
                                {phoneHasValue && !phoneIsValid && (
                                    <span aria-live="polite" className="block text-[11px] font-bold text-red-500">
                                        {isArabic ? 'الرقم غير صحيح' : 'Invalid phone number'}
                                    </span>
                                )}
                            </label>
                        </div>

                        <div className="mt-3 block space-y-1.5">
                            {draft.phone !== profile.phone && (
                                <label className="mb-3 block space-y-1.5">
                                    <span className="relative -translate-x-[5px] block text-xs font-black text-gray-600 dark:text-gray-300">{isArabic ? 'كلمة المرور الحالية' : 'Current password'}</span>
                                    <input
                                        type="password"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={currentPassword}
                                        onChange={event => { setCurrentPassword(event.target.value.replace(/[^0-9]/g, '').slice(0, 6)); setProfileError(''); }}
                                        placeholder={isArabic ? 'أدخل كلمة المرور الحالية' : 'Enter current password'}
                                        className="w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-center text-sm font-bold leading-[1.8] text-gray-900 outline-none focus:border-amber-500 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-white"
                                        dir="ltr"
                                    />
                                </label>
                            )}
                            <span className="relative -translate-x-[5px] block text-xs font-black text-gray-600 dark:text-gray-300">{isArabic ? 'كلمة المرور' : 'Password'}</span>
                            <div className="relative">
                                <input
                                    type={showProfilePassword ? 'text' : 'password'}
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={draft.password || ''}
                                    onChange={event => setDraft(previous => ({ ...previous, password: event.target.value.replace(/[^0-9]/g, '').slice(0, 6) }))}
                                    placeholder={isArabic ? 'أدخل 6 أرقام' : 'Enter 6 digits'}
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-11 pr-3 text-center text-sm font-bold leading-[1.8] text-gray-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                    dir="ltr"
                                />
                                <button type="button" onClick={() => setShowProfilePassword(value => !value)} aria-label={showProfilePassword ? (isArabic ? 'إخفاء كلمة المرور' : 'Hide password') : (isArabic ? 'إظهار كلمة المرور' : 'Show password')} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-500 transition hover:bg-gray-200 hover:text-blue-600 dark:hover:bg-white/10 dark:hover:text-blue-400">
                                    {showProfilePassword ? <EyeOff size={17} /> : <Eye size={17} />}
                                </button>
                            </div>
                        </div>
                        {profileError && <p aria-live="polite" className="mt-3 text-center text-xs font-bold text-red-500">{profileError}</p>}

                        <label className="hidden">
                            <Upload size={17} />
                            <span>{isArabic ? 'تغيير الصورة الشخصية' : 'Change profile picture'}</span>
                            <input type="file" accept="image/*" onChange={handleAvatarChange} className="sr-only" />
                        </label>

                        <div className="mt-4 flex justify-end gap-1">
                            <button type="button" onClick={closeEditor} className="rounded-xl px-4 py-2 text-xs font-black text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10">
                                {isArabic ? 'إلغاء' : 'Cancel'}
                            </button>
                            <button type="button" onClick={saveProfile} disabled={!phoneIsValid || profileSaving} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                                {profileSaving ? (isArabic ? 'جارٍ الحفظ...' : 'Saving...') : (isArabic ? 'حفظ' : 'Save')}
                            </button>
                        </div>
                    </div>
                )}

                <button type="button" onClick={handleLogout} className="mx-auto mt-auto mb-2 block w-fit rounded-lg bg-red-500/10 px-4 py-1.5 text-center text-sm font-black text-red-500 hover:bg-red-500/15 hover:text-red-600">
                    {isArabic ? 'تسجيل الخروج' : 'Log out'}
                </button>
            </div>
        </section>
    );
};

export default Account;
