import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Nc41Logo } from '@/components/Nc41Logo';

export type LegalLang = 'en' | 'vi';

interface LegalLayoutProps {
  title: string;
  subtitle: string;
  lastUpdated: string;
  lang: LegalLang;
  onLangChange: (lang: LegalLang) => void;
  activePage: 'privacy' | 'terms';
  children: ReactNode;
}

export function LegalLayout({
  title,
  subtitle,
  lastUpdated,
  lang,
  onLangChange,
  activePage,
  children,
}: LegalLayoutProps) {
  return (
    <div className="min-h-dvh w-full bg-black text-white">
      {/* Sticky Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#262626] bg-black/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-[760px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="flex h-8 items-center gap-1.5 rounded-full border border-[#262626] bg-[#121212] px-3 text-xs font-medium text-white transition-colors hover:border-[#3A3A3A] hover:bg-[#1A1A1A]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{lang === 'en' ? 'Back to App' : 'Quay lại ứng dụng'}</span>
            </Link>
            <Link
              to="/"
              className="hidden items-center gap-2 text-sm font-semibold tracking-tight text-white sm:flex"
            >
              <Nc41Logo size="xs" />
              <span>NC41 Lab</span>
            </Link>
          </div>

          {/* Language Toggle (EN default for Google OAuth verification) */}
          <div
            className="flex items-center rounded-full border border-[#262626] bg-[#121212] p-0.5"
            role="group"
            aria-label={lang === 'en' ? 'Language switch' : 'Chọn ngôn ngữ'}
          >
            <button
              type="button"
              onClick={() => onLangChange('en')}
              className={`font-mono-tech rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                lang === 'en'
                  ? 'bg-white text-black'
                  : 'text-[#8A8A8A] hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onLangChange('vi')}
              className={`font-mono-tech rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                lang === 'vi'
                  ? 'bg-white text-black'
                  : 'text-[#8A8A8A] hover:text-white'
              }`}
            >
              VI
            </button>
          </div>
        </div>
      </header>

      {/* Main Readable Content */}
      <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <div className="mb-8 border-b border-[#262626] pb-6">
          <div className="mb-3 flex items-center gap-2.5 text-[#8A8A8A]">
            <Nc41Logo size="sm" />
            <span className="font-mono-tech text-[11px] uppercase tracking-widest">
              {lang === 'en' ? 'NC41 Lab · Legal' : 'NC41 Lab · Pháp lý'}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#A3A3A3]">
            {subtitle}
          </p>
          <p className="font-mono-tech mt-3 text-[11px] text-[#7A7A7A]">
            {lang === 'en' ? 'Last updated' : 'Cập nhật lần cuối'}:{' '}
            {lastUpdated}
          </p>
        </div>

        <article className="space-y-8 text-sm leading-7 text-[#D4D4D4]">
          {children}
        </article>

        {/* Legal Footer */}
        <footer className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-[#262626] pt-6 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <Link
              to="/privacy"
              className={
                activePage === 'privacy'
                  ? 'font-semibold text-white'
                  : 'text-[#8A8A8A] underline underline-offset-4 hover:text-white'
              }
            >
              {lang === 'en' ? 'Privacy Policy' : 'Chính sách quyền riêng tư'}
            </Link>
            <Link
              to="/terms"
              className={
                activePage === 'terms'
                  ? 'font-semibold text-white'
                  : 'text-[#8A8A8A] underline underline-offset-4 hover:text-white'
              }
            >
              {lang === 'en' ? 'Terms of Service' : 'Điều khoản dịch vụ'}
            </Link>
            <a
              href="mailto:nguyenphi1816@gmail.com"
              className="font-mono-tech text-[#8A8A8A] underline underline-offset-4 hover:text-white"
            >
              nguyenphi1816@gmail.com
            </a>
          </div>
          <Link
            to="/"
            className="font-mono-tech text-xs text-[#8A8A8A] hover:text-white"
          >
            ← NC41 Lab
          </Link>
        </footer>
      </main>
    </div>
  );
}
