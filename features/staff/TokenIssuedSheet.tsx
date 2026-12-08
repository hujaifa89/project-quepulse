import React, { useEffect, useId, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  ListOrdered,
  MessageCircle,
  MessageSquare,
  Plus,
  Printer,
  Radio,
  Receipt,
  ReceiptText,
  X,
} from 'lucide-react';
import {
  TokenQrSlip,
  type SlipPaperSize,
} from '../../components/queue/TokenQrSlip';
import { cn } from '../../components/ui/utils';
import type { TokenSnapshot } from '../../lib/contracts/common';
import { useLanguage } from '../i18n/LanguageContext';
import {
  maskPhoneNumber,
  type StaffPatientIntake,
} from './patientIntakeStorage';

export interface TokenIssuedSheetProps {
  token: TokenSnapshot | null;
  orgName: string;
  chamberLocation?: string;
  sessionName: string;
  intake?: StaffPatientIntake | null;
  servingNumber?: number | null;
  peopleAhead?: number | null;
  estimatedWaitMinutes?: number | null;
  avgConsultMinutes?: number;
  onClose: () => void;
  onIssueNext?: () => void;
  onOpenPatientView?: (publicCode: string) => void;
}

/**
 * S8: Token Issue & Thermal Slip Dispatch Sheet.
 * Matches the S8 reference layout (top confirmation banner, 58mm/A6 serrated thermal receipt left,
 * print/SMS/WhatsApp/workflow cards & waiting-room snapshot right).
 * Shown ONLY after issueToken succeeds.
 */
