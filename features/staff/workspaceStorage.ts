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
