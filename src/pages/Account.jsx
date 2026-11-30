import { useState } from 'react';
import { Check, Pencil, Upload, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const PROFILE_STORAGE_KEY = 'milano_customer_profile';
const DEFAULT_PROFILE = {
    name: 'عنفوان',
    email: 'zzoomm737@gmail.com',
    avatar: '/account-avatar.webp'
};

const loadProfile = () => {
    if (typeof window === 'undefined') return DEFAULT_PROFILE;
    try {
        const saved = JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) || 'null');
        return saved && typeof saved === 'object' ? { ...DEFAULT_PROFILE, ...saved } : DEFAULT_PROFILE;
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
            email: draft.email.trim() || DEFAULT_PROFILE.email
        };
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
                            <p className="mt-1 truncate text-xs font-bold text-gray-500 dark:text-gray-400 sm:text-sm">{profile.email}</p>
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
                                <span className="block text-xs font-black text-gray-600 dark:text-gray-300">{isArabic ? 'الاسم' : 'Name'}</span>
                                <input
                                    type="text"
                                    value={draft.name}
                                    onChange={event => setDraft(previous => ({ ...previous, name: event.target.value }))}
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm font-bold text-gray-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                />
                            </label>
                            <label className="space-y-1.5">
                                <span className="block text-xs font-black text-gray-600 dark:text-gray-300">{isArabic ? 'البريد الإلكتروني' : 'Email'}</span>
                                <input
                                    type="email"
                                    value={draft.email}
                                    onChange={event => setDraft(previous => ({ ...previous, email: event.target.value }))}
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm font-bold text-gray-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-white"
                                    dir="ltr"
                                />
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
                            <button type="button" onClick={saveProfile} className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700">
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
