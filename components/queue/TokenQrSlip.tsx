import React, { useState } from 'react';
import { Check, Clock, Copy, Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLanguage } from '../../features/i18n/LanguageContext';
import {
  formatGenderLabel,
  formatVisitTypeLabel,
  maskPhoneNumber,
  type StaffPatientIntake,
} from '../../features/staff/patientIntakeStorage';
import type { TokenSnapshot } from '../../lib/contracts/common';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';

export type SlipPaperSize = '58mm' | 'a6';

export interface TokenQrSlipProps {
  orgName: string;
  chamberLocation?: string;
  sessionName: string;
  token: TokenSnapshot;
  intake?: StaffPatientIntake | null;
  servingNumber?: number | null;
  peopleAhead?: number | null;
  estimatedWaitMinutes?: number | null;
  originUrl?: string;
  defaultPaperSize?: SlipPaperSize;
  paperSize?: SlipPaperSize;
  onPaperSizeChange?: (size: SlipPaperSize) => void;
  hideFormatSelector?: boolean;
  hideActions?: boolean;
}

function SerratedEdge({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 10"
      preserveAspectRatio="none"
      className={cn(
        'block h-2.5 w-full text-[#fafbfc] print:hidden',
        flip && 'rotate-180',
      )}
    >
      <polygon
        fill="currentColor"
        points="0,10 6,0 12,10 18,0 24,10 30,0 36,10 42,0 48,10 54,0 60,10 66,0 72,10 78,0 84,10 90,0 96,10 102,0 108,10 114,0 120,10 126,0 132,10 138,0 144,10 150,0 156,10 162,0 168,10 174,0 180,10 186,0 192,10 198,0 204,10 210,0 216,10 222,0 228,10 234,0 240,10"
      />
    </svg>
  );
}

function formatIssuedTime(
  iso: string | null | undefined,
  isBn: boolean,
  n: (value: number | string) => string,
): {
  todayTime: string;
  printedClock: string;
} {
  const date = iso ? new Date(iso) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  try {
    const formattedClock = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(safeDate);
    const todayTime = isBn
      ? `আজ, ${n(formattedClock)}`
      : `Today, ${formattedClock}`;
    const printedClockRaw = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(safeDate);
    return {
      todayTime,
      printedClock: isBn ? n(printedClockRaw) : printedClockRaw,
    };
  } catch {
    return {
      todayTime: isBn ? 'আজ' : 'Today',
      printedClock: isBn ? 'এখন' : 'Now',
    };
  }
}

/**
 * Printable token slip: realistic serrated 58 mm thermal paper receipt or A6 clinic sheet
 * aligned with S8 thermal slip design, live QR code, queue snapshot, and masked intake details.
 */
