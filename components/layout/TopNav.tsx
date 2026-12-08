import React from 'react';
import { User } from 'lucide-react';
import { useLanguage } from '../../features/i18n/LanguageContext';
import { LanguageSwitcher } from './LanguageSwitcher';

export interface TopNavProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  isAuthenticated?: boolean;
}

/**
 * S1 Landing Page top navigation matching the QueuePulse Clinical Clarity design.
 * Rendered exclusively on the marketing landing page (/).
 */
export function TopNav({
  currentPath,
  onNavigate,
  isAuthenticated = false,
}: TopNavProps) {
  const { isBn, t } = useLanguage();
  const isHome = currentPath === '/';

  const publicNavLinks = [
    {
      label: t('How It Works', 'কিভাবে কাজ করে'),
      targetId: 'how-it-works-section',
      href: '/#how-it-works-section',
    },
    {
      label: t('For Chambers', 'চেম্বারের সুবিধা'),
      targetId: 'for-chambers',
      href: '/#for-chambers',
    },
    {
      label: t('Live Demo', 'লাইভ ডেমো'),
      targetId: 'live-demo',
      href: '/#live-demo',
    },
    {
      label: t('FAQ', 'জিজ্ঞাসা'),
      targetId: 'faq-section',
      href: '/#faq-section',
    },
  ] as const;

  const handleAnchorClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    targetId: string,
  ) => {
    e.preventDefault();
    if (isHome && typeof document !== 'undefined') {
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    onNavigate('/');
  };

  return (
    <header className="sticky top-0 left-0 w-full z-50 bg-surface/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] print:hidden">
      <div className="h-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Brand Zone */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="flex items-center gap-2.5 shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <div className="w-10 h-10 rounded-xl bg-primary-container flex items-center justify-center text-on-primary shadow-sm shrink-0">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="7.5"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeDasharray="34 10"
                strokeLinecap="round"
              />
              <circle cx="8.2" cy="7.2" r="1.7" fill="currentColor" />
            </svg>
          </div>
          <div className="flex flex-col leading-none">
            <span className="font-display text-[20px] leading-[24px] tracking-tight text-primary font-bold whitespace-nowrap">
              QueuePulse
            </span>
            <span
              className={`text-[11px] leading-[14px] text-on-surface-variant font-medium mt-0.5 whitespace-nowrap ${
                isBn ? 'font-bengali' : ''
              }`}
            >
              {t('Chamber Queue System', 'চেম্বার কিউ সিস্টেম')}
            </span>
          </div>
        </a>

        {/* Center Navigation Links */}
        <nav
          aria-label={t('Primary navigation', 'প্রধান নেভিগেশন')}
          className="hidden lg:flex items-center gap-6"
        >
          {publicNavLinks.map((link) => (
            <a
              key={link.targetId}
              href={link.href}
              onClick={(e) => handleAnchorClick(e, link.targetId)}
              className="text-[13px] font-medium text-on-surface-variant hover:text-primary transition-colors py-2 whitespace-nowrap shrink-0"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <LanguageSwitcher compact className="sm:h-11" />
          {!isAuthenticated ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/sign-in')}
                className="hidden sm:inline-flex items-center justify-center h-11 px-4 rounded-xl bg-surface-container-lowest border border-outline-variant/35 text-on-surface text-[13px] font-semibold hover:bg-surface-container-high transition-all shadow-2xs whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t('Receptionist Login', 'রিসেপশনিস্ট লগইন')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/sign-up')}
                className="inline-flex items-center justify-center h-10 sm:h-11 px-3.5 sm:px-5 rounded-xl bg-primary-container text-on-primary text-xs sm:text-[13px] font-semibold hover:bg-primary transition-all shadow-sm whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t('Start Free Pilot', 'ফ্রি পাইলট শুরু করুন')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/sign-in')}
                aria-label={t('Staff Sign In', 'স্টাফ লগইন')}
                className="hidden sm:inline-flex h-11 w-11 rounded-full bg-primary text-on-primary items-center justify-center hover:bg-primary-container transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <User className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className="inline-flex items-center justify-center h-10 sm:h-11 px-4 sm:px-5 rounded-xl bg-primary-container text-on-primary text-xs sm:text-[13px] font-semibold hover:bg-primary transition-all shadow-sm whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t('Open Dashboard', 'ড্যাশবোর্ড খুলুন')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                aria-label={t('Staff Dashboard', 'স্টাফ ড্যাশবোর্ড')}
                className="inline-flex h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-primary text-on-primary items-center justify-center hover:bg-primary-container transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <User className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
