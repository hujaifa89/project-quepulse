export type ThermalPaperWidth = '58mm' | '80mm' | 'a6';

export interface StoredOrgSummary {
  id: string;
  name: string;
  timezone: string;
  default_service_minutes: number;
  near_turn_threshold: number;
  location?: string;
  specialty?: string;
  consultant?: string;
  hotline?: string;
  specialties?: string[];
  adaptive_pace?: boolean;
  buffer_minutes?: number;
  max_capacity?: number;
  auto_close_walkin?: boolean;
  token_creation_sms?: boolean;
  whatsapp_gateway?: boolean;
  sms_template?: string;
  printer_width?: ThermalPaperWidth;
  auto_cut?: boolean;
}

export interface TimezoneOption {
  value: string;
  labelEn: string;
  labelBn: string;
}

export const CHAMBER_TIMEZONE_OPTIONS: readonly TimezoneOption[] = [
  {
    value: 'Asia/Dhaka',
    labelEn: 'Asia/Dhaka (GMT+6:00) — Bangladesh',
    labelBn: 'Asia/Dhaka (GMT+৬:০০) — বাংলাদেশ',
  },
  {
    value: 'Asia/Kolkata',
    labelEn: 'Asia/Kolkata (GMT+5:30) — India',
    labelBn: 'Asia/Kolkata (GMT+৫:৩০) — ভারত',
  },
  {
    value: 'Asia/Kathmandu',
    labelEn: 'Asia/Kathmandu (GMT+5:45) — Nepal',
    labelBn: 'Asia/Kathmandu (GMT+৫:৪৫) — নেপাল',
  },
  {
    value: 'Asia/Karachi',
    labelEn: 'Asia/Karachi (GMT+5:00) — Pakistan',
    labelBn: 'Asia/Karachi (GMT+৫:০০) — পাকিস্তান',
  },
  {
    value: 'Asia/Dubai',
    labelEn: 'Asia/Dubai (GMT+4:00) — UAE',
    labelBn: 'Asia/Dubai (GMT+৪:০০) — সংযুক্ত আরব আমিরাত',
  },
  {
    value: 'Asia/Riyadh',
    labelEn: 'Asia/Riyadh (GMT+3:00) — Saudi Arabia',
    labelBn: 'Asia/Riyadh (GMT+৩:০০) — সৌদি আরব',
  },
  {
    value: 'Asia/Yangon',
    labelEn: 'Asia/Yangon (GMT+6:30) — Myanmar',
    labelBn: 'Asia/Yangon (GMT+৬:৩০) — মিয়ানমার',
  },
  {
    value: 'Asia/Bangkok',
    labelEn: 'Asia/Bangkok (GMT+7:00) — Thailand',
    labelBn: 'Asia/Bangkok (GMT+৭:০০) — থাইল্যান্ড',
  },
  {
    value: 'Asia/Singapore',
    labelEn: 'Asia/Singapore (GMT+8:00) — Singapore',
    labelBn: 'Asia/Singapore (GMT+৮:০০) — সিঙ্গাপুর',
  },
  {
    value: 'Asia/Kuala_Lumpur',
    labelEn: 'Asia/Kuala_Lumpur (GMT+8:00) — Malaysia',
    labelBn: 'Asia/Kuala_Lumpur (GMT+৮:০০) — মালয়েশিয়া',
  },
  {
    value: 'Asia/Tokyo',
    labelEn: 'Asia/Tokyo (GMT+9:00) — Japan',
    labelBn: 'Asia/Tokyo (GMT+৯:০০) — জাপান',
  },
  {
    value: 'Australia/Sydney',
    labelEn: 'Australia/Sydney (GMT+10:00) — Australia',
    labelBn: 'Australia/Sydney (GMT+১০:০০) — অস্ট্রেলিয়া',
  },
  {
    value: 'Europe/London',
    labelEn: 'Europe/London (GMT+0:00) — UK',
    labelBn: 'Europe/London (GMT+০:০০) — যুক্তরাজ্য',
  },
  {
    value: 'Europe/Berlin',
    labelEn: 'Europe/Berlin (GMT+1:00) — Germany',
    labelBn: 'Europe/Berlin (GMT+১:০০) — জার্মানি',
  },
  {
    value: 'America/New_York',
    labelEn: 'America/New_York (GMT-5:00) — US Eastern',
    labelBn: 'America/New_York (GMT-৫:০০) — যুক্তরাষ্ট্র (পূর্ব)',
  },
  {
    value: 'America/Chicago',
    labelEn: 'America/Chicago (GMT-6:00) — US Central',
    labelBn: 'America/Chicago (GMT-৬:০০) — যুক্তরাষ্ট্র (মধ্য)',
  },
  {
    value: 'America/Los_Angeles',
    labelEn: 'America/Los_Angeles (GMT-8:00) — US Pacific',
    labelBn: 'America/Los_Angeles (GMT-৮:০০) — যুক্তরাষ্ট্র (পশ্চিম)',
  },
  {
    value: 'UTC',
    labelEn: 'UTC (GMT+0:00) — Coordinated Universal Time',
    labelBn: 'UTC (GMT+০:০০) — সার্বজনীন সময়',
  },
] as const;

export interface StaffWorkspaceState {
  org: StoredOrgSummary | null;
  activeSessionId: string | null;
}

