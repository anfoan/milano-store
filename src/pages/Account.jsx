import { useState } from 'react';
import { Check, CheckCircle2, Pencil, Upload, X, XCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const PROFILE_STORAGE_KEY = 'milano_customer_profile';
const DEFAULT_PROFILE = {
    name: 'عنفوان',
    phone: '',
    avatar: '/account-avatar.webp'
};

const PHONE_PREFIXES = ['77', '73', '78', '71', '70', '72'];

const isValidPhone = (phone) => (
    phone.length === 9 && PHONE_PREFIXES.some(prefix => phone.startsWith(prefix))
);

const loadProfile = () => {
    if (typeof window === 'undefined') return DEFAULT_PROFILE;
    try {
        const saved = JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) || 'null');
        return saved && typeof saved === 'object'
            ? {
                ...DEFAULT_PROFILE,
                name: saved.name || DEFAULT_PROFILE.name,
                phone: saved.phone || '',
                avatar: saved.avatar || DEFAULT_PROFILE.avatar
            }
            : DEFAULT_PROFILE;
    } catch {
        return DEFAULT_PROFILE;
    }
};

const Account = () => {
    const { language } = useLanguage();
    const isArabic = language === 'ar';
    const [profile, setProfile] = useState(loadProfile);
    const [draft, setDraft] = useState(loadProfile);
    const [isEditing, setIsEditing] = useState(false);

    const openEditor = () => {
        setDraft(profile);
        setIsEditing(true);
    };

    const closeEditor = () => {
        setDraft(profile);
        setIsEditing(false);
    };

    const saveProfile = () => {
        const nextProfile = {
            ...draft,
            name: draft.name.trim() || DEFAULT_PROFILE.name,
            phone: draft.phone
        };
        if (!isValidPhone(nextProfile.phone)) return;
        setProfile(nextProfile);
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
        setIsEditing(false);
    };

    const handleAvatarChange = (event) => {
        const file = event.target.files?.[0];
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => setDraft(previous => ({ ...previous, avatar: reader.result }));
        reader.readAsDataURL(file);
    };

    const handlePhoneChange = (event) => {
        const phone = event.target.value.replace(/\D/g, '').slice(0, 9);
        setDraft(previous => ({ ...previous, phone }));
    };

    const phoneIsValid = isValidPhone(draft.phone);
    const phoneHasValue = draft.phone.length > 0;

    return (
        <section className="min-h-[70vh] bg-brand-gray px-4 pt-2 pb-5 dark:bg-[#0f1218] sm:px-6 sm:pt-3 sm:pb-8" dir={isArabic ? 'rtl' : 'ltr'}>
            <div className="mx-auto max-w-3xl">
                <div className="flex min-h-[92px] items-center justify-between gap-4 rounded-[22px] border border-gray-100 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-[#1c1c1e] sm:min-h-[108px] sm:px-6">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-50 dark:bg-white/5 sm:h-20 sm:w-20">
                            <img src={profile.avatar} alt={isArabic ? 'صورة الحساب' : 'Account avatar'} className="h-full w-full object-contain" />
                        </div>
                        <div className="min-w-0 text-right">
                            <h1 className="truncate text-lg font-black text-gray-900 dark:text-white sm:text-xl">{profile.name}</h1>
                            <p className="mt-1 truncate text-xs font-bold text-gray-500 dark:text-gray-400 sm:text-sm" dir="ltr">
                                {profile.phone || (isArabic ? 'لم يتم تسجيل رقم الهاتف' : 'Phone number not registered')}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={openEditor}
                        aria-label={isArabic ? 'تعديل بيانات الحساب' : 'Edit account details'}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-400/10 sm:h-11 sm:w-11"
                    >
                        <Pencil size={22} strokeWidth={2.5} />
                    </button>
                </div>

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
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm font-bold text-gray-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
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
                                        className={`w-full rounded-xl border bg-gray-50 py-2.5 pl-11 pr-3 text-right text-sm font-bold text-gray-900 outline-none focus:border-blue-500 dark:bg-white/5 dark:text-white ${phoneHasValue && !phoneIsValid ? 'border-red-400 dark:border-red-400' : phoneIsValid ? 'border-green-500 dark:border-green-500' : 'border-gray-200 dark:border-white/10'}`}
                                        dir="ltr"
                                    />
                                    {phoneHasValue && (
                                        <span className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${phoneIsValid ? 'text-green-500' : 'text-red-500'}`}>
                                            {phoneIsValid ? <CheckCircle2 size={20} strokeWidth={2.5} /> : <XCircle size={20} strokeWidth={2.5} />}
                                        </span>
                                    )}
                                </div>
                                {phoneHasValue && !phoneIsValid && (
                                    <span className="block text-[11px] font-bold text-red-500">
                                        {isArabic ? 'يجب أن يبدأ الرقم بـ 77 أو 73 أو 78 أو 71 أو 70 أو 72 وأن يتكون من 9 أرقام' : 'Use a valid 9-digit number starting with 77, 73, 78, 71, 70, or 72'}
                                    </span>
                                )}
                            </label>
                        </div>

                        <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-blue-200 bg-blue-50/60 px-3 py-2.5 text-xs font-black text-blue-700 hover:bg-blue-50 dark:border-blue-400/20 dark:bg-blue-400/10 dark:text-blue-300">
                            <Upload size={17} />
                            <span>{isArabic ? 'تغيير الصورة الشخصية' : 'Change profile picture'}</span>
                            <input type="file" accept="image/*" onChange={handleAvatarChange} className="sr-only" />
                        </label>

                        <div className="mt-4 flex justify-end gap-2">
                            <button type="button" onClick={closeEditor} className="rounded-xl px-4 py-2 text-xs font-black text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10">
                                {isArabic ? 'إلغاء' : 'Cancel'}
                            </button>
                            <button type="button" onClick={saveProfile} disabled={!phoneIsValid} className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                                <Check size={16} />
                                {isArabic ? 'حفظ' : 'Save'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
};

export default Account;
