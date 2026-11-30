import { Pencil } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const Account = () => {
    const { language } = useLanguage();
    const isArabic = language === 'ar';

    return (
        <section className="min-h-[70vh] bg-brand-gray px-4 py-5 dark:bg-[#0f1218] sm:px-6 sm:py-8" dir={isArabic ? 'rtl' : 'ltr'}>
            <div className="mx-auto max-w-3xl">
                <div className="flex min-h-[92px] items-center justify-between gap-4 rounded-[22px] border border-gray-100 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-[#1c1c1e] sm:min-h-[108px] sm:px-6">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-50 dark:bg-white/5 sm:h-20 sm:w-20">
                            <img src="/account-avatar.webp" alt={isArabic ? 'صورة الحساب' : 'Account avatar'} className="h-full w-full object-contain" />
                        </div>
                        <div className="min-w-0 text-right">
                            <h1 className="truncate text-lg font-black text-gray-900 dark:text-white sm:text-xl">عنفوان</h1>
                            <p className="mt-1 truncate text-xs font-bold text-gray-500 dark:text-gray-400 sm:text-sm">zzoomm737@gmail.com</p>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                        <span className="text-lg font-black text-gray-900 dark:text-white sm:text-xl">{isArabic ? 'حسابي' : 'My Account'}</span>
                        <button
                            type="button"
                            aria-label={isArabic ? 'تعديل بيانات الحساب' : 'Edit account details'}
                            className="flex h-9 w-9 items-center justify-center rounded-xl text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-400/10 sm:h-10 sm:w-10"
                        >
                            <Pencil size={20} strokeWidth={2.5} />
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default Account;