export function TokenIssuedSheet({
  token,
  orgName,
  chamberLocation,
  sessionName,
  intake,
  servingNumber,
  peopleAhead,
  estimatedWaitMinutes,
  avgConsultMinutes = 7,
  onClose,
  onIssueNext,
  onOpenPatientView,
}: TokenIssuedSheetProps) {
  const { t, n } = useLanguage();
  const titleId = useId();
  const [paperSize, setPaperSize] = useState<SlipPaperSize>('58mm');
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [copied, setCopied] = useState(false);

  const open = token !== null;

  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://queuepulse.app';
  const liveUrl = token
    ? `${origin.replace(/\/+$/, '')}/q/${token.public_code}`
    : '';
  const maskedPhone = maskPhoneNumber(intake?.phone);

  const handlePrint = (targetSize: SlipPaperSize) => {
    setPaperSize(targetSize);
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.setTimeout(() => {
        window.print();
      }, 60);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        handlePrint(paperSize);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, paperSize]);

  if (!token) return null;

  const handleCopy = async () => {
    if (!liveUrl) return;
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      try {
        await navigator.clipboard.writeText(liveUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        setCopied(false);
      }
    }
  };

  const whatsappHref = (() => {
    const message = t(
      `${orgName} (${sessionName}) — Your Serial Token is #${token.token_number}. Track live queue status here: ${liveUrl}`,
      `${orgName} (${sessionName}) — আপনার সিরিয়াল টোকেন নম্বর #${n(token.token_number)}। লাইভ সিরিয়াল দেখুন: ${liveUrl}`,
    );
    const digits = intake?.phone ? intake.phone.replace(/[^\d]/g, '') : '';
    const normalizedPhone =
      digits.length === 11 && digits.startsWith('01')
        ? `88${digits}`
        : digits.length >= 10
          ? digits
          : '';
    const base = normalizedPhone
      ? `https://wa.me/${normalizedPhone}`
      : 'https://wa.me/';
    return `${base}?text=${encodeURIComponent(message)}`;
  })();

  const txnRef = `#QP-${new Date().getFullYear()}-${String(token.token_number).padStart(4, '0')}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-on-surface/55 p-3 sm:p-6 backdrop-blur-xs overflow-y-auto print:static print:inset-auto print:bg-transparent print:p-0 print:block print:backdrop-blur-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-5xl my-auto rounded-2xl bg-surface p-4 sm:p-6 shadow-2xl border border-outline-variant/25 space-y-5 print:border-0 print:bg-transparent print:p-0 print:shadow-none print:max-w-none"
      >
        {/* Top Confirmation Banner (matches S8 screenshot) */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-surface-container-lowest p-4 rounded-xl shadow-xs border border-outline-variant/30 relative overflow-hidden print:hidden">
          <div
            className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary-container"
            aria-hidden="true"
          />
          <div className="flex items-center gap-3 pl-1.5 min-w-0">
            <div className="flex items-center justify-center w-11 h-11 rounded-full bg-primary/10 text-primary shrink-0">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={titleId}
                  className="font-display text-base font-bold text-on-surface tracking-tight"
                >
                  {t(
                    `Token #${token.token_number} Created Successfully`,
                    `টোকেন #${n(token.token_number)} সফলভাবে তৈরি হয়েছে`,
                  )}
                  <span className="sr-only">
                    {' '}
                    {t(
                      `(Token #${token.token_number} Issued)`,
                      `(টোকেন #${n(token.token_number)} ইস্যু হয়েছে)`,
                    )}
                  </span>
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-primary-fixed/50 text-on-primary-fixed text-xs font-semibold">
                  {t('Token Issued', 'টোকেন তৈরি সম্পন্ন')}
                </span>
              </div>
              <p className="text-[11px] text-on-surface-variant mt-0.5 truncate">
                {t(
                  'Counter 1 • Serial Registered & Synced with Live Waiting Board',
                  'কাউন্টার ১ • সিরিয়াল নিবন্ধিত ও লাইভ বোর্ডের সাথে সিঙ্কড',
                )}
                {chamberLocation ? ` (${chamberLocation})` : ` (${orgName})`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <span className="font-mono text-xs text-on-surface-variant bg-surface-container-low px-3 py-1 rounded-lg tabular-nums">
              {t('TXN', 'লেনদেন')}: {txnRef}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close', 'বন্ধ করুন')}
              className="flex items-center justify-center w-10 h-10 rounded-xl text-on-surface-variant hover:bg-surface-container hover:text-on-surface shrink-0 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Main 12-Col Split Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
          {/* LEFT (5 Cols): Realistic Thermal Paper Receipt Preview */}
          <div className="lg:col-span-5 flex flex-col items-center">
            {/* Paper Profile Switch */}
            <div className="w-full max-w-[336px] flex items-center justify-between mb-3 px-0.5 print:hidden">
              <div className="flex items-center gap-1.5 text-on-surface-variant text-xs font-medium">
                <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{t('Paper Profile:', 'কাগজের ধরন:')}</span>
              </div>
              <div
                role="group"
                aria-label={t('Slip paper format', 'স্লিপ পেপার ফরম্যাট')}
                className="inline-flex bg-surface-container p-1 gap-0.5 rounded-xl text-xs border border-outline-variant/30"
              >
                <button
                  type="button"
                  aria-pressed={paperSize === '58mm'}
                  onClick={() => setPaperSize('58mm')}
                  className={cn(
                    'min-h-[36px] px-3 py-1.5 rounded-lg whitespace-nowrap transition-all cursor-pointer',
                    paperSize === '58mm'
                      ? 'bg-surface-container-lowest text-primary font-semibold shadow-2xs'
                      : 'text-on-surface-variant hover:text-on-surface font-medium',
                  )}
                >
                  {t('58mm Standard', '৫৮মিমি স্ট্যান্ডার্ড')}
                </button>
                <button
                  type="button"
                  aria-pressed={paperSize === 'a6'}
                  onClick={() => setPaperSize('a6')}
                  className={cn(
                    'min-h-[36px] px-3 py-1.5 rounded-lg whitespace-nowrap transition-all cursor-pointer',
                    paperSize === 'a6'
                      ? 'bg-surface-container-lowest text-primary font-semibold shadow-2xs'
                      : 'text-on-surface-variant hover:text-on-surface font-medium',
                  )}
                >
                  {t('A6 Sheet', 'A6 শিট')}
                </button>
              </div>
            </div>

            <div className="w-full">
              <TokenQrSlip
                orgName={orgName}
                chamberLocation={chamberLocation}
                sessionName={sessionName}
                token={token}
                intake={intake}
                servingNumber={servingNumber}
                peopleAhead={peopleAhead}
                estimatedWaitMinutes={estimatedWaitMinutes}
                paperSize={paperSize}
                onPaperSizeChange={setPaperSize}
                hideFormatSelector
                hideActions
              />
            </div>

            <div className="flex items-center gap-1.5 mt-3 text-on-surface-variant text-xs font-medium print:hidden">
              <Radio className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>
                {t(
                  'Thermal ESC/POS Ready: 58mm & A6 Browser Print',
                  'থার্মাল ESC/POS প্রস্তুত: ৫৮মিমি ও A6 ব্রাউজার প্রিন্ট',
                )}
              </span>
            </div>
          </div>

          {/* RIGHT (7 Cols): Receptionist Action Controls & Workstation Workflow */}
          <div className="lg:col-span-7 flex flex-col gap-4 print:hidden">
            {/* Primary Print & Dispatch Card */}
            <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/25 flex flex-col gap-4">
              <div className="flex items-center justify-between pb-3 border-b border-surface-container">
                <div className="flex items-center gap-2">
                  <Printer className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h3 className="font-display text-base text-on-surface font-semibold">
                    {t('Print & Dispatch Slip', 'স্লিপ প্রিন্ট ও বার্তা পাঠান')}
                  </h3>
                </div>
                <span className="bg-primary/10 text-primary font-mono text-xs font-semibold px-2.5 py-0.5 rounded">
                  {t('Auto-Cut Ready', 'অটো-কাট প্রস্তুত')}
                </span>
              </div>

              {/* Major Print Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handlePrint('58mm')}
                  className="w-full sm:w-auto min-h-[48px] bg-primary hover:bg-[#004741] active:scale-[0.99] text-on-primary rounded-xl px-4 py-2 flex items-center justify-between gap-3.5 transition-all shadow-sm hover:shadow-md cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <div className="text-left min-w-0">
                      <span className="block font-display text-sm font-bold leading-tight">
                        {t('Print 58mm Thermal', '৫৮মিমি থার্মাল প্রিন্ট করুন')}
                      </span>
                      <span className="block text-[11px] text-[#CCFBF1] leading-tight">
                        {t('POS receipt printer slip', 'POS রসিদ প্রিন্টার স্লিপ')}
                      </span>
                    </div>
                  </div>
                  <span className="hidden sm:inline-flex items-center bg-black/25 text-white text-[11px] px-2 py-0.5 rounded font-mono shrink-0">
                    Ctrl+P
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePrint('a6')}
                  className="w-full sm:w-auto min-h-[48px] bg-surface-container hover:bg-surface-container-high text-on-surface rounded-xl px-4 py-2 flex items-center justify-center gap-2.5 transition-all border border-outline-variant/30 cursor-pointer shrink-0"
                >
                  <FileText
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <div className="text-left">
                    <span className="block text-[13px] font-semibold leading-tight">
                      {t('Print A6 Sheet', 'A6 শিট প্রিন্ট করুন')}
                    </span>
                    <span className="block text-[11px] text-on-surface-variant leading-tight">
                      {t('Laser printer', 'লেজার প্রিন্টার')}
                    </span>
                  </div>
                </button>
              </div>

              {/* SMS Notification Row */}
              <div className="bg-surface-container-low rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0 mt-0.5">
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-on-surface">
                        {t(
                          'Send Live Tracking SMS',
                          'লাইভ ট্র্যাকিং SMS পাঠান',
                        )}
                      </span>
                      <span className="text-[11px] bg-[#DCFCE7] text-[#166534] font-semibold px-2 py-0.5 rounded-full">
                        {t('SMS Alert', 'বাংলা SMS')}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      {maskedPhone ? (
                        <>
                          {t(
                            'Will dispatch dynamic link to ',
                            'ডাইনামিক ট্র্যাকার লিংক পাঠানো হবে ',
                          )}
                          <span className="font-mono font-semibold text-on-surface tabular-nums">
                            {maskedPhone}
                          </span>
                        </>
                      ) : (
                        t(
                          'Share QR slip or WhatsApp link for zero-app live tracking',
                          'অ্যাপ ছাড়াই লাইভ ট্র্যাকিংয়ের জন্য QR স্লিপ বা WhatsApp লিংক দিন',
                        )
                      )}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={smsEnabled}
                  aria-label={t(
                    'Toggle Send Live Tracking SMS',
                    'লাইভ ট্র্যাকিং SMS চালু বা বন্ধ করুন',
                  )}
                  onClick={() => setSmsEnabled((prev) => !prev)}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                    smsEnabled ? 'bg-primary' : 'bg-outline-variant',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
                      smsEnabled ? 'translate-x-5.5' : 'translate-x-0.5',
                    )}
                  />
                </button>
              </div>

              {/* WhatsApp Dispatch & Copy Link Row */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#166534] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('Send via WhatsApp', 'WhatsApp-এ পাঠান')}</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-outline-variant/35 bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check
                          className="h-4 w-4 text-[#15803D] shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('Copied!', 'কপি হয়েছে!')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('Copy Link', 'লিংক কপি করুন')}</span>
                      </>
                    )}
                  </button>
                </div>

                {onOpenPatientView ? (
                  <button
                    type="button"
                    onClick={() => onOpenPatientView(token.public_code)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-primary hover:bg-surface-container whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {t('Preview Live Tracker', 'লাইভ ট্র্যাকার প্রিভিউ')}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Secondary Flow & Next Patient Intake Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onIssueNext?.();
                }}
                className="group bg-surface-container-lowest hover:bg-primary/5 p-3.5 rounded-xl shadow-xs border-2 border-primary/25 hover:border-primary transition-all flex flex-col justify-between min-h-[96px] text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-display text-sm text-on-surface font-semibold group-hover:text-primary transition-colors leading-snug">
                      {t('Issue Next Token', 'নতুন টোকেন ইস্যু করুন')}
                    </span>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 text-on-surface-variant group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2">
                  <p className="text-[11px] text-[#7C3F00] font-semibold">
                    {t('Next patient entry', '+ পরবর্তী রোগী নিবন্ধন')}
                  </p>
                  <p className="text-xs text-on-surface-variant mt-0.5 leading-snug">
                    {t(
                      'Return to patient entry counter for next visitor in line.',
                      'লাইনের পরবর্তী রোগীর জন্য নিবন্ধন কাউন্টারে ফিরে যান।',
                    )}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="group bg-surface-container-lowest hover:bg-surface-container-low p-3.5 rounded-xl shadow-xs border border-outline-variant/30 transition-all flex flex-col justify-between min-h-[96px] text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-surface-container text-primary flex items-center justify-center shrink-0">
                      <ListOrdered className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-display text-sm text-on-surface font-semibold leading-snug">
                      {t('Queue Control', 'কিউ কন্ট্রোল বোর্ড')}
                    </span>
                  </div>
                  <ChevronRight
                    className="h-4 w-4 text-on-surface-variant group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2">
                  <p className="text-[11px] text-on-surface-variant font-medium">
                    {t(
                      'Live serial & chamber desk',
                      'বর্তমান সিরিয়াল ও ডাক্তার চেম্বার',
                    )}
                  </p>
                  <p className="text-xs text-on-surface-variant mt-0.5 leading-snug">
                    {t(
                      'Return to live serial board to call next patient or manage skips.',
                      'পরবর্তী রোগী ডাকতে বা স্কিপ পরিচালনা করতে লাইভ বোর্ডে ফিরুন।',
                    )}
                  </p>
                </div>
              </button>
            </div>

            {/* Current Waiting Room Snapshot Card */}
            <div className="bg-surface-container-lowest p-4 rounded-xl shadow-xs border border-outline-variant/25">
              <h3 className="text-xs text-on-surface-variant uppercase tracking-wider font-semibold mb-3">
                {t(
                  'Current Waiting Room Snapshot',
                  'অপেক্ষা কক্ষের বর্তমান অবস্থা',
                )}
              </h3>
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="bg-surface-container-low p-3 rounded-lg">
                  <span className="block text-[11px] text-on-surface-variant">
                    {t('In Consultation', 'পরামর্শে আছেন')}
                  </span>
                  <span className="font-mono text-base sm:text-lg text-primary font-bold tabular-nums">
                    {servingNumber != null ? `#${n(servingNumber)}` : '—'}
                  </span>
                  <span className="block text-[11px] text-on-surface-variant truncate">
                    {orgName}
                  </span>
                </div>
                <div className="bg-surface-container-low p-3 rounded-lg">
                  <span className="block text-[11px] text-on-surface-variant">
                    {t('Waiting Behind', 'অপেক্ষমাণ')}
                  </span>
                  <span className="font-mono text-base sm:text-lg text-[#92400E] font-bold tabular-nums">
                    {peopleAhead != null
                      ? `${n(peopleAhead)} ${t('Patients', 'জন')}`
                      : '—'}
                  </span>
                  <span className="block text-[11px] text-on-surface-variant">
                    {t('In queue line', 'লাইনে অপেক্ষমাণ')}
                  </span>
                </div>
                <div className="bg-surface-container-low p-3 rounded-lg">
                  <span className="block text-[11px] text-on-surface-variant">
                    {t('Avg. Consult Time', 'গড় পরামর্শ সময়')}
                  </span>
                  <span className="font-mono text-base sm:text-lg text-on-surface font-bold tabular-nums">
                    {`${n(avgConsultMinutes)} ${t('min', 'মিনিট')}`}
                  </span>
                  <span className="block text-[11px] text-on-surface-variant">
                    {t('Per patient', 'প্রতি রোগী')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
