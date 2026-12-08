import React, { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Footprints,
  Languages,
  Lock,
  PauseCircle,
  PhoneOff,
  PlayCircle,
  Printer,
  QrCode,
  ReceiptText,
  Redo2,
  RefreshCw,
  RotateCcw,
  ScanQrCode,
  Signal,
  SkipForward,
  Timer,
  Users,
  Wifi,
  Zap,
} from 'lucide-react';
import dhakaWaitingImg from '../src/assets/images/dhaka_waiting_lounge_1795887584526.jpg';
import familyCafeImg from '../src/assets/images/family_cafe_tracker_1795887586607.jpg';
import slipHandoverImg from '../src/assets/images/slip_handover_counter_1795887585249.jpg';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useLanguage } from '../features/i18n/LanguageContext';
import { extractPublicCodeInput } from '../features/navigation/router';
import { PublicCodeParamSchema } from '../lib/contracts/public';

export interface HomePageProps {
  onNavigate?: (path: string) => void;
  isAuthenticated?: boolean;
}

const DEMO_ROSTER = [
  {
    num: 12,
    nameEn: 'Mrs. Nasreen Akter',
    nameBn: 'নাসরিন আক্তার',
    shortNameEn: 'Nasreen Akter',
    shortNameBn: 'নাসরিন আক্তার',
    metaEn: '42y / F',
    metaBn: '৪২ব / মহিলা',
    noteEn: 'Follow-up consultation',
    noteBn: 'ফলো-আপ পরামর্শ',
  },
  {
    num: 13,
    nameEn: 'Mohammad Rahim',
    nameBn: 'মোহাম্মদ রহিম',
    shortNameEn: 'Mohammad Rahim',
    shortNameBn: 'মোহাম্মদ রহিম',
    metaEn: '51y / M',
    metaBn: '৫১ব / পুরুষ',
    noteEn: 'New consultation',
    noteBn: 'নতুন পরামর্শ',
  },
  {
    num: 14,
    nameEn: 'Sultana Begum',
    nameBn: 'সুলতানা বেগম',
    shortNameEn: 'Sultana Begum',
    shortNameBn: 'সুলতানা বেগম',
    metaEn: '36y / F',
    metaBn: '৩৬ব / মহিলা',
    noteEn: 'Report review',
    noteBn: 'রিপোর্ট দেখা',
  },
  {
    num: 15,
    nameEn: 'Anowar Hossain',
    nameBn: 'আনোয়ার হোসেন',
    shortNameEn: 'Anowar Hossain',
    shortNameBn: 'আনোয়ার হোসেন',
    metaEn: '60y / M',
    metaBn: '৬০ব / পুরুষ',
    noteEn: 'Follow-up consultation',
    noteBn: 'ফলো-আপ পরামর্শ',
  },
  {
    num: 16,
    nameEn: 'Farhana Chowdhury',
    nameBn: 'ফারহানা চৌধুরী',
    shortNameEn: 'Farhana Chowdhury',
    shortNameBn: 'ফারহানা চৌধুরী',
    metaEn: '29y / F',
    metaBn: '২৯ব / মহিলা',
    noteEn: 'New consultation',
    noteBn: 'নতুন পরামর্শ',
  },
  {
    num: 17,
    nameEn: 'Kamal Uddin',
    nameBn: 'কামাল উদ্দিন',
    shortNameEn: 'Kamal Uddin',
    shortNameBn: 'কামাল উদ্দিন',
    metaEn: '47y / M',
    metaBn: '৪৭ব / পুরুষ',
    noteEn: 'Report review',
    noteBn: 'রিপোর্ট দেখা',
  },
  {
    num: 18,
    nameEn: 'Kamrul Hasan',
    nameBn: 'কামরুল হাসান',
    shortNameEn: 'Kamrul Hasan',
    shortNameBn: 'কামরুল হাসান',
    metaEn: '34y / M',
    metaBn: '৩৪ব / পুরুষ',
    noteEn: 'General Medicine',
    noteBn: 'জেনারেল মেডিসিন',
  },
] as const;

const FAQ_ITEMS_EN = [
  {
    q: 'Do patients need an app or account?',
    a: 'No. They scan the QR code printed on their slip with any default phone camera. It opens a lightweight web page instantly. There is no Play Store or App Store download, no email registration, and no password required.',
  },
  {
    q: 'What hardware or printer is required for chambers?',
    a: 'Works on any computer, tablet, or smartphone running Chrome. Supports any standard 58mm or 80mm thermal ESC/POS receipt printer (Epson, Xprinter, Rongta, etc.) via USB, Bluetooth, or LAN, as well as standard laser desktop printers.',
  },
  {
    q: 'What happens if the clinic internet goes down or disconnects?',
    a: 'QueuePulse caches active tokens locally in the browser and displays a clear offline banner. Receptionists can continue advancing tokens offline and all changes will sync automatically to the cloud the moment the connection restores.',
  },
  {
    q: 'Is there complete support for Bangla language?',
    a: 'Yes! All serial numbers, tokens, thermal receipt prints, and patient screens are fully bilingual in Bengali and English. Receptionist audio chimes can also announce tokens in clear Bangla voice.',
  },
  {
    q: 'What is the patient data privacy policy?',
    a: 'QueuePulse never sells patient phone numbers, names, or clinical data. Public patient links never expose personal details — displaying only the chamber name, token number, currently serving serial, people ahead, and wait estimate.',
  },
] as const;

const FAQ_ITEMS_BN = [
  {
    q: 'রোগীদের কি কোনো অ্যাপ বা একাউন্টের প্রয়োজন আছে?',
    a: 'না। রোগীরা ফোনের সাধারণ ক্যামেরা দিয়ে প্রিন্ট করা স্লিপের QR কোড স্ক্যান করলেই তাৎক্ষণিক হালকা ওয়েব পেজ খুলে যাবে। কোনো অ্যাপ ডাউনলোড, ইমেইল রেজিস্ট্রেশন বা পাসওয়ার্ড লাগবে না।',
  },
  {
    q: 'চেম্বারের জন্য কোন হার্ডওয়্যার বা প্রিন্টার প্রয়োজন?',
    a: 'ক্রোম ব্রাউজার চলে এমন যেকোনো কম্পিউটার, ট্যাবলেট বা স্মার্টফোনে চলে। যেকোনো স্ট্যান্ডার্ড ৫৮ মিমি বা ৮০ মিমি থার্মাল ESC/POS প্রিন্টার (Epson, Xprinter, Rongta ইত্যাদি) এবং সাধারণ লেজার প্রিন্টার সাপোর্ট করে।',
  },
  {
    q: 'ক্লিনিকের ইন্টারনেট বন্ধ হয়ে গেলে বা বিচ্ছিন্ন হলে কী হবে?',
    a: 'কিউপালস ব্রাউজারে সক্রিয় সিরিয়াল সংরক্ষণ করে রাখে এবং স্পষ্ট অফলাইন স্ট্যাটাস দেখায়। ইন্টারনেট ফিরে এলেই সব তথ্য স্বয়ংক্রিয়ভাবে লাইভ সিঙ্ক হয়ে যায়।',
  },
  {
    q: 'এতে কি সম্পূর্ণ বাংলা ভাষার সাপোর্ট আছে?',
    a: 'হ্যাঁ! সব সিরিয়াল নম্বর, টোকেন স্লিপ, স্ট্যাটাস ব্যানার এবং রোগীর লাইভ স্ক্রিন সম্পূর্ণ বাংলা ও ইংরেজিতে কাজ করে।',
  },
  {
    q: 'রোগীর তথ্যের গোপনীয়তা নীতি কী?',
    a: 'কিউপালস কখনোই রোগীর ফোন নম্বর, নাম বা ক্লিনিকাল তথ্য বিক্রি বা পাবলিক লিংকে প্রকাশ করে না। পাবলিক স্ক্রিনে কেবল সিরিয়াল নম্বর, চলমান টোকেন, সামনে কতজন এবং আনুমানিক সময় দেখা যায়।',
  },
] as const;

