export type PatientGender = 'male' | 'female' | 'other';
export type PatientVisitType = 'new' | 'followup' | 'report' | 'urgent';

export interface StaffPatientIntake {
  phone?: string;
  age?: number | null;
  gender?: PatientGender | null;
  visitType?: PatientVisitType | null;
}

const STORAGE_KEY = 'qp:staff:patient_intake:v1';
const MAX_STORED_ENTRIES = 500;

const memoryFallback = new Map<string, StaffPatientIntake>();

function readAllMap(): Record<string, StaffPatientIntake> {
  if (typeof window === 'undefined') {
    return Object.fromEntries(memoryFallback.entries());
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return Object.fromEntries(memoryFallback.entries());
    }
    const parsed = JSON.parse(raw) as Record<string, StaffPatientIntake>;
    if (!parsed || typeof parsed !== 'object') {
      return {};
    }
    return parsed;
  } catch {
    return Object.fromEntries(memoryFallback.entries());
  }
}

function writeAllMap(map: Record<string, StaffPatientIntake>): void {
  const keys = Object.keys(map);
  if (keys.length > MAX_STORED_ENTRIES) {
    const excess = keys.length - MAX_STORED_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      delete map[keys[i]];
    }
  }
  memoryFallback.clear();
  for (const [k, v] of Object.entries(map)) {
    memoryFallback.set(k, v);
  }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore private-mode / quota errors; in-memory fallback stays active.
  }
}

export function saveTokenIntake(
  tokenId: string,
  intake: StaffPatientIntake,
): void {
  if (!tokenId) return;
  const cleaned: StaffPatientIntake = {};
  if (intake.phone && intake.phone.trim()) {
    cleaned.phone = intake.phone.trim().slice(0, 24);
  }
  if (
    typeof intake.age === 'number' &&
    Number.isFinite(intake.age) &&
    intake.age >= 0 &&
    intake.age <= 130
  ) {
    cleaned.age = Math.floor(intake.age);
  }
  if (
    intake.gender === 'male' ||
    intake.gender === 'female' ||
    intake.gender === 'other'
  ) {
    cleaned.gender = intake.gender;
  }
  if (
    intake.visitType === 'new' ||
    intake.visitType === 'followup' ||
    intake.visitType === 'report' ||
    intake.visitType === 'urgent'
  ) {
    cleaned.visitType = intake.visitType;
  }

  if (Object.keys(cleaned).length === 0) return;

  const map = readAllMap();
  map[tokenId] = cleaned;
  writeAllMap(map);
}

export function getTokenIntake(tokenId: string): StaffPatientIntake | null {
  if (!tokenId) return null;
  const map = readAllMap();
  return map[tokenId] ?? null;
}

export function getAllTokenIntakes(): Record<string, StaffPatientIntake> {
  return readAllMap();
}

/**
 * Masks a phone number for privacy on staff displays and printed slips.
 * Example: "01712345689" -> "01712-***89", "+8801712345689" -> "+88017-***89"
 */
export function maskPhoneNumber(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const compact = rawPhone.replace(/\s+/g, '').trim();
  if (!compact) return null;
  if (compact.length <= 4) {
    return compact;
  }
  if (compact.length <= 7) {
    return `${compact.slice(0, 2)}***${compact.slice(-2)}`;
  }
  return `${compact.slice(0, 5)}-***${compact.slice(-2)}`;
}

export function formatGenderLabel(
  gender: PatientGender | null | undefined,
  t: (en: string, bn: string) => string,
): string | null {
  if (gender === 'male') return t('Male', 'পুরুষ');
  if (gender === 'female') return t('Female', 'মহিলা');
  if (gender === 'other') return t('Other', 'অন্যান্য');
  return null;
}

export function formatVisitTypeLabel(
  visitType: PatientVisitType | null | undefined,
  t: (en: string, bn: string) => string,
): string | null {
  if (visitType === 'new') return t('New Consultation', 'নতুন পরামর্শ');
  if (visitType === 'followup') return t('Follow-up', 'ফলো-আপ');
  if (visitType === 'report') return t('Report Check', 'রিপোর্ট দেখা');
  if (visitType === 'urgent') return t('Urgent', 'জরুরি');
  return null;
}

/**
 * Plays a gentle two-tone chime and speaks the serial call via Web Speech API
 * when supported by the browser. Never throws in unsupported/test environments.
 */
export function announceTokenCall(
  tokenNumber: number,
  patientName?: string | null,
  isBn = false,
): void {
  if (typeof window === 'undefined') return;

  // Soft two-tone clinical chime
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const playTone = (freq: number, start: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration);
      };
      playTone(659.25, now, 0.16);
      playTone(880, now + 0.17, 0.24);
      window.setTimeout(() => {
        void ctx.close().catch(() => undefined);
      }, 600);
    }
  } catch {
    // Ignore audio context autoplay restrictions
  }

  // Optional spoken callout
  try {
    if (
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function'
    ) {
      window.speechSynthesis.cancel();
      const spoken = isBn
        ? `সিরিয়াল নম্বর ${tokenNumber}${patientName ? `, ${patientName}` : ''}, অনুগ্রহ করে চেম্বারে প্রবেশ করুন।`
        : `Token number ${tokenNumber}${patientName ? `, ${patientName}` : ''}, please proceed to the chamber.`;
      const utterance = new window.SpeechSynthesisUtterance(spoken);
      utterance.lang = isBn ? 'bn-BD' : 'en-US';
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
    }
  } catch {
    // Ignore speech synthesis errors
  }
}