export function TokenQrSlip({
  orgName,
  chamberLocation,
  sessionName,
  token,
  intake,
  servingNumber,
  peopleAhead,
  estimatedWaitMinutes,
  originUrl,
  defaultPaperSize = '58mm',
  paperSize: controlledPaperSize,
  onPaperSizeChange,
  hideFormatSelector = false,
  hideActions = false,
}: TokenQrSlipProps) {
  const { isBn, t, n } = useLanguage();
  const [internalPaperSize, setInternalPaperSize] =
    useState<SlipPaperSize>(defaultPaperSize);
  const [copied, setCopied] = useState(false);

  const paperSize = controlledPaperSize ?? internalPaperSize;
  const setPaperSize = (next: SlipPaperSize) => {
    setInternalPaperSize(next);
    onPaperSizeChange?.(next);
  };

  const base =
    originUrl ??
    (typeof window !== 'undefined'
      ? window.location.origin
      : 'https://queuepulse.app');
  const shortPath = `/q/${token.public_code}`;
  const liveUrl = `${base.replace(/\/+$/, '')}${shortPath}`;

  const maskedPhone = maskPhoneNumber(intake?.phone);
  const genderLabel = formatGenderLabel(intake?.gender, t);
  const visitTypeLabel = formatVisitTypeLabel(intake?.visitType, t);
  const ageGenderLine = (() => {
    const parts: string[] = [];
    if (typeof intake?.age === 'number') {
      parts.push(t(`${intake.age} yrs`, `${n(intake.age)} বছর`));
    }
    if (genderLabel) parts.push(genderLabel);
    return parts.join(' • ');
  })();

  const hasQueueStats =
    servingNumber != null || peopleAhead != null || estimatedWaitMinutes != null;
  const { todayTime, printedClock } = formatIssuedTime(
    token.created_at,
    isBn,
    n,
  );

  const handleCopy = async () => {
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

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  return (
    <div className="space-y-4">
      {/* Paper size selector (screen only) */}
      {!hideFormatSelector ? (
        <div
          role="group"
          aria-label={t('Slip paper format', 'স্লিপ পেপার ফরম্যাট')}
          className="flex flex-wrap items-center justify-between gap-2 print:hidden"
        >
          <span className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
            {t('Print Format', 'প্রিন্ট ফরম্যাট')}
          </span>
          <div className="inline-flex rounded-xl border border-outline-variant/40 bg-surface-container p-1 gap-1">
            <button
              type="button"
              aria-pressed={paperSize === '58mm'}
              onClick={() => setPaperSize('58mm')}
              className={cn(
                'min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap',
                paperSize === '58mm'
                  ? 'bg-surface-container-lowest text-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              {t('58 mm Thermal', '৫৮ মিমি থার্মাল')}
            </button>
            <button
              type="button"
              aria-pressed={paperSize === 'a6'}
              onClick={() => setPaperSize('a6')}
              className={cn(
                'min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap',
                paperSize === 'a6'
                  ? 'bg-surface-container-lowest text-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              {t('A6 Sheet', 'A6 শিট')}
            </button>
          </div>
        </div>
      ) : null}

      {/* Receipt Preview Stage */}
      <div className="print:p-0">
        {paperSize === '58mm' ? (
          <div className="mx-auto w-full max-w-[336px] drop-shadow-[0_6px_18px_rgba(15,23,42,0.1)] print:max-w-none print:drop-shadow-none">
            <SerratedEdge />
            <div
              data-paper="58mm"
              className="qp-print-slip bg-[#fafbfc] px-6 py-5 text-center text-slate-900"
            >
              {/* Clinic Header */}
              <div className="pb-3 border-b border-dashed border-slate-300 space-y-0.5">
                <h3 className="font-display text-base font-bold text-slate-950 uppercase tracking-tight">
                  {orgName}
                </h3>
                {chamberLocation ? (
                  <p className="text-[11px] text-slate-600">{chamberLocation}</p>
                ) : null}
                <p className="text-xs text-slate-600 font-medium">
                  {sessionName}
                </p>
              </div>

              {/* Token Number Spotlight */}
              <div className="my-4 py-3 px-2 bg-[#f3f6fb] rounded-lg print:bg-transparent">
                <span className="block text-[11px] uppercase tracking-widest text-slate-600 font-semibold">
                  {t('TOKEN NUMBER', 'সিরিয়াল নম্বর')}
                </span>
                <div className="font-mono text-5xl font-bold text-slate-950 tracking-tighter leading-none my-1.5 tabular-nums">
                  #{n(token.token_number)}
                </div>
                <div className="inline-flex items-center gap-1 text-xs text-slate-600">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>{todayTime}</span>
                </div>
              </div>

              {/* Queue Context Banner (Amber Left-Border Callout) */}
              {hasQueueStats ? (
                <div className="bg-[#FFFBEB] text-[#78350F] rounded-lg p-2.5 text-left mb-3 border-l-4 border-[#F59E0B] text-xs">
                  <div className="font-bold flex items-center justify-between gap-2">
                    <span>
                      {t('Serving Now:', 'এখন চলছে:')}{' '}
                      {servingNumber != null ? `#${n(servingNumber)}` : '—'}
                    </span>
                    {peopleAhead != null ? (
                      <span className="bg-[#FDE68A]/75 text-[#78350F] px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums">
                        {t(`${peopleAhead} ahead`, `${n(peopleAhead)} জন সামনে`)}
                      </span>
                    ) : null}
                  </div>
                  {estimatedWaitMinutes != null ? (
                    <p className="text-[11px] text-[#92400E] mt-0.5 tabular-nums">
                      {t(
                        `Est. waiting time ~${estimatedWaitMinutes} mins`,
                        `আনুমানিক অপেক্ষা ~${n(estimatedWaitMinutes)} মিনিট`,
                      )}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {/* Patient Meta Details */}
              <div className="text-left text-xs space-y-1.5 py-2.5 border-y border-dashed border-slate-300 text-slate-700">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-slate-600 shrink-0">
                    {t('Patient:', 'রোগী:')}
                  </span>
                  <span className="font-semibold text-slate-950 truncate text-right">
                    {token.label?.trim()
                      ? token.label
                      : t('Walk-in Patient', 'সরাসরি রোগী')}
                  </span>
                </div>
                {ageGenderLine ? (
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-600 shrink-0">
                      {t('Age / Gender:', 'বয়স ও লিঙ্গ:')}
                    </span>
                    <span className="font-medium text-slate-900 text-right">
                      {ageGenderLine}
                    </span>
                  </div>
                ) : null}
                {maskedPhone ? (
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-600 shrink-0">
                      {t('Contact:', 'ফোন:')}
                    </span>
                    <span className="font-mono font-medium text-slate-950 tabular-nums text-right">
                      {isBn ? n(maskedPhone) : maskedPhone}
                    </span>
                  </div>
                ) : null}
                {visitTypeLabel ? (
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-600 shrink-0">
                      {t('Visit:', 'ধরন:')}
                    </span>
                    <span className="font-medium text-slate-900 text-right">
                      {visitTypeLabel}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between items-center gap-2">
                  <span className="text-slate-600 shrink-0">
                    {t('Chamber:', 'সেশন:')}
                  </span>
                  <span className="font-medium text-slate-900 truncate text-right">
                    {sessionName}
                  </span>
                </div>
              </div>

              {/* QR Live Tracking Graphic */}
              <div className="pt-4 flex flex-col items-center">
                <div className="p-2.5 bg-white rounded-xl shadow-2xs border border-slate-200 inline-block mb-2">
                  <QRCodeSVG
                    value={liveUrl}
                    size={120}
                    level="M"
                    title={t(
                      `QR code for token #${token.token_number}`,
                      `টোকেন #${n(token.token_number)}-এর QR কোড`,
                    )}
                  />
                </div>
                <p className="font-mono text-[11px] font-bold text-primary break-all mb-1">
                  {shortPath}
                </p>
                <p className="text-[11px] text-slate-700 max-w-[230px] leading-snug">
                  {t(
                    'Scan QR code with your phone camera for live queue status.',
                    'সিরিয়াল লাইভ দেখতে মোবাইলে QR কোড স্ক্যান করুন।',
                  )}
                </p>
              </div>

              {/* Bottom Footer Info */}
              <div className="mt-4 pt-3 border-t border-slate-200 text-[10px] text-slate-600 flex justify-between items-center">
                <span>{t('Powered by QueuePulse', 'কিউপালস দ্বারা পরিচালিত')}</span>
                <span className="font-mono tabular-nums">
                  {t(`Printed: ${printedClock}`, `প্রিন্ট: ${printedClock}`)}
                </span>
              </div>
            </div>
            <SerratedEdge flip />
          </div>
        ) : (
          <div
            data-paper="a6"
            className="qp-print-slip mx-auto w-full rounded-xl border border-outline-variant/40 bg-[#fafbfc] p-5 text-slate-900 shadow-md space-y-4"
          >
            <div className="flex items-start justify-between gap-4 border-b border-dashed border-slate-300 pb-4">
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-widest text-primary">
                  {t('QueuePulse Live Serial • A6 Sheet', 'কিউপালস লাইভ সিরিয়াল')}
                </p>
                <p className="text-base font-extrabold text-slate-950 uppercase tracking-tight truncate">
                  {orgName}
                </p>
                {chamberLocation ? (
                  <p className="text-xs text-slate-600 truncate">
                    {chamberLocation}
                  </p>
                ) : null}
                <p className="text-xs font-medium text-slate-600 truncate">
                  {sessionName}
                </p>
                <p className="pt-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  {t('TOKEN NUMBER', 'সিরিয়াল নম্বর')}
                </p>
                <p className="font-mono text-5xl font-extrabold tabular-nums text-primary print:text-slate-950 leading-none">
                  #{n(token.token_number)}
                </p>
                {token.label ? (
                  <p className="pt-1 text-sm font-bold text-slate-950">
                    {token.label}
                  </p>
                ) : null}
                {ageGenderLine || visitTypeLabel ? (
                  <p className="text-xs font-medium text-slate-700">
                    {[ageGenderLine, visitTypeLabel].filter(Boolean).join(' • ')}
                  </p>
                ) : null}
                {maskedPhone ? (
                  <p className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {t('Contact:', 'ফোন:')} {isBn ? n(maskedPhone) : maskedPhone}
                  </p>
                ) : null}
              </div>

              <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs">
                <QRCodeSVG
                  value={liveUrl}
                  size={132}
                  level="M"
                  title={t(
                    `QR code for token #${token.token_number}`,
                    `টোকেন #${n(token.token_number)}-এর QR কোড`,
                  )}
                />
              </div>
            </div>

            {hasQueueStats ? (
              <div className="bg-[#FFFBEB] text-[#78350F] rounded-lg p-3 border-l-4 border-[#F59E0B] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold">
                  {t('Serving Now:', 'এখন চলছে:')}{' '}
                  {servingNumber != null ? `#${n(servingNumber)}` : '—'}
                </span>
                {peopleAhead != null ? (
                  <span className="bg-[#FDE68A]/75 text-[#78350F] px-2 py-0.5 rounded font-bold tabular-nums">
                    {t(`${peopleAhead} ahead`, `${n(peopleAhead)} জন সামনে`)}
                  </span>
                ) : null}
                {estimatedWaitMinutes != null ? (
                  <span className="text-[#92400E] font-semibold tabular-nums">
                    {t(
                      `Est. wait ~${estimatedWaitMinutes} mins`,
                      `আনুমানিক অপেক্ষা ~${n(estimatedWaitMinutes)} মিনিট`,
                    )}
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-900">
                {t(
                  'Scan the QR code with your phone camera or open the link below for live queue updates:',
                  'সিরিয়াল লাইভ দেখতে মোবাইলে QR কোড স্ক্যান করুন অথবা নিচের লিংক খুলুন:',
                )}
              </p>
              <p className="font-mono text-xs font-bold text-primary break-all">
                {shortPath}
              </p>
              <div className="pt-2 border-t border-slate-200 text-[10px] text-slate-600 flex justify-between items-center">
                <span>{t('Powered by QueuePulse', 'কিউপালস দ্বারা পরিচালিত')}</span>
                <span className="font-mono tabular-nums">
                  {todayTime} • {t(`Printed ${printedClock}`, `প্রিন্ট ${printedClock}`)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Screen-only actions */}
      {!hideActions ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 print:hidden">
          <Button
            size="nav"
            variant="outline"
            onClick={() => void handleCopy()}
            className="flex-1 sm:flex-none"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                <span>{t('Copied Link', 'লিংক কপি হয়েছে')}</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>{t('Copy Link', 'লিংক কপি করুন')}</span>
              </>
            )}
          </Button>

          <Button
            size="nav"
            variant="default"
            onClick={handlePrint}
            className="flex-1 sm:flex-none font-bold"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>
              {t(
                `Print Slip (${paperSize === '58mm' ? '58 mm' : 'A6'})`,
                `স্লিপ প্রিন্ট (${paperSize === '58mm' ? '৫৮ মিমি' : 'A6'})`,
              )}
            </span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