export default function HomePage({
  onNavigate,
  isAuthenticated = false,
}: HomePageProps) {
  const { locale, isBn, t, n } = useLanguage();
  const [tokenInput, setTokenInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Synchronized Interactive Demo State shared by Hero Phone Mockups & Live Demo Section
  const [demoServing, setDemoServing] = useState(12);
  const [demoOnHold, setDemoOnHold] = useState(false);
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);

  const patientToken = 18;
  const currentEntry =
    DEMO_ROSTER[Math.min(DEMO_ROSTER.length - 1, Math.max(0, demoServing - 12))];
  const upcomingEntries = DEMO_ROSTER.filter((item) => item.num > demoServing).slice(
    0,
    3,
  );
  // Matches reference screenshot initial values: #12 serving, #18 token -> 5 ahead, 35-50 min
  const aheadCount = demoServing === 12 ? 5 : Math.max(0, patientToken - demoServing);
  const minEta = aheadCount * 7;
  const maxEta = aheadCount * 10;

  const faqItems = isBn ? FAQ_ITEMS_BN : FAQ_ITEMS_EN;

  const navigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(path);
    }
  };

  const scrollToSection = (id: string) => {
    if (typeof document !== 'undefined') {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleDemoNext = (skipped = false) => {
    setDemoOnHold(false);
    if (demoServing < patientToken) {
      const nextNum = demoServing + 1;
      setDemoServing(nextNum);
      setSyncToast(
        skipped
          ? t(
              `Skipped #${demoServing} and called #${nextNum}. Live update pushed to patient screens.`,
              `#${n(demoServing)} স্কিপ করে #${n(nextNum)} ডাকা হয়েছে। রোগীর স্ক্রিনে তাৎক্ষণিক আপডেট পৌঁছেছে।`,
            )
          : t(
              `Advancing serial to #${nextNum}. Live update pushed to patient phones.`,
              `সিরিয়াল #${n(nextNum)}-এ এগিয়েছে। রোগীর ফোনে লাইভ আপডেট পৌঁছেছে।`,
            ),
      );
    } else {
      setSyncToast(
        t(
          'Patient #18 is now entering consultation room.',
          'টোকেন #১৮ এখন ডাক্তারের চেম্বারে প্রবেশ করছেন।',
        ),
      );
    }
  };

  const handleDemoHold = () => {
    setDemoOnHold((prev) => {
      const next = !prev;
      setSyncToast(
        next
          ? t(
              `Token #${demoServing} placed on temporary Hold. Patient screen updated.`,
              `টোকেন #${n(demoServing)} সাময়িক অপেক্ষায় রাখা হয়েছে।`,
            )
          : t(
              `Resumed Token #${demoServing} inside chamber.`,
              `টোকেন #${n(demoServing)} পুনরায় চালু হয়েছে।`,
            ),
      );
      return next;
    });
  };

  const handleDemoReset = () => {
    setDemoServing(12);
    setDemoOnHold(false);
    setSyncToast(
      t('Demo serial reset to Token #12.', 'ডেমো সিরিয়াল টোকেন #১২-এ রিসেট হয়েছে।'),
    );
  };

  const handleTrackToken = (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractPublicCodeInput(tokenInput);
    const parsed = PublicCodeParamSchema.safeParse({ code: extracted });
    if (!parsed.success) {
      setLookupError(
        t(
          'Enter a valid 32-character slip code or /q/ link from your printed receipt.',
          'প্রিন্ট করা স্লিপের সঠিক ৩২-অক্ষরের কোড অথবা /q/ লিংক দিন।',
        ),
      );
      return;
    }
    setLookupError(null);
    navigate(`/q/${parsed.data.code}`);
  };

  return (
    <main
      lang={locale}
      className={`w-full bg-surface text-on-surface overflow-x-clip ${
        isBn ? 'font-bengali' : ''
      }`}
    >
      <div className="flex flex-col w-full">
        {/* Top Ambient Glow & Hero + Dual Phone Showcase */}
        <div className="relative w-full overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[480px] bg-gradient-to-b from-primary-fixed/30 via-primary/5 to-transparent rounded-full blur-3xl pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute top-96 -right-24 w-96 h-96 bg-secondary-fixed/25 rounded-full blur-3xl pointer-events-none"
          />

          {/* 1. Hero Section */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-20 w-full relative z-10">
            <div className="flex flex-col items-center text-center max-w-4xl mx-auto">
              {/* Top Badge */}
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-container-high text-primary text-[13px] font-semibold shadow-sm">
                <span className="w-2.5 h-2.5 rounded-full bg-primary-container" />
                <span className="tracking-wide">
                  {t(
                    'Healthcare Queue Platform • Bangladesh',
                    'হেলথকেয়ার কিউ প্ল্যাটফর্ম • বাংলাদেশ',
                  )}
                </span>
              </div>

              {/* Headline */}
              <h1 className="mt-5 font-display text-[36px] leading-[44px] sm:text-[48px] sm:leading-[56px] md:text-[54px] md:leading-[62px] text-on-surface tracking-tight font-extrabold [text-wrap:balance]">
                {t(
                  'Know your turn before you leave home.',
                  'বাড়ি থেকে বের হওয়ার আগেই জানুন আপনার সিরিয়াল।',
                )}
              </h1>

              {/* Accent Subtitle */}
              <p className="mt-2 text-xs text-primary font-semibold tracking-wide">
                {t(
                  'Live chamber serials & accurate arrival window from home',
                  'বাড়ি বসেই জানুন আপনার চেম্বার সিরিয়াল ও পৌঁছানোর সঠিক সময়',
                )}
              </p>

              {/* Subtext */}
              <p className="mt-3 text-base text-on-surface-variant max-w-2xl leading-relaxed">
                {t(
                  'Zero app downloads, zero account sign-ups for patients. Receptionists control a live serial board with one tap while patients track their estimated turn from anywhere via QR code.',
                  'রোগীদের জন্য কোনো অ্যাপ ডাউনলোড বা একাউন্ট খোলার ঝামেলা নেই। রিসেপশনিস্ট এক ট্যাপে লাইভ সিরিয়াল পরিচালনা করেন আর রোগীরা QR কোড স্ক্যান করে যেকোনো জায়গা থেকে আনুমানিক সময় দেখেন।',
                )}
              </p>

              {/* CTA Cluster */}
              <div className="mt-7 flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() =>
                    navigate(isAuthenticated ? '/dashboard' : '/sign-up')
                  }
                  className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl bg-primary-container text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-md hover:bg-primary transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span>
                    {isAuthenticated
                      ? t('Open Staff Dashboard', 'স্টাফ ড্যাশবোর্ড খুলুন')
                      : t('Start free pilot', 'ফ্রি পাইলট শুরু করুন')}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
                <a
                  href="#how-it-works-section"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('how-it-works-section');
                  }}
                  className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl border border-outline-variant/35 bg-surface-container-lowest text-on-surface text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-sm hover:bg-surface-container transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <PlayCircle
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t('See how it works', 'কিভাবে কাজ করে দেখুন')}</span>
                </a>
              </div>

              {/* Trust Highlights Strip */}
              <div className="mt-7 pt-3 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-on-surface-variant text-xs">
                <div className="flex items-center gap-1.5">
                  <Signal className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>
                    {t(
                      'Works on 2G/3G mobile networks',
                      '২জি/৩জি মোবাইল নেটওয়ার্কেও চলে',
                    )}
                  </span>
                </div>
                <span className="text-outline-variant" aria-hidden="true">
                  •
                </span>
                <div className="flex items-center gap-1.5">
                  <Printer className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>
                    {t(
                      'ESC/POS thermal printer ready',
                      'ESC/POS থার্মাল প্রিন্টার রেডি',
                    )}
                  </span>
                </div>
                <span className="text-outline-variant" aria-hidden="true">
                  •
                </span>
                <div className="flex items-center gap-1.5">
                  <Languages
                    className="h-4 w-4 text-primary"
                    aria-hidden="true"
                  />
                  <span>
                    {t(
                      'Full Bangla & English support',
                      'সম্পূর্ণ বাংলা ও ইংরেজি সাপোর্ট',
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Dual Realistic Phone Showcase with Sync Beam */}
            <div className="mt-14 relative w-full max-w-5xl mx-auto">
              <div
                aria-hidden="true"
                className="absolute inset-x-12 inset-y-8 bg-surface-container-high/60 rounded-3xl -z-10 blur-xl"
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-center justify-center relative">
                {/* Sync Beam Connector */}
                <div className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex-col items-center pointer-events-none">
                  <div className="bg-surface-container-lowest px-3.5 py-1.5 rounded-full shadow-md flex items-center gap-2 text-primary text-xs font-semibold border border-outline-variant/20">
                    <RefreshCw
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                    <span>
                      {t(
                        'Websocket Live Sync (<100ms)',
                        'লাইভ ওয়েবসকেট সিঙ্ক (<১০০মি.সে.)',
                      )}
                    </span>
                  </div>
                  <svg
                    className="w-24 h-12 text-primary"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 96 48"
                    aria-hidden="true"
                  >
                    <path
                      d="M 0 24 Q 48 0, 96 24"
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                      strokeWidth="2"
                    />
                  </svg>
                </div>

                {/* Mockup A: Receptionist Controller */}
                <div className="flex flex-col items-center">
                  <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-[13px] text-on-surface-variant font-medium">
                    <span className="w-2 h-2 rounded-full bg-primary-container" />
                    <span>
                      {t(
                        'Receptionist Tablet & Phone View',
                        'রিসেপশনিস্ট ট্যাবলেট ও ফোন ভিউ',
                      )}
                    </span>
                    <span className="text-xs bg-surface-container-high text-primary px-2.5 py-0.5 rounded-full font-semibold">
                      {t('Desk Controller', 'ডেস্ক কন্ট্রোলার')}
                    </span>
                  </div>

                  {/* Realistic Smartphone Frame */}
                  <div className="w-full max-w-[340px] bg-inverse-surface rounded-[40px] p-3 shadow-xl relative">
                    <div
                      aria-hidden="true"
                      className="absolute top-5 left-1/2 -translate-x-1/2 w-28 h-4 bg-inverse-surface rounded-b-xl z-30 flex items-center justify-center"
                    >
                      <div className="w-2.5 h-2.5 rounded-full bg-[#111c2b] mr-2" />
                      <div className="w-10 h-1 bg-[#1a293d] rounded-full" />
                    </div>

                    <div className="bg-surface rounded-[32px] overflow-hidden pt-7 pb-4 px-3 flex flex-col gap-3 min-h-[580px] text-left">
                      {/* Chamber Header */}
                      <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm flex items-center justify-between">
                        <div>
                          <p className="text-sm text-on-surface font-bold leading-tight">
                            {t("Dr. Karim's Chamber", 'ডা. করিমের চেম্বার')}
                          </p>
                          <p className="text-[11px] text-on-surface-variant mt-0.5">
                            {t(
                              'Mirpur 10, Dhaka • Room 2',
                              'মিরপুর ১০, ঢাকা • রুম ২',
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 bg-[#F0FDF4] px-2.5 py-0.5 rounded-full">
                          <span className="w-2 h-2 rounded-full bg-[#15803D]" />
                          <span className="text-[11px] text-[#15803D] font-semibold">
                            {demoOnHold
                              ? t('Hold', 'বিরতি')
                              : t('Live', 'লাইভ')}
                          </span>
                        </div>
                      </div>

                      {/* Big Now Serving Card */}
                      <div className="bg-surface-container-lowest p-4 rounded-xl shadow-sm relative overflow-hidden">
                        <div
                          aria-hidden="true"
                          className="absolute top-0 left-0 w-1.5 h-full bg-secondary-container"
                        />
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] tracking-wide uppercase text-secondary font-bold">
                            {t('NOW SERVING', 'বর্তমান রোগী')}
                          </span>
                          <div className="flex items-center gap-1 text-on-surface-variant text-[11px] font-mono tabular-nums">
                            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t('04:38', '০৪:৩৮')}</span>
                          </div>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-[32px] leading-tight text-on-surface font-extrabold tabular-nums">
                            #{n(demoServing)}
                          </span>
                          <span className="text-[15px] text-on-surface font-semibold truncate">
                            {isBn ? currentEntry.nameBn : currentEntry.nameEn}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 text-on-surface-variant text-xs">
                          <span className="bg-surface-container px-2 py-0.5 rounded text-[11px] font-medium">
                            {isBn ? currentEntry.metaBn : currentEntry.metaEn}
                          </span>
                          <span>
                            {isBn ? currentEntry.noteBn : currentEntry.noteEn}
                          </span>
                        </div>
                      </div>

                      {/* Massive Action Button */}
                      <button
                        type="button"
                        onClick={() => handleDemoNext(false)}
                        className="w-full min-h-[44px] px-4 bg-primary-container text-on-primary rounded-xl text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap shadow-sm hover:bg-primary transition-colors cursor-pointer active:scale-[0.98]"
                      >
                        <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('NEXT PATIENT', 'পরবর্তী রোগী ডাকুন')}</span>
                      </button>

                      {/* Auxiliary Controls */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleDemoHold}
                          className="min-h-[40px] px-3 bg-surface-container-lowest hover:bg-surface-container-low text-on-surface rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm cursor-pointer transition-colors"
                        >
                          <PauseCircle
                            className="h-4 w-4 text-error shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {demoOnHold
                              ? t('Resume', 'চালু করুন')
                              : t('Hold', 'অপেক্ষায় রাখুন')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDemoNext(true)}
                          className="min-h-[40px] px-3 bg-surface-container-lowest hover:bg-surface-container-low text-on-surface rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm cursor-pointer transition-colors"
                        >
                          <Redo2
                            className="h-4 w-4 text-secondary shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">{t('Skip', 'বাদ দিন')}</span>
                        </button>
                      </div>

                      {/* Live Waiting Roster Summary */}
                      <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm flex flex-col gap-2 mt-auto">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-on-surface">
                            {t('Queue Waiting List', 'অপেক্ষমাণ তালিকা')}
                          </span>
                          <span className="bg-surface-container-high text-primary px-2 py-0.5 rounded-full font-bold tabular-nums">
                            {t(
                              `${Math.max(0, 22 - demoServing)} waiting`,
                              `${n(Math.max(0, 22 - demoServing))} জন অপেক্ষায়`,
                            )}
                          </span>
                        </div>
                        {upcomingEntries.slice(0, 2).map((row, idx) => (
                          <div
                            key={row.num}
                            className="flex items-center justify-between py-1.5 bg-surface-container-low px-2.5 rounded text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-primary tabular-nums">
                                #{n(row.num)}
                              </span>
                              <span className="font-medium text-on-surface truncate">
                                {isBn ? row.shortNameBn : row.shortNameEn}
                              </span>
                            </div>
                            <span className="text-[11px] text-on-surface-variant shrink-0 tabular-nums">
                              {t(
                                `Est. ${idx === 0 ? 5 : 12}m`,
                                `আনু. ${n(idx === 0 ? 5 : 12)} মি.`,
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mockup B: Patient Live Serial Web Tracker */}
                <div className="flex flex-col items-center">
                  <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-[13px] text-on-surface-variant font-medium">
                    <span className="w-2 h-2 rounded-full bg-secondary-container" />
                    <span>
                      {t(
                        'Patient Live Web Tracker (No App Needed)',
                        'রোগীর লাইভ ওয়েব ট্র্যাকার (অ্যাপ ছাড়াই)',
                      )}
                    </span>
                    <span className="text-xs bg-surface-container-high text-primary px-2.5 py-0.5 rounded-full font-semibold">
                      {t('Mobile URL', 'মোবাইল লিংক')}
                    </span>
                  </div>

                  {/* Realistic Smartphone Frame */}
                  <div className="w-full max-w-[340px] bg-inverse-surface rounded-[40px] p-3 shadow-xl relative">
                    <div
                      aria-hidden="true"
                      className="absolute top-5 left-1/2 -translate-x-1/2 w-28 h-4 bg-inverse-surface rounded-b-xl z-30 flex items-center justify-center"
                    >
                      <div className="w-2.5 h-2.5 rounded-full bg-[#111c2b] mr-2" />
                      <div className="w-10 h-1 bg-[#1a293d] rounded-full" />
                    </div>

                    <div className="bg-surface rounded-[32px] overflow-hidden pt-7 pb-4 px-3 flex flex-col gap-3 min-h-[580px] text-left">
                      {/* Browser URL Micro-bar */}
                      <div className="bg-surface-container-high py-1.5 px-3 rounded-full flex items-center gap-1.5 text-[11px] text-on-surface-variant font-mono">
                        <Lock
                          className="h-3 w-3 text-primary shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">queuepulse.bd/t/dk10-18</span>
                        <span className="ml-auto text-[11px] text-primary font-bold font-sans shrink-0">
                          {t('Live', 'লাইভ')}
                        </span>
                      </div>

                      {/* Patient's Own Token Big Card */}
                      <div className="bg-primary text-on-primary p-4 rounded-xl shadow-md text-center">
                        <p className="text-[11px] uppercase tracking-wider text-on-primary-container font-semibold">
                          {t('YOUR TOKEN NUMBER', 'আপনার টোকেন নম্বর')}
                        </p>
                        <p className="font-mono text-[44px] leading-tight font-extrabold my-0.5 tabular-nums">
                          #{n(patientToken)}
                        </p>
                        <p className="text-sm font-semibold">
                          {t(
                            'Kamrul Hasan • General Medicine',
                            'কামরুল হাসান • জেনারেল মেডিসিন',
                          )}
                        </p>
                      </div>

                      {/* Now Serving Live Amber Panel */}
                      <div className="bg-secondary-fixed/60 p-3.5 rounded-xl shadow-sm text-on-secondary-fixed">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold tracking-wide">
                            {demoOnHold
                              ? t('Queue on Temporary Hold', 'সিরিয়াল সাময়িক বিরতিতে')
                              : t('Now Serving Inside', 'বর্তমান রোগী চলছে')}
                          </span>
                          <span className="w-2.5 h-2.5 rounded-full bg-secondary" />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-[24px] leading-tight font-extrabold text-on-surface tabular-nums">
                            {t(`#${demoServing} Called`, `#${n(demoServing)} ডাক পড়েছে`)}
                          </span>
                          <span className="text-[11px] bg-surface-container-lowest/90 px-2.5 py-1 rounded-md font-semibold text-on-surface shrink-0">
                            {t('In Chamber', 'ডাক্তারের রুমে')}
                          </span>
                        </div>
                      </div>

                      {/* Wait Metrics Tiles */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm text-center">
                          <span className="text-[11px] text-on-surface-variant font-medium">
                            {t('Patients Ahead', 'সামনে আছেন')}
                          </span>
                          <p className="text-lg text-primary font-extrabold mt-0.5 tabular-nums">
                            {t(`${aheadCount} Patients`, `${n(aheadCount)} জন`)}
                          </p>
                          <span className="text-[11px] text-on-surface-variant">
                            {t('Ahead of you', 'আপনার সিরিয়ালের আগে')}
                          </span>
                        </div>
                        <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm text-center">
                          <span className="text-[11px] text-on-surface-variant font-medium">
                            {t('Estimated Wait', 'আনুমানিক অপেক্ষা')}
                          </span>
                          <p className="text-lg text-secondary font-extrabold mt-0.5 tabular-nums">
                            {aheadCount === 0
                              ? t('Now!', 'এখনই!')
                              : t(`${minEta}–${maxEta} min`, `${n(minEta)}–${n(maxEta)} মি.`)}
                          </p>
                          <span className="text-[11px] text-on-surface-variant">
                            {t('Expected window', 'সম্ভাব্য সময়সীমা')}
                          </span>
                        </div>
                      </div>

                      {/* Advisory Notice Card */}
                      <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm text-xs mt-auto flex items-start gap-2">
                        <Footprints
                          className="h-4 w-4 text-primary shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="flex flex-col">
                          <span className="font-semibold text-on-surface text-[11px]">
                            {t('Chamber Notice', 'পরামর্শ')}
                          </span>
                          <p className="text-[11px] text-on-surface-variant mt-0.5 leading-snug">
                            {t(
                              'Please reach the chamber lobby once serial #16 is called. Updates stream live automatically.',
                              'সিরিয়াল #১৬ ডাক পড়লে চেম্বারে উপস্থিত হতে অনুরোধ করা যাচ্ছে। রিয়েল-টাইমে পেজটি আপডেট হবে।',
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Real-World Chamber Image Gallery Strip */}
        <section className="w-full bg-surface-container-low py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-9">
              <h2 className="font-display text-xl sm:text-2xl text-on-surface font-bold">
                {t(
                  'Built for busy polyclinics across Dhaka and beyond',
                  'ঢাকা ও সারা দেশের ব্যস্ত চেম্বার ও পলিক্লিনিকের জন্য তৈরি',
                )}
              </h2>
              <p className="text-sm text-on-surface-variant mt-1.5">
                {t(
                  'Replacing chaotic hallways with organized digital call boards.',
                  'অগোছালো অপেক্ষাকক্ষের বদলে সুশৃঙ্খল ডিজিটাল সিরিয়াল বোর্ড।',
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Photo Card 1 */}
              <div className="bg-surface-container-lowest rounded-xl overflow-hidden shadow-sm flex flex-col">
                <div className="h-48 w-full overflow-hidden relative bg-surface-container">
                  <img
                    src={dhakaWaitingImg}
                    alt={t(
                      'Organized doctor chamber waiting room in Dhanmondi, Dhaka with calm seated patients and a teal digital queue screen',
                      'ঢাকার ধানমন্ডিতে ডিজিটাল কিউ স্ক্রিনসহ সুশৃঙ্খল ডাক্তারের চেম্বার ও শান্ত অপেক্ষাকক্ষ',
                    )}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-3 left-3 bg-surface/95 backdrop-blur-md px-2.5 py-1 rounded-md text-[11px] font-semibold text-primary shadow-sm">
                    {t('Dhanmondi, Dhaka', 'ধানমন্ডি, ঢাকা')}
                  </span>
                </div>
                <div className="p-4 flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-on-surface">
                    {t('Calm Waiting Lounge', 'শান্ত অপেক্ষাকক্ষ')}
                  </h3>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    {t(
                      'Patients sit comfortably without crowding the reception counter or blocking chamber doors.',
                      'রিসেপশন কাউন্টার বা চেম্বারের দরজায় ভিড় না করেই রোগীরা আরামে বসতে পারেন।',
                    )}
                  </p>
                </div>
              </div>

              {/* Photo Card 2 */}
              <div className="bg-surface-container-lowest rounded-xl overflow-hidden shadow-sm flex flex-col">
                <div className="h-48 w-full overflow-hidden relative bg-surface-container">
                  <img
                    src={slipHandoverImg}
                    alt={t(
                      'Medical receptionist handing a 58mm printed QR queue slip to a senior patient at a clinic counter in Bangladesh',
                      'বাংলাদেশের ক্লিনিক কাউন্টারে প্রবীণ রোগীকে ৫৮ মিমি প্রিন্টেড QR স্লিপ হস্তান্তর করছেন রিসেপশনিস্ট',
                    )}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-3 left-3 bg-surface/95 backdrop-blur-md px-2.5 py-1 rounded-md text-[11px] font-semibold text-primary shadow-sm">
                    {t('Panthapath Medical Hub', 'পান্থপথ মেডিকেল হাব')}
                  </span>
                </div>
                <div className="p-4 flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-on-surface">
                    {t('2-Second Slip Handover', '২ সেকেন্ডে স্লিপ প্রিন্ট')}
                  </h3>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    {t(
                      'Instant ESC/POS thermal printing with printed Bangla guidelines and direct scan QR code.',
                      'বাংলা নির্দেশনা ও সরাসরি স্ক্যানযোগ্য QR কোডসহ তাৎক্ষণিক থার্মাল স্লিপ প্রিন্ট।',
                    )}
                  </p>
                </div>
              </div>

              {/* Photo Card 3 */}
              <div className="bg-surface-container-lowest rounded-xl overflow-hidden shadow-sm flex flex-col">
                <div className="h-48 w-full overflow-hidden relative bg-surface-container">
                  <img
                    src={familyCafeImg}
                    alt={t(
                      'Smiling Bangladeshi family in a nearby tea cafe checking their live QueuePulse doctor serial status on a smartphone',
                      'ক্লিনিকের পাশের ক্যাফেতে বসে স্মার্টফোনে লাইভ ডাক্তার সিরিয়াল দেখছেন একটি বাংলাদেশি পরিবার',
                    )}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-3 left-3 bg-surface/95 backdrop-blur-md px-2.5 py-1 rounded-md text-[11px] font-semibold text-primary shadow-sm">
                    {t('Freedom to Wait Anywhere', 'যেকোনো স্থানে অপেক্ষার সুবিধা')}
                  </span>
                </div>
                <div className="p-4 flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-on-surface">
                    {t('Zero Hallway Confinement', 'যেকোনো জায়গায় অপেক্ষার স্বাধীনতা')}
                  </h3>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    {t(
                      'Patients can wait in nearby tea shops, pharmacies, or cars until 2 tokens prior to their call.',
                      'ডাক পড়ার ২ সিরিয়াল আগ পর্যন্ত রোগীরা পাশের ক্যাফে, ফার্মেসি বা গাড়িতে অপেক্ষা করতে পারেন।',
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Three-Step How-It-Works Section */}
        <section
          id="how-it-works-section"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 w-full"
        >
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-[13px] text-primary uppercase font-bold tracking-wider">
              {t('HOW IT WORKS', 'সহজ ৩ ধাপ')}
            </span>
            <h2 className="font-display text-3xl sm:text-[32px] sm:leading-[40px] text-on-surface mt-2 font-bold">
              {t(
                'Zero training for staff. Zero apps for patients.',
                'স্টাফদের আলাদা ট্রেনিং লাগে না। রোগীদের অ্যাপ লাগে না।',
              )}
            </h2>
            <p className="text-base text-on-surface-variant mt-3">
              {t(
                'QueuePulse slots straight into your existing chamber routine without replacing current software or disrupting receptionist habits.',
                'আপনার চেম্বারের বর্তমান কাজের ধারা না বদলেই কিউপালস সরাসরি যুক্ত হয়ে যায়।',
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Step 1 */}
            <div className="bg-surface-container-lowest p-6 rounded-2xl shadow-sm flex flex-col gap-4 hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-xl bg-primary-container text-on-primary flex items-center justify-center font-mono text-xl font-bold">
                  {n(1)}
                </div>
                <span className="font-mono text-xs text-primary font-semibold bg-surface-container px-2.5 py-1 rounded-full">
                  {t('2 Seconds', '২ সেকেন্ড')}
                </span>
              </div>
              <div>
                <h3 className="text-base text-on-surface font-bold">
                  {t('Issue Token & QR Slip', 'টোকেন ও QR স্লিপ প্রিন্ট')}
                </h3>
                <p className="text-[11px] text-primary font-medium mt-0.5">
                  {t('Instant counter ticket creation', 'কাউন্টার থেকে দ্রুত স্লিপ তৈরি')}
                </p>
              </div>
              <p className="text-sm text-on-surface-variant leading-relaxed">
                {t(
                  'Receptionist enters patient name or phone number and prints a 58mm thermal slip in under 2 seconds. The paper contains a unique high-res QR code and serial token ID.',
                  'রিসেপশনিস্ট রোগীর নাম বা ফোন নম্বর দিয়ে ২ সেকেন্ডেই ৫৮ মিমি থার্মাল স্লিপ প্রিন্ট করেন, যাতে হাই-রেজোলিউশন QR কোড ও সিরিয়াল নম্বর থাকে।',
                )}
              </p>
              <div className="mt-auto bg-surface-container-low p-3 rounded-xl flex items-center gap-3">
                <ReceiptText
                  className="h-5 w-5 text-primary shrink-0"
                  aria-hidden="true"
                />
                <div className="flex flex-col">
                  <span className="font-mono text-xs font-bold text-on-surface">
                    {t('TOKEN #18', 'টোকেন #১৮')}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    {t(
                      'Printed on standard 58mm roll',
                      'স্ট্যান্ডার্ড ৫৮ মিমি থার্মাল রোলে প্রিন্ট',
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Step 2 */}
            <div className="bg-surface-container-lowest p-6 rounded-2xl shadow-sm flex flex-col gap-4 hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-xl bg-primary text-on-primary flex items-center justify-center font-mono text-xl font-bold">
                  {n(2)}
                </div>
                <span className="font-mono text-xs text-secondary font-semibold bg-surface-container px-2.5 py-1 rounded-full">
                  {t('Instant Scan', 'তাৎক্ষণিক স্ক্যান')}
                </span>
              </div>
              <div>
                <h3 className="text-base text-on-surface font-bold">
                  {t('Scan QR with Camera', 'ফোনের ক্যামেরায় QR স্ক্যান')}
                </h3>
                <p className="text-[11px] text-primary font-medium mt-0.5">
                  {t('Opens directly in browser', 'সরাসরি ব্রাউজারে ওপেন হয়')}
                </p>
              </div>
              <p className="text-sm text-on-surface-variant leading-relaxed">
                {t(
                  'Patient points any smartphone camera to scan; opens immediately in the default browser with zero app installation, zero Google account login, and zero OTP hassle.',
                  'যেকোনো স্মার্টফোনের ক্যামেরায় QR স্ক্যান করলেই ব্রাউজারে সাথে সাথে লাইভ পেজ খুলে যায় — কোনো অ্যাপ, লগইন বা OTP লাগে না।',
                )}
              </p>
              <div className="mt-auto bg-surface-container-low p-3 rounded-xl flex items-center gap-3">
                <ScanQrCode
                  className="h-5 w-5 text-primary shrink-0"
                  aria-hidden="true"
                />
                <div className="flex flex-col">
                  <span className="font-mono text-xs font-bold text-on-surface">
                    {t('No Play Store or App Store', 'কোনো অ্যাপ ডাউনলোড নয়')}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    {t(
                      'Under 5KB initial micro-payload',
                      'মাত্র ৫ কেবি-র কম ডেটায় লোড হয়',
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Step 3 */}
            <div className="bg-surface-container-lowest p-6 rounded-2xl shadow-sm flex flex-col gap-4 hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-xl bg-[#C25700] text-white flex items-center justify-center font-mono text-xl font-bold">
                  {n(3)}
                </div>
                <span className="font-mono text-xs text-[#15803D] font-semibold bg-surface-container px-2.5 py-1 rounded-full">
                  {t('Live Dynamic ETA', 'লাইভ সময় পূর্বাভাস')}
                </span>
              </div>
              <div>
                <h3 className="text-base text-on-surface font-bold">
                  {t('Watch Live From Anywhere', 'যেকোনো জায়গা থেকে লাইভ দেখুন')}
                </h3>
                <p className="text-[11px] text-secondary font-medium mt-0.5">
                  {t('Real-time queue movement', 'তাৎক্ষণিক সিরিয়াল আপডেট')}
                </p>
              </div>
              <p className="text-sm text-on-surface-variant leading-relaxed">
                {t(
                  'Patient sees dynamic wait time (35–50 mins) and heads to the clinic right when their turn approaches. Receptionists advance tokens with one touch from any tablet.',
                  'রোগী আনুমানিক সময় (৩৫–৫০ মিনিট) দেখে পালা কাছাকাছি এলেই চেম্বারে আসেন। রিসেপশনিস্ট এক ট্যাপেই সিরিয়াল এগিয়ে নেন।',
                )}
              </p>
              <div className="mt-auto bg-surface-container-low p-3 rounded-xl flex items-center gap-3">
                <Zap
                  className="h-5 w-5 text-secondary shrink-0"
                  aria-hidden="true"
                />
                <div className="flex flex-col">
                  <span className="font-mono text-xs font-bold text-on-surface">
                    {t('Auto-Refreshing Status', 'স্বয়ংক্রিয় আপডেট স্ট্যাটাস')}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    {t(
                      'Sound chime & visual call alerts',
                      'সাউন্ড অ্যালার্ট ও ভিজ্যুয়াল কল নোটিশ',
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Operational Advantage / For Chambers */}
        <section
          id="for-chambers"
          className="w-full bg-surface-container-lowest py-20"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto mb-14">
              <span className="text-[13px] text-primary uppercase font-bold tracking-wider">
                {t('OPERATIONAL ADVANTAGE', 'চেম্বারের সুবিধা')}
              </span>
              <h2 className="font-display text-3xl sm:text-[32px] sm:leading-[40px] text-on-surface mt-2 font-bold">
                {t(
                  'Engineered for Bangladeshi healthcare realities.',
                  'বাংলাদেশের চেম্বার ও ক্লিনিকের বাস্তবতা মাথায় রেখে তৈরি।',
                )}
              </h2>
              <p className="text-base text-on-surface-variant mt-3">
                {t(
                  'Tested in high-density Dhaka doctor chambers, where slow internet, thermal printers, and non-tech-savvy patients are the daily baseline.',
                  'ঢাকার ব্যস্ত চেম্বারগুলোর ধীর ইন্টারনেট, থার্মাল প্রিন্টার এবং সব বয়সী রোগীদের ব্যবহারের উপযোগী করে তৈরি।',
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {/* Benefit 1 */}
              <div className="bg-surface p-6 rounded-2xl shadow-sm flex flex-col gap-3">
                <div className="w-12 h-12 rounded-xl bg-surface-container-low text-primary flex items-center justify-center">
                  <Users className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base text-on-surface font-semibold leading-snug">
                  {t(
                    'Calmer Waiting Rooms & Zero Overcrowding',
                    'শান্ত অপেক্ষাকক্ষ ও অতিরিক্ত ভিড়মুক্ত পরিবেশ',
                  )}
                </h3>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Eliminates chaotic standing crowds in narrow clinic hallways. Patients arrive 10 minutes before their turn rather than waiting 3 hours early.',
                    'সরু করিডোরে দাঁড়িয়ে থাকার ভিড় দূর করে। রোগীরা ৩ ঘণ্টা আগে বসে না থেকে পালা আসার ১০ মিনিট আগে পৌঁছান।',
                  )}
                </p>
                <div className="mt-auto pt-2 text-[11px] text-primary font-medium">
                  {t(
                    'Reduces lobby congestion',
                    'চেম্বারে অতিরিক্ত ভিড় হ্রাস পায়',
                  )}
                </div>
              </div>

              {/* Benefit 2 */}
              <div className="bg-surface p-6 rounded-2xl shadow-sm flex flex-col gap-3">
                <div className="w-12 h-12 rounded-xl bg-surface-container-low text-secondary flex items-center justify-center">
                  <PhoneOff className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base text-on-surface font-semibold leading-snug">
                  {t(
                    'Fewer Repetitive Phone Calls',
                    'অপ্রয়োজনীয় ফোনকল ৮০% কমে যায়',
                  )}
                </h3>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Cuts repetitive "Has the doctor arrived?" and "Which serial is running now?" calls by over 80% because patients check the live link directly on their own phones.',
                    '‘ডাক্তার সাহেব কি বসেছেন?’ বা ‘কত সিরিয়াল চলছে?’ — এমন বারবার ফোনকল ৮০% কমিয়ে দেয়, কারণ রোগী নিজেই ফোনে লাইভ দেখতে পারেন।',
                  )}
                </p>
                <div className="mt-auto pt-2 text-[11px] text-secondary font-medium">
                  {t(
                    'Over 80% drop in desk inquiries',
                    'কাউন্টারে বারবার জিজ্ঞাসা কমে যায়',
                  )}
                </div>
              </div>

              {/* Benefit 3 */}
              <div className="bg-surface p-6 rounded-2xl shadow-sm flex flex-col gap-3">
                <div className="w-12 h-12 rounded-xl bg-surface-container-low text-primary flex items-center justify-center">
                  <Wifi className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base text-on-surface font-semibold leading-snug">
                  {t(
                    'Works Over Spotty 3G/4G Networks',
                    'দুর্বল ৩জি/৪জি নেটওয়ার্কেও দ্রুত চলে',
                  )}
                </h3>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Micro-payload architecture (<5KB) built to function smoothly on weak mobile data connections in regional or basement diagnostic centers.',
                    'মাত্র ৫ কেবি-র কম ডেটা ব্যবহার করে ডিজাইন করা হয়েছে, তাই বেসমেন্ট বা দুর্বল মোবাইল ইন্টারনেটেও দ্রুত লোড হয়।',
                  )}
                </p>
                <div className="mt-auto pt-2 text-[11px] text-primary font-medium">
                  {t(
                    'Ultra-lightweight page payload',
                    'দুর্বল ইন্টারনেটেও দ্রুত লোড হয়',
                  )}
                </div>
              </div>

              {/* Benefit 4 */}
              <div className="bg-surface p-6 rounded-2xl shadow-sm flex flex-col gap-3">
                <div className="w-12 h-12 rounded-xl bg-surface-container-low text-primary-container flex items-center justify-center">
                  <Printer className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base text-on-surface font-semibold leading-snug">
                  {t(
                    'Instant Thermal Printing & SMS Backup',
                    'তাৎক্ষণিক থার্মাল প্রিন্ট ও SMS ব্যাকআপ',
                  )}
                </h3>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Plugs into standard Epson, Xprinter, and POS thermal receipt units over USB, Bluetooth, or WiFi, with automated bilingual SMS token dispatch.',
                    'সাধারণ Epson, Xprinter ও POS থার্মাল প্রিন্টারে USB, ব্লুটুথ বা ওয়াইফাই-তে সরাসরি চলে এবং স্বয়ংক্রিয় বাংলা ও ইংরেজি SMS পাঠানো যায়।',
                  )}
                </p>
                <div className="mt-auto pt-2 text-[11px] text-primary font-medium">
                  {t(
                    'Thermal receipt & SMS ready',
                    'থার্মাল প্রিন্টার ও বাংলা SMS সুবিধা',
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Side-by-Side Mechanics Interactive Demo */}
        <section
          id="live-demo"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 w-full"
        >
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-[13px] text-primary uppercase font-bold tracking-wider">
              {t('SIDE-BY-SIDE MECHANICS', 'ইন্টারঅ্যাকটিভ ডেমো')}
            </span>
            <h2 className="font-display text-3xl sm:text-[32px] sm:leading-[40px] text-on-surface mt-2 font-bold">
              {t(
                'Two specialized interfaces. Perfectly synchronized.',
                'দুটি বিশেষায়িত ইন্টারফেস। নিখুঁতভাবে সিঙ্ক করা।',
              )}
            </h2>
            <p className="text-base text-on-surface-variant mt-3">
              {t(
                'Click the buttons on the receptionist panel below to watch the live serial board advance in real time.',
                'নিচের রিসেপশনিস্ট প্যানেলে বাটন চেপে দেখুন কিভাবে রোগীর স্ক্রিনে তাৎক্ষণিক সিরিয়াল আপডেট হয়।',
              )}
            </p>
          </div>

          <div className="bg-surface-container-low p-6 sm:p-10 rounded-3xl shadow-sm">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
              {/* Left: Interactive Receptionist Quick Control */}
              <div className="bg-surface-container-lowest p-6 rounded-2xl shadow-sm flex flex-col gap-4">
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-primary-container" />
                    <h3 className="text-base text-on-surface font-bold">
                      {t('Receptionist Quick Control', 'রিসেপশনিস্ট কুইক কন্ট্রোল')}
                    </h3>
                  </div>
                  <span className="font-mono text-xs bg-surface-container px-2.5 py-1 rounded text-primary font-bold">
                    {t('Active Chamber 1', 'সক্রিয় চেম্বার ১')}
                  </span>
                </div>

                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Tap to advance the live queue or place late arrivals on temporary hold. Any change propagates to all connected patient screens under 100ms.',
                    'লাইভ সিরিয়াল এগিয়ে নিতে বা দেরি হওয়া রোগীকে অপেক্ষায় রাখতে ট্যাপ করুন। প্রতিটি পরিবর্তন ১০০ মিলিসেকেন্ডের কম সময়ে সব রোগীর স্ক্রিনে পৌঁছে যায়।',
                  )}
                </p>

                {/* Active Inside Chamber Card */}
                <div className="bg-surface-container-low p-4 rounded-xl flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] text-secondary font-bold uppercase">
                      {t("NOW INSIDE DOCTOR'S CHAMBER", 'এখন ডাক্তারের কক্ষে আছেন')}
                    </span>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="font-mono text-3xl font-extrabold text-on-surface tabular-nums">
                        #{n(demoServing)}
                      </span>
                      <span className="text-sm text-on-surface font-semibold">
                        {isBn
                          ? currentEntry.shortNameBn
                          : currentEntry.shortNameEn}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs text-on-surface-variant font-medium">
                      {t('Elapsed Consult', 'পরামর্শের সময়কাল')}
                    </span>
                    <p className="font-mono text-base text-primary font-bold tabular-nums">
                      {t('04:38 min', '০৪:৩৮ মিনিট')}
                    </p>
                  </div>
                </div>

                {/* Controls */}
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleDemoNext(false)}
                    className="w-full min-h-[48px] px-5 bg-primary-container hover:bg-primary text-on-primary rounded-xl text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shadow-sm transition-all cursor-pointer"
                  >
                    <SkipForward className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('CALL NEXT PATIENT', 'পরবর্তী রোগী ডাকুন')}</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDemoHold}
                      className="min-h-[44px] px-3.5 bg-surface hover:bg-surface-container text-on-surface rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <PauseCircle
                        className="h-4 w-4 text-error shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {demoOnHold
                          ? t('Resume', 'চালু করুন')
                          : t('Hold', 'অপেক্ষায় রাখুন')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDemoReset}
                      className="min-h-[44px] px-3.5 bg-surface hover:bg-surface-container text-on-surface rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <RotateCcw
                        className="h-4 w-4 text-on-surface-variant shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">{t('Reset Demo Serial', 'ডেমো রিসেট করুন')}</span>
                    </button>
                  </div>
                </div>

                {/* Up Next Roster */}
                <div className="pt-2 flex flex-col gap-2">
                  <span className="text-xs font-semibold text-on-surface">
                    {t('Up Next in Roster:', 'পরবর্তী অপেক্ষমাণ তালিকা:')}
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {upcomingEntries.length > 0 ? (
                      upcomingEntries.map((row, idx) => (
                        <div
                          key={row.num}
                          className="flex items-center justify-between p-2.5 rounded-lg bg-surface text-xs"
                        >
                          <span className="font-mono font-bold text-primary tabular-nums">
                            #{n(row.num)} —{' '}
                            {isBn ? row.shortNameBn : row.shortNameEn}
                          </span>
                          <span className="text-on-surface-variant tabular-nums">
                            {t(
                              `Est. ${idx === 0 ? 4 : idx === 1 ? 12 : 20} min`,
                              `আনু. ${n(idx === 0 ? 4 : idx === 1 ? 12 : 20)} মিনিট`,
                            )}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="p-2.5 rounded-lg bg-surface text-xs text-on-surface-variant">
                        {t(
                          'All demo patients called! Press Reset Demo Serial to replay.',
                          'সব ডেমো রোগী ডাকা হয়েছে! আবার দেখতে রিসেট চাপুন।',
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Interactive Patient Live Web Tracker View */}
              <div className="bg-surface-container-lowest p-6 rounded-2xl shadow-sm flex flex-col gap-4">
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-secondary-container" />
                    <h3 className="text-base text-on-surface font-bold">
                      {t(
                        "Patient's Live Web Tracker View",
                        'রোগীর লাইভ ওয়েব ট্র্যাকার ভিউ',
                      )}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                    <span className="w-2 h-2 rounded-full bg-[#15803D]" />
                    <span>{t('Live Sync Active', 'লাইভ সিঙ্ক সক্রিয়')}</span>
                  </div>
                </div>

                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'This is what patient "Kamrul Hasan" (Token #18) sees on his phone in real time while waiting at a tea stall across the street.',
                    'রোগী "কামরুল হাসান" (টোকেন #১৮) রাস্তার পাশের চায়ের দোকানে অপেক্ষা করার সময় নিজের ফোনে ঠিক এই স্ক্রিনটি রিয়েল-টাইমে দেখতে পান।',
                  )}
                </p>

                {/* Assigned Token Card */}
                <div className="bg-surface-container p-5 rounded-2xl flex flex-col items-center text-center">
                  <span className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
                    {t('YOUR ASSIGNED TOKEN', 'আপনার নির্ধারিত টোকেন')}
                  </span>
                  <span className="font-mono text-5xl font-extrabold text-primary my-1 tabular-nums">
                    #{n(patientToken)}
                  </span>
                  <span className="text-sm font-semibold text-on-surface">
                    {t('Kamrul Hasan', 'কামরুল হাসান')}
                  </span>
                </div>

                {/* Live Changing Cards */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-surface-container-low p-4 rounded-xl text-center">
                    <span className="text-xs text-on-surface-variant">
                      {t('Now Serving', 'এখন চলছে')}
                    </span>
                    <p className="font-mono text-2xl font-bold text-secondary mt-1 tabular-nums">
                      #{n(demoServing)}
                    </p>
                    <span className="text-[11px] text-on-surface-variant">
                      {t('Dr. Karim Room 2', 'ডা. করিম রুম ২')}
                    </span>
                  </div>
                  <div className="bg-surface-container-low p-4 rounded-xl text-center">
                    <span className="text-xs text-on-surface-variant">
                      {t('Patients Ahead', 'সামনে আছেন')}
                    </span>
                    <p className="font-mono text-2xl font-bold text-primary mt-1 tabular-nums">
                      {n(aheadCount)}
                    </p>
                    <span className="text-[11px] text-on-surface-variant">
                      {t('Serial queue distance', 'সিরিয়ালের ব্যবধান')}
                    </span>
                  </div>
                </div>

                {/* Dynamic ETA Estimate */}
                <div className="bg-surface p-4 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Clock
                      className="h-5 w-5 text-secondary shrink-0"
                      aria-hidden="true"
                    />
                    <div className="flex flex-col text-left">
                      <span className="text-xs text-on-surface font-semibold">
                        {t('Dynamic Estimated Wait', 'আনুমানিক অপেক্ষার সময়')}
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        {t('Updated live from chamber speed', 'চেম্বারের গতির সাথে লাইভ আপডেট')}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`font-mono text-base font-bold tabular-nums ${
                      aheadCount === 0 ? 'text-secondary' : 'text-on-surface'
                    }`}
                  >
                    {demoOnHold
                      ? t('On Hold', 'বিরতিতে')
                      : aheadCount === 0
                        ? t('Your turn now!', 'আপনার ডাক পড়েছে!')
                        : t(`${minEta}–${maxEta} min`, `${n(minEta)}–${n(maxEta)} মিনিট`)}
                  </span>
                </div>

                {/* Sync Confirmation Toast */}
                {syncToast ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="bg-surface-container-high text-primary px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center justify-center gap-2"
                  >
                    <CheckCircle2
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{syncToast}</span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Patient Slip Direct Lookup Utility Bar (preserves #home-token-code) */}
          <div
            id="patient-lookup"
            className="mt-8 rounded-2xl bg-surface-container-lowest p-6 shadow-sm border border-outline-variant/20"
          >
            <div className="grid gap-5 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-5 space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  <span>{t('Patient Serial Lookup', 'রোগীর সিরিয়াল খুঁজুন')}</span>
                </div>
                <h3 className="text-base font-bold text-on-surface">
                  {t(
                    'Have a printed chamber slip?',
                    'হাতে প্রিন্ট করা চেম্বার স্লিপ আছে?',
                  )}
                </h3>
                <p className="text-xs text-on-surface-variant">
                  {t(
                    'Enter your 32-character slip code or /q/ link to open your live wait tracker.',
                    'সরাসরি লাইভ সিরিয়াল দেখতে স্লিপের ৩২-অক্ষরের কোড অথবা /q/ লিংক দিন।',
                  )}
                </p>
              </div>
              <form
                onSubmit={handleTrackToken}
                noValidate
                className="lg:col-span-7 flex flex-col gap-3 sm:flex-row sm:items-start"
              >
                <div className="flex-1 min-w-0">
                  <Input
                    id="home-token-code"
                    label={t('Slip Code or QR URL', 'স্লিপ কোড বা QR লিংক')}
                    value={tokenInput}
                    onChange={(e) => {
                      setTokenInput(e.target.value);
                      if (lookupError) setLookupError(null);
                    }}
                    placeholder={t(
                      '32-character hex code or /q/...',
                      '৩২-অক্ষরের কোড অথবা /q/...',
                    )}
                    autoComplete="off"
                    error={lookupError}
                  />
                </div>
                <div className="sm:pt-[26px]">
                  <Button type="submit" className="w-full sm:w-auto">
                    {t('Open Live Status', 'লাইভ স্ট্যাটাস দেখুন')}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* 6. Frequently Asked Questions */}
        <section
          id="faq-section"
          className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-20 w-full"
        >
          <div className="text-center mb-12">
            <span className="text-[13px] text-primary uppercase font-bold tracking-wider">
              {t('FREQUENTLY ASKED QUESTIONS', 'সচরাচর জিজ্ঞাসা')}
            </span>
            <h2 className="font-display text-3xl sm:text-[32px] sm:leading-[40px] text-on-surface mt-2 font-bold">
              {t(
                'Everything you need to know about QueuePulse.',
                'কিউপালস সম্পর্কে আপনার সব প্রশ্নের উত্তর।',
              )}
            </h2>
            <p className="text-sm text-on-surface-variant mt-2.5">
              {t(
                'Straightforward answers regarding clinic hardware, Bengali language compatibility, and patient privacy.',
                'ক্লিনিক হার্ডওয়্যার, বাংলা ভাষা সাপোর্ট এবং রোগীর তথ্যের গোপনীয়তা নিয়ে স্পষ্ট উত্তর।',
              )}
            </p>
          </div>

          <div className="flex flex-col gap-4">
            {faqItems.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="bg-surface-container-lowest rounded-xl p-5 shadow-sm"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between text-left gap-4 text-base text-on-surface font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 text-primary shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen ? (
                    <div className="pt-3 text-sm text-on-surface-variant leading-relaxed">
                      {item.a}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        {/* 7. Bottom Pilot Call-To-Action Banner */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-24 w-full">
          <div className="bg-primary text-on-primary rounded-3xl p-8 sm:p-14 relative overflow-hidden shadow-xl">
            <div
              aria-hidden="true"
              className="absolute -right-20 -top-20 w-80 h-80 bg-primary-fixed-dim/20 rounded-full blur-3xl pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="absolute -left-10 -bottom-10 w-60 h-60 bg-secondary-container/20 rounded-full blur-2xl pointer-events-none"
            />

            <div className="relative z-10 max-w-3xl flex flex-col gap-4">
              <span className="text-[11px] uppercase tracking-widest text-on-primary-container font-bold">
                {t(
                  'START STREAMLINING YOUR CHAMBER TODAY',
                  'ঝামেলামুক্ত চেম্বার ম্যানেজমেন্ট শুরু করুন',
                )}
              </span>
              <h2 className="font-display text-3xl sm:text-[40px] sm:leading-[48px] font-extrabold text-on-primary tracking-tight">
                {t(
                  'Transform your chamber waiting experience today.',
                  'আজই আপনার চেম্বারের অপেক্ষার অভিজ্ঞতা বদলে দিন।',
                )}
              </h2>
              <p className="text-base text-on-primary-container leading-relaxed max-w-2xl">
                {t(
                  'No setup fee, no long-term contracts. Quick 10-minute setup with your receptionist. We provide thermal printer configuration and staff guidance in Dhaka, Chittagong, Sylhet, and nationwide.',
                  'কোনো সেটআপ ফি বা দীর্ঘমেয়াদী চুক্তি নেই। রিসেপশনিস্টের সাথে মাত্র ১০ মিনিটেই চালু করুন। ঢাকা, চট্টগ্রাম, সিলেটসহ সারা দেশে থার্মাল প্রিন্টার কনফিগারেশন সাপোর্ট।',
                )}
              </p>

              <div className="mt-2 flex flex-col sm:flex-row items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    navigate(isAuthenticated ? '/dashboard' : '/sign-up')
                  }
                  className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl bg-surface text-primary text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-md hover:bg-surface-bright transition-colors cursor-pointer"
                >
                  <span>{t('Start Free Pilot', 'ফ্রি পাইলট শুরু করুন')}</span>
                  <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
                <a
                  href="tel:+8801912345678"
                  className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl bg-primary-container text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap hover:bg-primary/80 transition-colors"
                >
                  <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {t(
                      'Schedule 10-min Live Demo',
                      '১০ মিনিটের লাইভ ডেমো নিন',
                    )}
                  </span>
                </a>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-on-primary-container">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('14-day free pilot', '১৪ দিনের ফ্রি পাইলট')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {t(
                      'Any standard thermal printer',
                      'যেকোনো স্ট্যান্ডার্ড থার্মাল প্রিন্টার',
                    )}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {t('Bangla phone support', 'বাংলায় সরাসরি ফোন সাপোর্ট')}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer className="w-full bg-surface-container-low shadow-[0_-1px_8px_rgba(0,0,0,0.03)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-outline-variant/25">
              {/* Brand & Hotline */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-primary-container flex items-center justify-center text-on-primary shrink-0">
                    <svg
                      width="18"
                      height="18"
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
                  <span className="text-base text-primary font-bold">
                    QueuePulse
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Smart waiting room triage & OPD queue engine designed specifically for polyclinics, diagnostic centers, and individual specialist chambers across Bangladesh.',
                    'বাংলাদেশের পলিক্লিনিক, ডায়াগনস্টিক সেন্টার এবং বিশেষজ্ঞ ডাক্তারদের চেম্বারের জন্য বিশেষভাবে তৈরি স্মার্ট ওয়েটিং রুম ও সিরিয়াল সিস্টেম।',
                  )}
                </p>
                <div className="flex flex-col gap-0.5 mt-1">
                  <span className="text-[11px] text-on-surface-variant uppercase tracking-wider font-semibold">
                    {t(
                      'DHAKA CHAMBER SUPPORT HOTLINE',
                      'ঢাকা চেম্বার সাপোর্ট হটলাইন',
                    )}
                  </span>
                  <a
                    href="tel:+8801912345678"
                    className="font-mono text-lg font-bold text-primary hover:text-primary-container transition-colors"
                  >
                    {t('+880 1912-345678', '+৮৮০ ১৯১২-৩৪৫৬৭৮')}
                  </a>
                  <span className="text-xs text-on-surface-variant">
                    {t(
                      'Sat – Thu: 8:00 AM – 10:00 PM (BST)',
                      'শনি – বৃহঃ: সকাল ৮:০০ – রাত ১০:০০ (বাংলাদেশ সময়)',
                    )}
                  </span>
                </div>
              </div>

              {/* Product & Solutions */}
              <div className="flex flex-col gap-2">
                <h3 className="text-sm text-on-surface font-semibold">
                  {t('Product & Solutions', 'পণ্য ও সমাধান')}
                </h3>
                <nav
                  aria-label={t('Product links', 'পণ্যের লিংকসমূহ')}
                  className="flex flex-col gap-1"
                >
                  <a
                    href="#how-it-works-section"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('how-it-works-section');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('Doctor Chamber Display', 'ডাক্তার চেম্বার ডিসপ্লে')}
                  </a>
                  <a
                    href="#for-chambers"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('for-chambers');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('Multi-Doctor Polyclinics', 'মাল্টি-ডক্টর পলিক্লিনিক')}
                  </a>
                  <a
                    href="#live-demo"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('live-demo');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('Patient SMS Token Alert', 'রোগীর SMS টোকেন অ্যালার্ট')}
                  </a>
                  <a
                    href="#faq-section"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('faq-section');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('Bangla Audio Announcement', 'বাংলা অডিও অ্যানাউন্সমেন্ট')}
                  </a>
                </nav>
              </div>

              {/* Locations & Chambers */}
              <div className="flex flex-col gap-2">
                <h3 className="text-sm text-on-surface font-semibold">
                  {t('Locations & Chambers', 'অবস্থান ও চেম্বারসমূহ')}
                </h3>
                <div className="flex flex-col gap-2 text-xs text-on-surface-variant">
                  <span>
                    {t(
                      'Dhanmondi Medical Zone, Dhaka',
                      'ধানমন্ডি মেডিকেল জোন, ঢাকা',
                    )}
                  </span>
                  <span>
                    {t(
                      'Panthapath & Green Road Chambers',
                      'পান্থপথ ও গ্রিন রোড চেম্বারসমূহ',
                    )}
                  </span>
                  <span>
                    {t(
                      'Chittagong Medical College Hub',
                      'চট্টগ্রাম মেডিকেল কলেজ হাব',
                    )}
                  </span>
                  <span>
                    {t(
                      'Sylhet & Rajshahi Diagnostic Centers',
                      'সিলেট ও রাজশাহী ডায়াগনস্টিক সেন্টার',
                    )}
                  </span>
                </div>
              </div>

              {/* Trust & Compliance */}
              <div className="flex flex-col gap-2">
                <h3 className="text-sm text-on-surface font-semibold">
                  {t('Trust & Compliance', 'বিশ্বস্ততা ও সুরক্ষা')}
                </h3>
                <nav
                  aria-label={t('Trust and compliance links', 'নিরাপত্তা ও নীতিমালা লিংক')}
                  className="flex flex-col gap-1"
                >
                  <a
                    href="#faq-section"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('faq-section');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t(
                      'Privacy Notice & Data Security',
                      'গোপনীয়তা নীতি ও তথ্য সুরক্ষা',
                    )}
                  </a>
                  <a
                    href="#faq-section"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('faq-section');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('Chamber Service Agreement', 'চেম্বার সেবা চুক্তি')}
                  </a>
                  <a
                    href="tel:+8801912345678"
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('On-Site Hardware Installation', 'অন-সাইট হার্ডওয়্যার ইনস্টলেশন')}
                  </a>
                  <a
                    href="/sign-in"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate?.('/sign-in');
                    }}
                    className="text-xs text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {t('Staff Authentication Portal', 'স্টাফ লগইন পোর্টাল')}
                  </a>
                </nav>
              </div>
            </div>

            <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-on-surface-variant text-xs">
              <p>
                {t(
                  '© 2025 QueuePulse Bangladesh. All Rights Reserved.',
                  '© ২০২৫ কিউপালস বাংলাদেশ। সর্বস্বত্ব সংরক্ষিত।',
                )}
              </p>
              <p className="text-[11px]">
                {t(
                  'Designed for High-Throughput Waiting Rooms & Doctor Chambers in Bangladesh',
                  'বাংলাদেশের ব্যস্ত ডাক্তার চেম্বার ও ওয়েটিং রুমের জন্য বিশেষভাবে নির্মিত',
                )}
              </p>
            </div>
          </div>
        </footer>
      </div>
    </main>
  );
}
