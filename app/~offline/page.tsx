"use client";

export default function OfflinePage() {
  return (
    <main
      dir="rtl"
      lang="ar"
      className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-12 text-gray-900 dark:bg-gray-950 dark:text-gray-100"
    >
      <section className="w-full max-w-lg space-y-6 rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <h1 className="text-2xl font-bold">أنت غير متصل بالإنترنت</h1>
        <p className="text-gray-700 dark:text-gray-300">
          أنت غير متصل بالإنترنت حالياً. يرجى التحقق من الاتصال والمحاولة مرة
          أخرى.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg bg-blue-700 px-5 py-3 font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          إعادة المحاولة
        </button>
      </section>
    </main>
  );
}
