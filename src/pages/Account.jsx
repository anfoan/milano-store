import { useLanguage } from '../context/LanguageContext';

const Account = () => {
    const { language } = useLanguage();
    const isArabic = language === 'ar';

    return (
        <section className="min-h-[70vh] bg-brand-gray dark:bg-[#0f1218] px-4 py-8 sm:px-6 sm:py-12" dir={isArabic ? 'rtl' : 'ltr'}>
            <div className="mx-auto flex min-h-[55vh] max-w-2xl items-center justify-center">
                <div className="w-full rounded-[28px] border border-gray-100 bg-white p-8 text-center shadow-sm dark:border-white/10 dark:bg-[#1c1c1e] sm:p-12">
                    <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-gray-50 dark:bg-white/5">
                        <img src="/account-avatar.webp" alt={isArabic ? 'حسابي' : 'My Account'} className="h-full w-full object-contain" />
                    </div>
                    <h1 className="text-2xl font-black text-gray-900 dark:text-white sm:text-3xl">
                        {isArabic ? 'حسابي' : 'My Account'}
                    </h1>
                    <p className="mt-3 text-sm font-bold text-gray-500 dark:text-gray-400">
                        {isArabic ? 'سيتم إضافة بياناتك الشخصية وخيارات الحساب هنا.' : 'Your personal details and account options will be added here.'}
                    </p>
                </div>
            </div>
        </section>
    );
};

export default Account;