const STORAGE_PREFIX = 'qp:workspace:';

export function loadStaffWorkspace(userId: string): StaffWorkspaceState {
  if (typeof window === 'undefined' || !userId) {
    return { org: null, activeSessionId: null };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) {
      return { org: null, activeSessionId: null };
    }
    const parsed = JSON.parse(raw) as Partial<StaffWorkspaceState>;
    return {
      org: parsed.org ?? null,
      activeSessionId:
        typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : null,
    };
  } catch {
    return { org: null, activeSessionId: null };
  }
}

export function saveStaffWorkspace(
  userId: string,
  next: StaffWorkspaceState,
): void {
  if (typeof window === 'undefined' || !userId) {
    return;
  }
  try {
    const prev = loadStaffWorkspace(userId);
    const prevSameOrg =
      prev.org && next.org && prev.org.id === next.org.id ? prev.org : null;
    const mergedOrg: StoredOrgSummary | null = next.org
      ? {
          ...(prevSameOrg ?? {}),
          ...next.org,
        }
      : null;

    window.localStorage.setItem(
      `${STORAGE_PREFIX}${userId}`,
      JSON.stringify({
        org: mergedOrg,
        activeSessionId: next.activeSessionId,
      }),
    );
  } catch {
    // Ignore storage quota / private-mode write errors cleanly
  }
}

export interface StoredSessionSchedule {
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime?: string; // HH:mm (24h)
  location?: string;
}

const SESSION_SCHEDULE_PREFIX = 'qp:session-schedule:';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

function toBnDigits(input: string): string {
  return input.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTimeHHmm(value: string): boolean {
  return TIME_HHMM_RE.test(value);
}

export function getLocalDateIso(
  date: Date = new Date(),
  timeZone = 'Asia/Dhaka',
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: timeZone || 'Asia/Dhaka',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) {
      const candidate = `${y}-${m}-${d}`;
      if (isValidIsoDate(candidate)) return candidate;
    }
  } catch {
    // Fallback below
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeHHmm(
  date: Date = new Date(),
  timeZone = 'Asia/Dhaka',
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: timeZone || 'Asia/Dhaka',
    }).formatToParts(date);
    const h = parts.find((p) => p.type === 'hour')?.value;
    const min = parts.find((p) => p.type === 'minute')?.value;
    if (h && min) {
      const normalizedHour = h === '24' ? '00' : h;
      const candidate = `${normalizedHour}:${min}`;
      if (isValidTimeHHmm(candidate)) return candidate;
    }
  } catch {
    // Fallback below
  }
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function formatScheduleTime12h(
  hhmm: string | undefined | null,
  isBn: boolean,
): string | null {
  if (!hhmm || !isValidTimeHHmm(hhmm)) return null;
  const [hour24, minute] = hhmm.split(':').map(Number);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const paddedMin = String(minute).padStart(2, '0');
  if (isBn) {
    let period = 'রাত';
    if (hour24 >= 5 && hour24 < 12) period = 'সকাল';
    else if (hour24 >= 12 && hour24 < 16) period = 'দুপুর';
    else if (hour24 >= 16 && hour24 < 18) period = 'বিকাল';
    else if (hour24 >= 18 && hour24 < 20) period = 'সন্ধ্যা';
    return `${period} ${toBnDigits(`${String(hour12).padStart(2, '0')}:${paddedMin}`)}`;
  }
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  return `${String(hour12).padStart(2, '0')}:${paddedMin} ${meridiem}`;
}

export function loadSessionSchedule(
  sessionId: string,
): StoredSessionSchedule | null {
  if (typeof window === 'undefined' || !sessionId) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(
      `${SESSION_SCHEDULE_PREFIX}${sessionId}`,
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionSchedule>;
    if (
      typeof parsed.scheduledDate !== 'string' ||
      !isValidIsoDate(parsed.scheduledDate)
    ) {
      return null;
    }
    const scheduledTime =
      typeof parsed.scheduledTime === 'string' &&
      isValidTimeHHmm(parsed.scheduledTime)
        ? parsed.scheduledTime
        : undefined;
    const location =
      typeof parsed.location === 'string' && parsed.location.trim().length > 0
        ? parsed.location.trim().slice(0, 120)
        : undefined;
    return {
      scheduledDate: parsed.scheduledDate,
      scheduledTime,
      location,
    };
  } catch {
    return null;
  }
}

export function saveSessionSchedule(
  sessionId: string,
  schedule: StoredSessionSchedule,
): void {
  if (typeof window === 'undefined' || !sessionId) {
    return;
  }
  if (!isValidIsoDate(schedule.scheduledDate)) {
    return;
  }
  try {
    const payload: StoredSessionSchedule = {
      scheduledDate: schedule.scheduledDate,
      scheduledTime:
        schedule.scheduledTime && isValidTimeHHmm(schedule.scheduledTime)
          ? schedule.scheduledTime
          : undefined,
      location:
        schedule.location && schedule.location.trim().length > 0
          ? schedule.location.trim().slice(0, 120)
          : undefined,
    };
    window.localStorage.setItem(
      `${SESSION_SCHEDULE_PREFIX}${sessionId}`,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore storage quota / private-mode write errors cleanly
  }
}

