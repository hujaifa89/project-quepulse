import type { WaitEstimate, WaitEstimateKind } from './estimate';

export type EstimateLocale = 'en' | 'bn';

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => BANGLA_DIGITS[Number(digit)] ?? digit);
}

export function formatLocaleNumber(
  value: number,
  locale: EstimateLocale,
): string {
  const rounded = Math.max(0, Math.round(value));
  return locale === 'bn' ? toBanglaDigits(rounded) : String(rounded);
}

export type EstimateMessageKey =
  | WaitEstimateKind
  | 'rough_estimate_note'
  | 'observed_estimate_note'
  | 'near_turn_alert'
  | 'people_ahead';

export interface EstimateDictionary {
  serving_now: string;
  completed: string;
  skipped: string;
  cancelled: string;
  session_paused: string;
  session_closed: string;
  less_than_5: string;
  range: (loMin: number, hiMin: number) => string;
  rough_estimate_note: string;
  observed_estimate_note: string;
  near_turn_alert: (ahead: number) => string;
  people_ahead: (ahead: number) => string;
}

export const ESTIMATE_MESSAGES: Record<EstimateLocale, EstimateDictionary> = {
  en: {
    serving_now: "It's your turn now! Please proceed to the doctor's room.",
    completed: 'Your consultation is completed.',
    skipped: 'Your serial was skipped. Please speak with reception.',
    cancelled: 'This token was cancelled.',
    session_paused: 'Queue is temporarily paused. Please wait for resumption.',
    session_closed: 'This queue session has closed.',
    less_than_5: 'Estimated wait: Less than 5 minutes',
    range: (loMin, hiMin) => `Estimated wait: ${loMin}–${hiMin} minutes`,
    rough_estimate_note:
      'Rough estimate based on clinic default; accuracy improves as patients are seen.',
    observed_estimate_note:
      'Based on recent consultation pace; actual time may vary.',
    near_turn_alert: (ahead) =>
      ahead === 0
        ? 'You are next! Please stay near the waiting room.'
        : `Almost your turn — only ${ahead} ${ahead === 1 ? 'person' : 'people'} ahead.`,
    people_ahead: (ahead) =>
      ahead === 0
        ? 'No one ahead of you'
        : `${ahead} ${ahead === 1 ? 'person' : 'people'} ahead`,
  },
  bn: {
    serving_now: 'এখন আপনার পালা! অনুগ্রহ করে ডাক্তারের কক্ষে যান।',
    completed: 'আপনার দেখা সম্পন্ন হয়েছে।',
    skipped: 'আপনার সিরিয়াল স্কিপ করা হয়েছে। অনুগ্রহ করে রিসেপশনে কথা বলুন।',
    cancelled: 'এই টোকেনটি বাতিল করা হয়েছে।',
    session_paused: 'কিউ সাময়িকভাবে বিরতিতে আছে। পুনরায় চালু হওয়া পর্যন্ত অপেক্ষা করুন।',
    session_closed: 'আজকের সেশন শেষ হয়েছে।',
    less_than_5: 'আনুমানিক অপেক্ষা: ৫ মিনিটের কম',
    range: (loMin, hiMin) =>
      `আনুমানিক অপেক্ষা: ${toBanglaDigits(loMin)}–${toBanglaDigits(hiMin)} মিনিট`,
    rough_estimate_note:
      'ক্লিনিকের গড় সময়ের উপর ভিত্তি করে প্রাথমিক অনুমান; রোগী দেখার সাথে সাথে এটি আরও নির্ভুল হবে।',
    observed_estimate_note:
      'সাম্প্রতিক রোগী দেখার গতির উপর ভিত্তি করে অনুমান; প্রকৃত সময় কিছুটা কম-বেশি হতে পারে।',
    near_turn_alert: (ahead) =>
      ahead === 0
        ? 'এরপরই আপনার পালা! অনুগ্রহ করে অপেক্ষাগারের কাছে থাকুন।'
        : `আপনার পালা প্রায় চলে এসেছে — সামনে মাত্র ${toBanglaDigits(ahead)} জন।`,
    people_ahead: (ahead) =>
      ahead === 0
        ? 'আপনার সামনে কেউ নেই'
        : `আপনার সামনে ${toBanglaDigits(ahead)} জন`,
  },
};

export interface FormattedWaitMessage {
  key: WaitEstimateKind;
  headline: string;
  noteKey: 'rough_estimate_note' | 'observed_estimate_note' | null;
  note: string | null;
}

export function formatWaitEstimateMessage(
  estimate: WaitEstimate,
  locale: EstimateLocale = 'en',
): FormattedWaitMessage {
  const dict = ESTIMATE_MESSAGES[locale];

  if (estimate.kind === 'range') {
    const lo = estimate.loMin ?? 5;
    const hi = estimate.hiMin ?? lo + 5;
    const noteKey =
      estimate.source === 'default'
        ? 'rough_estimate_note'
        : 'observed_estimate_note';
    return {
      key: 'range',
      headline: dict.range(lo, hi),
      noteKey,
      note: dict[noteKey],
    };
  }

  if (estimate.kind === 'less_than_5') {
    const noteKey =
      estimate.source === 'default'
        ? 'rough_estimate_note'
        : 'observed_estimate_note';
    return {
      key: 'less_than_5',
      headline: dict.less_than_5,
      noteKey,
      note: dict[noteKey],
    };
  }

  return {
    key: estimate.kind,
    headline: dict[estimate.kind],
    noteKey: null,
    note: null,
  };
}
