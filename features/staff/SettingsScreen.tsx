import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  FileBarChart2,
  Gauge,
  Globe,
  Headphones,
  History,
  Hourglass,
  Info,
  LogOut,
  MapPin,
  MessageSquare,
  Minus,
  Pencil,
  Phone,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { EmptyState } from '../../components/ui/empty-state';
import { Input } from '../../components/ui/input';
import { Toast } from '../../components/ui/toast';
import { ApiClientError } from '../../lib/api-client';
import { UuidSchema, type OrgRole } from '../../lib/contracts/common';
import {
  AddMemberByEmailInputSchema,
  type AddMemberResponse,
} from '../../lib/contracts/p1';
import { RequireStaffAuth } from '../auth/RequireStaffAuth';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CHAMBER_TIMEZONE_OPTIONS,
  loadStaffWorkspace,
  saveStaffWorkspace,
  type StoredOrgSummary,
  type ThermalPaperWidth,
} from './workspaceStorage';

export interface SettingsScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

type SettingsSectionId =
  | 'general'
  | 'queue'
  | 'notifications'
  | 'team'
  | 'hardware';

const DEFAULT_SPECIALTIES = [
  'Medicine',
  'Cardiology Consultation',
  'General Practice',
];

const DEFAULT_SMS_TEMPLATE_EN =
  "Dear Patient, there are {remaining_count} patients ahead of Serial #{serial}. Please arrive at {doctor_name}'s chamber room shortly. Live tracker: {live_url}";

const DEFAULT_SMS_TEMPLATE_BN =
  'সম্মানিত রোগী, সিরিয়াল #{serial} এর পর আর {remaining_count} জন রোগী বাকি আছে। অনুগ্রহ করে {doctor_name}-এর চেম্বার রুমে অবিলম্বে উপস্থিত হোন। লাইভ ট্র্যাকার: {live_url}';

const PACE_PRESETS = [
  { minutes: 5, subEn: 'Quick / Follow-up', subBn: 'দ্রুত / ফলোআপ' },
  { minutes: 7, subEn: 'Standard', subBn: 'আদর্শ সময়' },
  { minutes: 10, subEn: 'Specialist / New', subBn: 'বিশেষজ্ঞ / নতুন' },
  { minutes: 15, subEn: 'Procedural / Long', subBn: 'প্রসিডিউরাল / দীর্ঘ' },
] as const;

interface ToggleSwitchProps {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}

function ToggleSwitch({ id, checked, onChange, label }: ToggleSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
        checked ? 'bg-primary' : 'bg-outline-variant'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export function SettingsScreen({ auth, onNavigate }: SettingsScreenProps) {
  const { t, n } = useLanguage();
  const userId = auth.user?.id ?? null;

  const [activeTab, setActiveTab] = useState<SettingsSectionId>('general');
  const [workspaceOrg, setWorkspaceOrg] = useState<StoredOrgSummary | null>(
    null,
  );
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  // Editable chamber & operational settings (persisted to staff workspace)
  const [chamberName, setChamberName] = useState('');
  const [consultantName, setConsultantName] = useState('');
  const [hotline, setHotline] = useState('');
  const [address, setAddress] = useState('');
  const [timezone, setTimezone] = useState('Asia/Dhaka');
  const [specialties, setSpecialties] = useState<string[]>(DEFAULT_SPECIALTIES);
  const [addingSpecialty, setAddingSpecialty] = useState(false);
  const [newSpecialtyText, setNewSpecialtyText] = useState('');

  // Queue & Pace Calibration
  const [serviceMinutes, setServiceMinutes] = useState<number>(7);
  const [adaptivePace, setAdaptivePace] = useState<boolean>(true);
  const [bufferMinutes, setBufferMinutes] = useState<number>(1);
  const [maxCapacity, setMaxCapacity] = useState<number>(40);
  const [autoCloseWalkin, setAutoCloseWalkin] = useState<boolean>(true);

  // SMS & Alerts
  const [nearTurnThreshold, setNearTurnThreshold] = useState<number>(3);
  const [tokenCreationSms, setTokenCreationSms] = useState<boolean>(true);
  const [whatsappGateway, setWhatsappGateway] = useState<boolean>(true);
  const [smsTemplateCustom, setSmsTemplateCustom] = useState<string | null>(
    null,
  );
  const [editingSmsTemplate, setEditingSmsTemplate] = useState<boolean>(false);

  // Hardware & ESC/POS
  const [printerWidth, setPrinterWidth] = useState<ThermalPaperWidth>('58mm');
  const [autoCut, setAutoCut] = useState<boolean>(true);

  // Team invite form (POST /api/orgs/:id/members by email)
  const [targetOrgId, setTargetOrgId] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<OrgRole>('receptionist');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [confirmInviteOpen, setConfirmInviteOpen] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<{
    orgId: string;
    email: string;
    role: OrgRole;
  } | null>(null);
  const [linkedMembers, setLinkedMembers] = useState<AddMemberResponse[]>([]);

  // Danger Zone dialogs
  const [closeQueueDialogOpen, setCloseQueueDialogOpen] = useState(false);
  const [closingSession, setClosingSession] = useState(false);
  const [signOutDialogOpen, setSignOutDialogOpen] = useState(false);

  // Feedback & state
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [copiedField, setCopiedField] = useState<'user' | 'org' | 'email' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeSub, setNoticeSub] = useState<string | null>(null);

  const inviteInputRef = useRef<HTMLInputElement | null>(null);

  const hydrateFromWorkspace = (org: StoredOrgSummary | null) => {
    if (!org) {
      setChamberName('');
      setConsultantName('');
      setHotline('');
      setAddress('');
      setTimezone('Asia/Dhaka');
      setSpecialties(DEFAULT_SPECIALTIES);
      setServiceMinutes(7);
      setAdaptivePace(true);
      setBufferMinutes(1);
      setMaxCapacity(40);
      setAutoCloseWalkin(true);
      setNearTurnThreshold(3);
      setTokenCreationSms(true);
      setWhatsappGateway(true);
      setSmsTemplateCustom(null);
      setPrinterWidth('58mm');
      setAutoCut(true);
      setTargetOrgId('');
      return;
    }

    setChamberName(org.name);
    setConsultantName(org.consultant ?? org.specialty ?? '');
    setHotline(org.hotline ?? '');
    setAddress(org.location ?? '');
    setTimezone(org.timezone || 'Asia/Dhaka');
    const rawSpecialties =
      org.specialties && org.specialties.length > 0
        ? org.specialties
        : org.specialty
          ? [org.specialty, ...DEFAULT_SPECIALTIES]
          : DEFAULT_SPECIALTIES;
    setSpecialties(
      Array.from(
        new Set(
          rawSpecialties
            .map((s) => (s.trim() === 'Medicine (মেডিসিন)' ? 'Medicine' : s.trim()))
            .filter(Boolean),
        ),
      ),
    );
    setServiceMinutes(org.default_service_minutes ?? 7);
    setAdaptivePace(org.adaptive_pace ?? true);
    setBufferMinutes(org.buffer_minutes ?? 1);
    setMaxCapacity(org.max_capacity ?? 40);
    setAutoCloseWalkin(org.auto_close_walkin ?? true);
    setNearTurnThreshold(org.near_turn_threshold ?? 3);
    setTokenCreationSms(org.token_creation_sms ?? true);
    setWhatsappGateway(org.whatsapp_gateway ?? true);
    setSmsTemplateCustom(
      org.sms_template &&
        org.sms_template !== DEFAULT_SMS_TEMPLATE_BN &&
        org.sms_template !== DEFAULT_SMS_TEMPLATE_EN
        ? org.sms_template
        : null,
    );
    setPrinterWidth(org.printer_width ?? '58mm');
    setAutoCut(org.auto_cut ?? true);
    setTargetOrgId(org.id);
  };

  useEffect(() => {
    if (!userId) {
      setWorkspaceOrg(null);
      setActiveSessionId(null);
      hydrateFromWorkspace(null);
      return;
    }
    const saved = loadStaffWorkspace(userId);
    setWorkspaceOrg(saved.org);
    setActiveSessionId(saved.activeSessionId);
    hydrateFromWorkspace(saved.org);
  }, [userId]);

  const showToastNotice = (title: string, description?: string) => {
    setError(null);
    setNotice(title);
    setNoticeSub(description ?? null);
  };

  const handleSaveSettings = () => {
    if (!userId || !workspaceOrg) {
      showToastNotice(
        t('No active chamber to save', 'সংরক্ষণের জন্য কোনো সক্রিয় চেম্বার নেই'),
        t(
          'Create a chamber during onboarding first to save chamber preferences.',
          'সেটিংস সংরক্ষণ করতে প্রথমে একটি চেম্বার তৈরি করুন।',
        ),
      );
      return;
    }

    const updatedOrg: StoredOrgSummary = {
      ...workspaceOrg,
      name: chamberName.trim() || workspaceOrg.name,
      consultant: consultantName.trim() || undefined,
      specialty: specialties[0] ?? workspaceOrg.specialty,
      hotline: hotline.trim() || undefined,
      location: address.trim() || undefined,
      timezone: timezone || workspaceOrg.timezone || 'Asia/Dhaka',
      specialties,
      default_service_minutes: serviceMinutes,
      near_turn_threshold: nearTurnThreshold,
      adaptive_pace: adaptivePace,
      buffer_minutes: bufferMinutes,
      max_capacity: maxCapacity,
      auto_close_walkin: autoCloseWalkin,
      token_creation_sms: tokenCreationSms,
      whatsapp_gateway: whatsappGateway,
      sms_template: smsTemplateCustom ?? undefined,
      printer_width: printerWidth,
      auto_cut: autoCut,
    };

    saveStaffWorkspace(userId, {
      org: updatedOrg,
      activeSessionId,
    });
    setWorkspaceOrg(updatedOrg);
    setEditingSmsTemplate(false);
    showToastNotice(
      t('Settings Saved Successfully', 'সেটিংস সফলভাবে সংরক্ষিত হয়েছে'),
      t(
        'Chamber configuration updated.',
        'চেম্বার কনফিগারেশন আপডেট করা হয়েছে।',
      ),
    );
  };

  const handleDiscardChanges = () => {
    hydrateFromWorkspace(workspaceOrg);
    setAddingSpecialty(false);
    setNewSpecialtyText('');
    setEditingSmsTemplate(false);
    showToastNotice(
      t('Changes Discarded', 'পরিবর্তন বাতিল করা হয়েছে'),
      t(
        'Restored last saved chamber configuration.',
        'সর্বশেষ সংরক্ষিত চেম্বার সেটিংস ফিরিয়ে আনা হয়েছে।',
      ),
    );
  };

  const handleJumpToSection = (section: SettingsSectionId) => {
    setActiveTab(section);
    if (typeof document !== 'undefined') {
      const el = document.getElementById(`settings-section-${section}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const handleAddSpecialty = () => {
    const cleaned = newSpecialtyText.trim();
    if (!cleaned) return;
    setSpecialties((prev) =>
      prev.some((item) => item.toLowerCase() === cleaned.toLowerCase())
        ? prev
        : [...prev, cleaned],
    );
    setNewSpecialtyText('');
    setAddingSpecialty(false);
  };

  const handleRemoveSpecialty = (tag: string) => {
    setSpecialties((prev) => prev.filter((item) => item !== tag));
  };

  const handleCopy = async (value: string, field: 'user' | 'org' | 'email') => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      }
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      setError(
        t(
          'Could not copy to clipboard on this browser.',
          'এই ব্রাউজারে ক্লিপবোর্ডে কপি করা যায়নি।',
        ),
      );
    }
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setNoticeSub(null);
    setMemberError(null);

    const parsedOrgId = UuidSchema.safeParse(targetOrgId.trim());
    if (!parsedOrgId.success) {
      setMemberError(
        t(
          'No active chamber selected. Please refresh or finish chamber setup.',
          'কোনো সক্রিয় চেম্বার পাওয়া যায়নি। অনুগ্রহ করে পেজ রিলোড করুন বা চেম্বার সেটআপ সম্পন্ন করুন।',
        ),
      );
      return;
    }

    const parsedInput = AddMemberByEmailInputSchema.safeParse({
      email: memberEmail.trim(),
      role: memberRole,
    });
    if (!parsedInput.success) {
      setMemberError(
        t('Enter a valid email address.', 'সঠিক ইমেইল ঠিকানা দিন।'),
      );
      return;
    }

    setPendingInvite({
      orgId: parsedOrgId.data,
      email: parsedInput.data.email,
      role: parsedInput.data.role,
    });
    setConfirmInviteOpen(true);
  };

  const handleConfirmInvite = async () => {
    if (!pendingInvite || submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setNoticeSub(null);

    try {
      const invitedEmail = pendingInvite.email;
      const res = await auth.apiClient.addMember(pendingInvite.orgId, {
        email: invitedEmail,
        role: pendingInvite.role,
      });
      const memberRecord: AddMemberResponse = {
        ...res,
        email: res.email ?? invitedEmail,
      };
      setConfirmInviteOpen(false);
      setPendingInvite(null);
      setMemberEmail('');
      setLinkedMembers((prev) => [
        memberRecord,
        ...prev.filter(
          (item) =>
            !(item.org_id === memberRecord.org_id && item.user_id === memberRecord.user_id),
        ),
      ]);
      const displayEmail = memberRecord.email ?? invitedEmail;
      const roleBn = memberRecord.role === 'owner' ? 'মালিক' : 'রিসেপশনিস্ট';
      showToastNotice(
        memberRecord.added
          ? memberRecord.invited
            ? t(
                `Invitation sent to ${displayEmail} as ${memberRecord.role}.`,
                `${displayEmail}-এ ${roleBn} হিসেবে আমন্ত্রণ পাঠানো হয়েছে।`,
              )
            : t(
                `Granted ${memberRecord.role} access to ${displayEmail}.`,
                `${displayEmail}-কে ${roleBn} অ্যাক্সেস দেওয়া হয়েছে।`,
              )
          : t(
              `${displayEmail} already has access to this chamber (${memberRecord.role}).`,
              `${displayEmail} ইতিমধ্যেই এই চেম্বারে যুক্ত আছেন (${roleBn})।`,
            ),
      );
    } catch (err) {
      setConfirmInviteOpen(false);
      setPendingInvite(null);
      if (err instanceof ApiClientError && err.code === 'NOT_FOUND') {
        setError(
          t(
            'Unable to invite staff member. Only organization owners can add members to this chamber.',
            'স্টাফ সদস্যকে আমন্ত্রণ জানানো যায়নি। কেবল চেম্বারের মালিক নতুন সদস্য যুক্ত করতে পারেন।',
          ),
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : t('Unable to invite staff member.', 'স্টাফ সদস্যকে আমন্ত্রণ জানানো যায়নি।'),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseActiveSession = async () => {
    if (!activeSessionId || closingSession) return;
    setClosingSession(true);
    setError(null);
    try {
      const current = await auth.apiClient.getSessionState(activeSessionId);
      if (current.session.status === 'closed') {
        setCloseQueueDialogOpen(false);
        showToastNotice(
          t('Active session is already closed.', 'সক্রিয় সেশন ইতিমধ্যেই বন্ধ রয়েছে।'),
        );
        return;
      }
      await auth.apiClient.setSessionStatus(activeSessionId, {
        status: 'closed',
        expectedVersion: current.session.version,
      });
      if (userId) {
        saveStaffWorkspace(userId, {
          org: workspaceOrg,
          activeSessionId: null,
        });
      }
      setActiveSessionId(null);
      setCloseQueueDialogOpen(false);
      showToastNotice(
        t('Queue session closed & counter reset.', 'কিউ সেশন বন্ধ এবং কাউন্টার রিসেট হয়েছে।'),
        t(
          'You can now open a fresh session starting from #1 on Reception Desk.',
          'আপনি এখন রিসেপশন ডেস্ক থেকে #১ দিয়ে নতুন সেশন চালু করতে পারবেন।',
        ),
      );
    } catch (err) {
      setCloseQueueDialogOpen(false);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Unable to close the active queue session.',
              'সক্রিয় কিউ সেশন বন্ধ করা যায়নি।',
            ),
      );
    } finally {
      setClosingSession(false);
    }
  };

  const handleSignOutAll = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await auth.signOut();
      setSignOutDialogOpen(false);
      onNavigate('/sign-in');
    } finally {
      setSigningOut(false);
    }
  };

  const displayChamberName =
    chamberName.trim() ||
    workspaceOrg?.name ||
    t('Your Chamber Name', 'আপনার চেম্বারের নাম');
  const displayDoctorName =
    consultantName.trim() ||
    (auth.user?.email
      ? auth.user.email.split('@')[0]
      : t('Consultant Doctor', 'বিশেষজ্ঞ চিকিৎসক'));
  const displayAddress =
    address.trim() ||
    workspaceOrg?.location ||
    t('Chamber Reception • Dhaka', 'চেম্বার রিসেপশন • ঢাকা');
  const displayTimezone = timezone || workspaceOrg?.timezone || 'Asia/Dhaka';

  const activeSmsTemplate =
    smsTemplateCustom ?? t(DEFAULT_SMS_TEMPLATE_EN, DEFAULT_SMS_TEMPLATE_BN);

  const renderedSmsPreview = useMemo(() => {
    return activeSmsTemplate
      .replace(/\{serial\}/g, n('A-18'))
      .replace(/\{remaining_count\}/g, n(nearTurnThreshold))
      .replace(/\{doctor_name\}/g, displayDoctorName)
      .replace(/\{live_url\}/g, 'qpulse.bd/q/krm18');
  }, [activeSmsTemplate, nearTurnThreshold, displayDoctorName, n]);

  const smsCharCount = renderedSmsPreview.length;
  const smsSegments = Math.max(1, Math.ceil(smsCharCount / 160));

  const formatSpecialtyTag = (tag: string) => {
    if (tag === 'Medicine') return t('Medicine', 'মেডিসিন');
    if (tag === 'Cardiology Consultation') {
      return t('Cardiology Consultation', 'কার্ডিওলজি পরামর্শ');
    }
    if (tag === 'General Practice') {
      return t('General Practice', 'সাধারণ চিকিৎসা');
    }
    return tag;
  };

  const operatorInitials = (auth.user?.email ?? 'ST')
    .slice(0, 2)
    .toUpperCase();
  const operatorLabel = auth.user?.email
    ? auth.user.email.split('@')[0]
    : t('Authenticated Staff', 'স্টাফ অপারেটর');

  const navTabs: ReadonlyArray<{
    id: SettingsSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'general',
      label: t('General & Chamber Profile', 'চেম্বার পরিচিতি'),
      icon: Building2,
    },
    {
      id: 'queue',
      label: t('Queue & Pace Calibration', 'গতি নির্ধারণ'),
      icon: Gauge,
    },
    {
      id: 'notifications',
      label: t('SMS & Alerts', 'এসএমএস নোটিফিকেশন'),
      icon: MessageSquare,
    },
    {
      id: 'team',
      label: t('Staff & Access', 'কর্মী ও পারমিশন'),
      icon: Users,
    },
    {
      id: 'hardware',
      label: t('Printers & ESC/POS', 'প্রিন্টার ও রশিদ'),
      icon: Printer,
    },
  ];

  return (
    <RequireStaffAuth auth={auth} fromPath="/settings" onNavigate={onNavigate}>
      <main className="w-full min-h-screen bg-surface pb-12">
        {/* Header Section with Title & Quick Actions */}
        <section className="px-4 sm:px-6 lg:px-8 py-6 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-surface-bright">
          <div className="flex flex-col">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h1 className="font-display text-2xl sm:text-[32px] sm:leading-[40px] font-semibold text-on-surface tracking-tight">
                {t('Business Settings', 'চেম্বার ও বিজনেস সেটিংস')}
              </h1>
            </div>
            <p className="text-sm text-on-surface-variant max-w-3xl">
              {t(
                'Manage chamber profile, adaptive patient pace calibration, automated SMS alert rules, thermal printer hardware, and receptionist staff access.',
                'চেম্বার পরিচিতি, রোগীর গড় সময় নির্ধারণ, স্বয়ংক্রিয় এসএমএস সতর্কতা, থার্মাল প্রিন্টার এবং কর্মীদের অ্যাক্সেস পরিচালনা করুন।',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDiscardChanges}
              className="min-h-[44px] px-4 sm:px-5 py-2.5 bg-surface-container-lowest text-on-surface hover:bg-surface-container-high rounded-xl text-[13px] font-semibold shadow-xs border border-outline-variant/25 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <History className="h-4 w-4 text-outline" aria-hidden="true" />
              <span>{t('Discard Changes', 'পরিবর্তন বাতিল')}</span>
            </button>
            <button
              type="button"
              onClick={handleSaveSettings}
              className="min-h-[44px] px-4 sm:px-5 py-2.5 bg-primary text-on-primary hover:bg-primary-container rounded-xl text-[13px] font-semibold shadow-sm transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{t('Save Settings', 'পরিবর্তন সংরক্ষণ করুন')}</span>
            </button>
          </div>
        </section>

        {/* Segmented Navigation Pills */}
        <div className="px-4 sm:px-6 lg:px-8 pt-2 pb-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label={t('Settings sections', 'সেটিংস বিভাগ')}
              className="inline-flex p-1 bg-surface-container-low rounded-xl shadow-xs gap-1 min-w-max border border-outline-variant/20"
            >
              {navTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleJumpToSection(tab.id)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs sm:text-[13px] font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary text-on-primary shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="nav"
                onClick={() => onNavigate('/system-states')}
              >
                <Gauge className="h-4 w-4" aria-hidden="true" />
                <span>{t('System States', 'সিস্টেম স্টেট')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="nav"
                onClick={() => onNavigate('/reports')}
              >
                <FileBarChart2 className="h-4 w-4" aria-hidden="true" />
                <span>{t('Owner Reports', 'দৈনিক রিপোর্ট')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="nav"
                onClick={() => onNavigate('/onboarding')}
              >
                <Building2 className="h-4 w-4" aria-hidden="true" />
                <span>{t('New Chamber', 'নতুন চেম্বার')}</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Toast Feedback Region */}
        <div className="px-4 sm:px-6 lg:px-8 space-y-3 mb-4">
          {error ? (
            <Toast
              variant="error"
              title={t('Settings & Access Error', 'সেটিংস ও অ্যাক্সেস ত্রুটি')}
              description={error}
              onDismiss={() => setError(null)}
            />
          ) : null}

          {notice ? (
            <Toast
              variant="success"
              title={notice}
              description={noticeSub ?? undefined}
              onDismiss={() => {
                setNotice(null);
                setNoticeSub(null);
              }}
            />
          ) : null}
        </div>

        {/* Main 6-Section Settings Canvas */}
        <div className="px-4 sm:px-6 lg:px-8 space-y-6">
          {/* SECTION 1: Chamber Profile */}
          <section
            id="settings-section-general"
            aria-labelledby="heading-chamber-profile"
            className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-5 border-b border-outline-variant/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="heading-chamber-profile"
                    className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                  >
                    {t('Chamber Profile', 'চেম্বার পরিচিতি')}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Public metadata rendered on patient SMS, QR status slips, and chamber monitors',
                      'রোগীর এসএমএস, QR স্ট্যাটাস স্লিপ এবং চেম্বার ডিসপ্লেতে প্রদর্শিত পাবলিক তথ্য',
                    )}
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 bg-surface-container text-primary rounded-full text-xs font-semibold inline-flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full bg-primary animate-pulse"
                  aria-hidden="true"
                />
                {t('Verified Practice', 'নিবন্ধিত চেম্বার')}
              </span>
            </div>

            {workspaceOrg ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {/* Chamber / Clinic Name */}
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="settings-chamber-name"
                      className="text-[13px] text-on-surface font-semibold"
                    >
                      {t('Chamber / Clinic Name', 'চেম্বার / ক্লিনিকের নাম')}
                    </label>
                    <input
                      id="settings-chamber-name"
                      type="text"
                      value={chamberName}
                      onChange={(e) => setChamberName(e.target.value)}
                      placeholder={t(
                        "Dr. Karim's Consultation Chamber",
                        'ডা. করিমের চেম্বার',
                      )}
                      className="h-12 px-3.5 bg-surface-container-lowest text-on-surface text-sm rounded-lg border border-outline-variant/35 shadow-2xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
                    />
                  </div>

                  {/* Consultant Doctor & Degrees */}
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="settings-consultant-name"
                      className="text-[13px] text-on-surface font-semibold"
                    >
                      {t(
                        'Consultant Doctor & Degrees',
                        'চিকিৎসকের নাম ও ডিগ্রি',
                      )}
                    </label>
                    <input
                      id="settings-consultant-name"
                      type="text"
                      value={consultantName}
                      onChange={(e) => setConsultantName(e.target.value)}
                      placeholder={t(
                        'e.g. Dr. M. Karim (MBBS, FCPS Medicine)',
                        'যেমন: ডা. এম. করিম (এমবিবিএস, এফসিপিএস মেডিসিন)',
                      )}
                      className="h-12 px-3.5 bg-surface-container-lowest text-on-surface text-sm rounded-lg border border-outline-variant/35 shadow-2xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
                    />
                  </div>

                  {/* Chamber Hotline Contact */}
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="settings-hotline"
                      className="text-[13px] text-on-surface font-semibold"
                    >
                      {t('Chamber Hotline Contact', 'চেম্বারের হটলাইন নম্বর')}
                    </label>
                    <div className="relative">
                      <Phone
                        className="absolute left-3.5 top-3.5 h-4 w-4 text-outline"
                        aria-hidden="true"
                      />
                      <input
                        id="settings-hotline"
                        type="tel"
                        value={hotline}
                        onChange={(e) => setHotline(e.target.value)}
                        placeholder="+880 1XXX-XXXXXX"
                        className="h-12 pl-10 pr-3.5 w-full bg-surface-container-lowest text-on-surface font-mono text-sm rounded-lg border border-outline-variant/35 shadow-2xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Physical Address */}
                  <div className="flex flex-col gap-1.5 md:col-span-2">
                    <label
                      htmlFor="settings-address"
                      className="text-[13px] text-on-surface font-semibold"
                    >
                      {t(
                        'Physical Address (Printed on Slips)',
                        'চেম্বারের ঠিকানা (স্লিপে মুদ্রিত হবে)',
                      )}
                    </label>
                    <div className="relative">
                      <MapPin
                        className="absolute left-3.5 top-3.5 h-4 w-4 text-outline"
                        aria-hidden="true"
                      />
                      <input
                        id="settings-address"
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder={t(
                          'Plot 12, Block C, Mirpur-10 Circle, Dhaka - 1216',
                          'প্লট ১২, ব্লক সি, মিরপুর-১০ গোলচত্বর, ঢাকা - ১২১৬',
                        )}
                        className="h-12 pl-10 pr-3.5 w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg border border-outline-variant/35 shadow-2xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
                      />
                    </div>
                  </div>

                  {/* Standard Timezone (Editable) */}
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="settings-timezone"
                      className="text-[13px] text-on-surface font-semibold"
                    >
                      {t('Standard Timezone', 'সময় অঞ্চল')}
                    </label>
                    <div className="relative">
                      <Globe
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-primary"
                        aria-hidden="true"
                      />
                      <select
                        id="settings-timezone"
                        value={displayTimezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        className="h-12 pl-10 pr-8 w-full bg-surface-container-lowest text-on-surface text-xs sm:text-sm font-medium rounded-lg border border-outline-variant/35 shadow-2xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors cursor-pointer"
                      >
                        {!CHAMBER_TIMEZONE_OPTIONS.some(
                          (opt) => opt.value === displayTimezone,
                        ) ? (
                          <option value={displayTimezone}>{displayTimezone}</option>
                        ) : null}
                        {CHAMBER_TIMEZONE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {t(opt.labelEn, opt.labelBn)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Active Workspace Identity & UUID Copy Bar */}
                <div className="mt-5 rounded-xl bg-surface-container-low/80 border border-outline-variant/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                    <span className="text-xs font-semibold text-on-surface">
                      {workspaceOrg.name}
                    </span>
                    <span className="text-xs text-on-surface-variant">
                      {t('Organization UUID:', 'অর্গানাইজেশন UUID:')}{' '}
                      <code className="font-mono text-on-surface font-medium">
                        {workspaceOrg.id}
                      </code>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopy(workspaceOrg.id, 'org')}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      {copiedField === 'org' ? (
                        <>
                          <Check
                            className="h-3.5 w-3.5 text-primary"
                            aria-hidden="true"
                          />
                          <span>{t('Copied Org ID', 'অর্গ আইডি কপি হয়েছে')}</span>
                        </>
                      ) : (
                        <>
                          <Copy
                            className="h-3.5 w-3.5 text-primary"
                            aria-hidden="true"
                          />
                          <span>{t('Copy Org UUID', 'অর্গ UUID কপি করুন')}</span>
                        </>
                      )}
                    </button>
                    {auth.user?.id ? (
                      <button
                        type="button"
                        onClick={() => void handleCopy(auth.user!.id, 'user')}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        {copiedField === 'user' ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-primary"
                              aria-hidden="true"
                            />
                            <span>{t('Copied User ID', 'ইউজার আইডি কপি হয়েছে')}</span>
                          </>
                        ) : (
                          <>
                            <Copy
                              className="h-3.5 w-3.5 text-primary"
                              aria-hidden="true"
                            />
                            <span>{t('Copy My UUID', 'আমার UUID কপি করুন')}</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Chamber Specialties & Focus Areas */}
                <div className="mt-5 pt-4 border-t border-outline-variant/15">
                  <p className="text-[13px] text-on-surface font-semibold mb-2.5">
                    {t(
                      'Chamber Specialties & Focus Areas',
                      'চেম্বারের বিশেষত্ব ও বিভাগসমূহ',
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {specialties.map((tag) => {
                      const displayTag = formatSpecialtyTag(tag);
                      return (
                        <span
                          key={tag}
                          className="inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface-container-high text-on-surface text-xs font-medium whitespace-nowrap"
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-primary shrink-0"
                            aria-hidden="true"
                          />
                          <span>{displayTag}</span>
                          <button
                            type="button"
                            aria-label={t(
                              `Remove specialty ${displayTag}`,
                              `${displayTag} সরান`,
                            )}
                            onClick={() => handleRemoveSpecialty(tag)}
                            className="ml-0.5 rounded-full p-0.5 text-on-surface-variant hover:text-error hover:bg-error-container/50 transition-colors cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </span>
                      );
                    })}

                    {addingSpecialty ? (
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={t('New specialty name', 'নতুন বিশেষত্বের নাম')}
                          value={newSpecialtyText}
                          onChange={(e) => setNewSpecialtyText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddSpecialty();
                            }
                          }}
                          placeholder={t('e.g. Pediatrics', 'যেমন: শিশু রোগ')}
                          className="min-h-[36px] h-9 rounded-full border border-primary/50 bg-surface-container-lowest px-3.5 text-xs text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/25"
                        />
                        <button
                          type="button"
                          onClick={handleAddSpecialty}
                          className="min-h-[36px] h-9 rounded-full bg-primary px-3.5 text-xs font-semibold text-on-primary hover:bg-primary-container whitespace-nowrap cursor-pointer"
                        >
                          {t('Add', 'যোগ করুন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingSpecialty(false);
                            setNewSpecialtyText('');
                          }}
                          className="min-h-[36px] h-9 rounded-full bg-surface-container px-3 text-xs font-semibold text-on-surface-variant hover:text-on-surface whitespace-nowrap cursor-pointer"
                        >
                          {t('Cancel', 'বাতিল')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAddingSpecialty(true)}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface-container text-primary hover:bg-surface-container-high text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('Add Specialty', 'নতুন বিশেষত্ব যোগ করুন')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                icon={Building2}
                title={t('No active chamber selected', 'কোনো সক্রিয় চেম্বার নির্বাচিত নেই')}
                description={t(
                  'Create a chamber organization first, or load an active queue session from the Dashboard.',
                  'প্রথমে একটি চেম্বার তৈরি করুন অথবা ড্যাশবোর্ড থেকে একটি সক্রিয় সেশন লোড করুন।',
                )}
                actionLabel={t('Create Chamber', 'চেম্বার তৈরি করুন')}
                onAction={() => onNavigate('/onboarding')}
              />
            )}
          </section>

          {/* SECTION 2: Queue & Patient Pace Calibration */}
          <section
            id="settings-section-queue"
            aria-labelledby="heading-pace-calibration"
            className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-5 border-b border-outline-variant/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <Hourglass className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="heading-pace-calibration"
                    className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                  >
                    {t(
                      'Queue & Patient Pace Calibration',
                      'পরামর্শের সময় ও গতি নির্ধারণ',
                    )}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Calibrate smart wait times and rolling session pace predictions for waiting patients',
                      'অপেক্ষমাণ রোগীদের জন্য স্মার্ট অপেক্ষার সময় ও পরামর্শের গড় গতি নির্ধারণ করুন',
                    )}
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 bg-surface-container text-primary rounded-full text-xs font-semibold inline-flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                {t('Dynamic Engine Active', 'ডাইনামিক ইঞ্জিন সক্রিয়')}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left 7 Cols: Stepper, Presets, Adaptive Pace Toggle */}
              <div className="lg:col-span-7 flex flex-col gap-5">
                <div>
                  <div className="text-[13px] text-on-surface font-semibold mb-2">
                    {t(
                      'Standard Consultation Duration',
                      'প্রতি রোগীর গড় পরামর্শের সময়',
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="inline-flex items-center bg-surface-container rounded-xl p-1">
                      <button
                        type="button"
                        aria-label={t(
                          'Decrease consultation duration',
                          'পরামর্শের সময় কমান',
                        )}
                        onClick={() =>
                          setServiceMinutes((prev) => Math.max(2, prev - 1))
                        }
                        className="w-10 h-10 flex items-center justify-center rounded-lg bg-surface-container-lowest text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <div className="px-5 text-center min-w-[104px]">
                        <span className="font-mono text-xl font-bold text-primary tabular-nums">
                          {t(`${serviceMinutes} mins`, `${n(serviceMinutes)} মিনিট`)}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={t(
                          'Increase consultation duration',
                          'পরামর্শের সময় বাড়ান',
                        )}
                        onClick={() =>
                          setServiceMinutes((prev) => Math.min(60, prev + 1))
                        }
                        className="w-10 h-10 flex items-center justify-center rounded-lg bg-surface-container-lowest text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-xs text-on-surface-variant max-w-xs leading-relaxed">
                      {t(
                        'Default fallback pace used until rolling consultation completion timestamps calibrate active session speed.',
                        'চলমান সেশনের প্রকৃত পরামর্শের সময় হিসাব না হওয়া পর্যন্ত এই ডিফল্ট গড় সময় ব্যবহৃত হবে।',
                      )}
                    </p>
                  </div>
                </div>

                {/* Fast Presets */}
                <div>
                  <span className="text-xs font-medium text-on-surface-variant block mb-2">
                    {t('Select Fast Presets:', 'দ্রুত প্রিসেট বেছে নিন:')}
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {PACE_PRESETS.map((preset) => {
                      const isActive = serviceMinutes === preset.minutes;
                      const presetLabel = t(preset.subEn, preset.subBn);
                      return (
                        <button
                          key={preset.minutes}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => setServiceMinutes(preset.minutes)}
                          className={`min-h-[60px] px-3.5 py-2.5 rounded-xl transition-all text-left cursor-pointer ${
                            isActive
                              ? 'bg-primary text-on-primary shadow-sm'
                              : 'bg-surface-container-low text-on-surface hover:bg-surface-container'
                          }`}
                        >
                          <span className="block text-[15px] font-semibold">
                            {t(`${preset.minutes} mins`, `${n(preset.minutes)} মি.`)}
                          </span>
                          <span
                            className={`block text-[11px] ${
                              isActive
                                ? 'text-on-primary-container'
                                : 'text-on-surface-variant'
                            }`}
                          >
                            {isActive
                              ? t(`${presetLabel} (Active)`, `${presetLabel} (সক্রিয়)`)
                              : presetLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Adaptive Pace Learning Switch */}
                <div className="p-4 rounded-xl bg-surface-container-low flex items-start gap-3.5">
                  <div className="mt-0.5">
                    <ToggleSwitch
                      id="toggle-adaptive-pace"
                      checked={adaptivePace}
                      onChange={setAdaptivePace}
                      label={t('Adaptive Pace Learning', 'স্বয়ংক্রিয় সময় সামঞ্জস্য')}
                    />
                  </div>
                  <div>
                    <p className="text-[13px] text-on-surface font-semibold">
                      {t('Adaptive Pace Learning', 'স্বয়ংক্রিয় সময় সামঞ্জস্য')}
                    </p>
                    <p className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
                      {t(
                        "Automatically adjusts remaining wait range estimates on patient slips and live tracker based on actual consultation speed during today's session.",
                        'আজকের সেশনে রোগী দেখার প্রকৃত গতি অনুযায়ী স্লিপ ও লাইভ ট্র্যাকারে সম্ভাব্য অপেক্ষার সময় স্বয়ংক্রিয়ভাবে আপডেট করে।',
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {/* Right 5 Cols: Session Limits & Buffer */}
              <div className="lg:col-span-5 flex flex-col justify-between p-5 bg-surface-container rounded-xl">
                <div className="space-y-4">
                  <h3 className="font-display text-base font-semibold text-on-surface">
                    {t('Session Limits & Buffer', 'সেশন সীমা ও বিরতি')}
                  </h3>

                  <div className="flex items-center justify-between gap-3 py-1">
                    <div>
                      <p className="text-[13px] font-medium text-on-surface">
                        {t('Inter-patient Buffer Time', 'রোগী প্রতি বিরতির সময়')}
                      </p>
                      <p className="text-[11px] text-on-surface-variant">
                        {t(
                          'Entry & exit gap between patients',
                          'একজন বের হয়ে আরেকজন প্রবেশের ব্যবধান',
                        )}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 bg-surface-container-lowest p-1 rounded-xl shadow-2xs shrink-0">
                      <button
                        type="button"
                        aria-label={t('Decrease buffer time', 'বিরতির সময় কমান')}
                        onClick={() =>
                          setBufferMinutes((prev) => Math.max(0, prev - 1))
                        }
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="font-mono text-xs font-bold text-primary px-2 tabular-nums whitespace-nowrap">
                        {t(`${bufferMinutes} min`, `${n(bufferMinutes)} মি.`)}
                      </span>
                      <button
                        type="button"
                        aria-label={t('Increase buffer time', 'বিরতির সময় বাড়ান')}
                        onClick={() =>
                          setBufferMinutes((prev) => Math.min(10, prev + 1))
                        }
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-1">
                    <div>
                      <p className="text-[13px] font-medium text-on-surface">
                        {t('Max Session Capacity', 'প্রতি সেশনে সর্বোচ্চ সিরিয়াল')}
                      </p>
                      <p className="text-[11px] text-on-surface-variant">
                        {t('Daily walk-in patient cap', 'সর্বোচ্চ রোগীর ধারণক্ষমতা')}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 bg-surface-container-lowest p-1 rounded-xl shadow-2xs shrink-0">
                      <button
                        type="button"
                        aria-label={t(
                          'Decrease max session capacity',
                          'সর্বোচ্চ রোগীর সংখ্যা কমান',
                        )}
                        onClick={() =>
                          setMaxCapacity((prev) => Math.max(10, prev - 5))
                        }
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="font-mono text-xs font-bold text-primary px-2 tabular-nums whitespace-nowrap">
                        {t(`${maxCapacity} Patients`, `${n(maxCapacity)} জন`)}
                      </span>
                      <button
                        type="button"
                        aria-label={t(
                          'Increase max session capacity',
                          'সর্বোচ্চ রোগীর সংখ্যা বাড়ান',
                        )}
                        onClick={() =>
                          setMaxCapacity((prev) => Math.min(200, prev + 5))
                        }
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-1">
                    <div>
                      <p className="text-[13px] font-medium text-on-surface">
                        {t('Auto-close Walk-in Reception', 'রিসেপশন স্বয়ংক্রিয় বন্ধ')}
                      </p>
                      <p className="text-[11px] text-on-surface-variant">
                        {t(
                          'Stop issuing new walk-ins when cap is reached',
                          'কোটা পূর্ণ হলে নতুন টোকেন ইস্যু বন্ধ হবে',
                        )}
                      </p>
                    </div>
                    <ToggleSwitch
                      id="toggle-auto-close"
                      checked={autoCloseWalkin}
                      onChange={setAutoCloseWalkin}
                      label={t(
                        'Auto-close Walk-in Reception',
                        'রিসেপশন স্বয়ংক্রিয় বন্ধ',
                      )}
                    />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-outline-variant/25 flex items-center gap-2 text-on-surface-variant text-[11px]">
                  <Info
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t(
                      `Wait ranges always display conservative min–max windows in ${displayTimezone}.`,
                      `অপেক্ষার সময় সর্বদা ${displayTimezone} সময় অঞ্চলে নিরাপদ সর্বনিম্ন–সর্বোচ্চ পরিসরে দেখানো হয়।`,
                    )}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 3: SMS & WhatsApp Alerts */}
          <section
            id="settings-section-notifications"
            aria-labelledby="heading-sms-alerts"
            className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-5 border-b border-outline-variant/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="heading-sms-alerts"
                    className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                  >
                    {t('SMS & WhatsApp Alerts', 'অগ্রিম এসএমএস ও হোয়াটসঅ্যাপ সতর্কতা')}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Automated notifications sent prior to patient call-in to avoid missed tokens',
                      'সিরিয়াল মিস হওয়া এড়াতে রোগী ডাকার আগেই স্বয়ংক্রিয় নোটিফিকেশন পাঠানো হয়',
                    )}
                  </p>
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 bg-surface-container-high px-3 py-1 rounded-full text-on-surface text-xs font-medium">
                <span>{t('BTRC Masked:', 'বিটিআরসি মাস্কড:')}</span>
                <strong className="text-primary font-bold">QueuePulse</strong>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Configuration Controls */}
              <div className="lg:col-span-6 space-y-4">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="settings-near-turn-threshold"
                    className="text-[13px] text-on-surface font-semibold"
                  >
                    {t(
                      'Near-Turn Notification Threshold',
                      'কতজন রোগী পূর্বে সতর্কতা বার্তা যাবে',
                    )}
                  </label>
                  <select
                    id="settings-near-turn-threshold"
                    value={nearTurnThreshold}
                    onChange={(e) =>
                      setNearTurnThreshold(Number(e.target.value))
                    }
                    className="h-12 px-3.5 bg-surface-container-lowest text-on-surface text-sm rounded-lg border border-outline-variant/35 shadow-2xs focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 cursor-pointer"
                  >
                    <option value={1}>
                      {t(
                        '1 patient ahead (Immediate)',
                        '১ জন বাকি থাকতে (তাৎক্ষণিক)',
                      )}
                    </option>
                    <option value={2}>
                      {t(
                        '2 patients ahead (10–15 mins approx)',
                        '২ জন বাকি থাকতে (প্রায় ১০–১৫ মি.)',
                      )}
                    </option>
                    <option value={3}>
                      {t(
                        '3 patients ahead (Recommended)',
                        '৩ জন বাকি থাকতে (আদর্শ ব্যবধান)',
                      )}
                    </option>
                    <option value={5}>
                      {t(
                        '5 patients ahead (For long commute chambers)',
                        '৫ জন বাকি থাকতে (দূরবর্তী রোগীদের জন্য)',
                      )}
                    </option>
                  </select>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Provides adequate buffer for patients in nearby waiting areas to return to the chamber desk before their serial is called.',
                      'আশেপাশের অপেক্ষমাণ রোগীরা যেন সিরিয়াল ডাকার আগেই চেম্বার ডেস্কে ফিরে আসতে পারেন, সেজন্য পর্যাপ্ত সময় দেয়।',
                    )}
                  </p>
                </div>

                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-4 p-4 bg-surface-container-low rounded-xl">
                    <div>
                      <p className="text-[13px] text-on-surface font-semibold">
                        {t(
                          'Token Creation SMS',
                          'টোকেন ইস্যু নিশ্চিতকরণ এসএমএস',
                        )}
                      </p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {t(
                          'Include live tracking link right when receptionist issues the serial slip.',
                          'রিসেপশনিস্ট সিরিয়াল স্লিপ দেওয়ার সাথে সাথেই লাইভ ট্র্যাকিং লিংক পাঠায়।',
                        )}
                      </p>
                    </div>
                    <ToggleSwitch
                      id="toggle-token-sms"
                      checked={tokenCreationSms}
                      onChange={setTokenCreationSms}
                      label={t(
                        'Token Creation SMS',
                        'টোকেন ইস্যু নিশ্চিতকরণ এসএমএস',
                      )}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4 bg-surface-container-low rounded-xl">
                    <div>
                      <p className="text-[13px] text-on-surface font-semibold">
                        {t(
                          'Priority WhatsApp Gateway',
                          'অগ্রাধিকার হোয়াটসঅ্যাপ গেটওয়ে',
                        )}
                      </p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {t(
                          'One-tap WhatsApp slip share from the reception desk with SMS fallback.',
                          'রিসেপশন ডেস্ক থেকে এক-ট্যাপে হোয়াটসঅ্যাপ স্লিপ শেয়ার এবং এসএমএস বিকল্প।',
                        )}
                      </p>
                    </div>
                    <ToggleSwitch
                      id="toggle-whatsapp-gateway"
                      checked={whatsappGateway}
                      onChange={setWhatsappGateway}
                      label={t(
                        'Priority WhatsApp Gateway',
                        'অগ্রাধিকার হোয়াটসঅ্যাপ গেটওয়ে',
                      )}
                    />
                  </div>
                </div>
              </div>

              {/* SMS Live Preview Card */}
              <div className="lg:col-span-6 bg-surface-container-low p-5 rounded-xl flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-[13px] text-on-surface font-semibold inline-flex items-center gap-1.5">
                      <Smartphone
                        className="h-4 w-4 text-primary"
                        aria-hidden="true"
                      />
                      <span>{t('SMS Live Preview', 'এসএমএস বার্তা প্রিভিউ')}</span>
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                      {t(
                        `${smsCharCount} Chars • ${smsSegments} SMS`,
                        `${n(smsCharCount)} অক্ষর • ${n(smsSegments)} এসএমএস`,
                      )}
                    </span>
                  </div>

                  {/* Mobile Message Bubble */}
                  <div className="bg-surface-container-lowest p-4 rounded-xl shadow-xs text-on-surface">
                    <div className="flex items-center gap-2 mb-2.5">
                      <div className="w-6 h-6 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center font-bold text-[10px] shrink-0">
                        QP
                      </div>
                      <span className="text-xs font-bold text-on-surface truncate">
                        QueuePulse • {displayChamberName}
                      </span>
                      <span className="text-[11px] text-on-surface-variant ml-auto shrink-0">
                        {t('Just now', 'এইমাত্র')}
                      </span>
                    </div>

                    {editingSmsTemplate ? (
                      <div className="space-y-2">
                        <label
                          htmlFor="settings-sms-template"
                          className="sr-only"
                        >
                          {t('SMS template text', 'এসএমএস টেমপ্লেট টেক্সট')}
                        </label>
                        <textarea
                          id="settings-sms-template"
                          rows={3}
                          value={activeSmsTemplate}
                          onChange={(e) => setSmsTemplateCustom(e.target.value)}
                          className="w-full rounded-lg border border-primary/40 bg-surface-container-low p-3 text-sm leading-relaxed text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/25"
                        />
                      </div>
                    ) : (
                      <p className="text-sm leading-relaxed text-on-surface bg-surface-container-low p-3.5 rounded-lg">
                        {renderedSmsPreview}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {[
                        '{serial}',
                        '{remaining_count}',
                        '{doctor_name}',
                        '{live_url}',
                      ].map((tokenKey) => (
                        <span
                          key={tokenKey}
                          className="bg-surface-container text-on-surface px-2 py-0.5 rounded text-[11px] font-mono"
                        >
                          {tokenKey}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
                  <span>
                    {t(
                      'Bangladesh Standard SMS Rate: ৳ 0.35/SMS',
                      'বাংলাদেশ স্ট্যান্ডার্ড এসএমএস রেট: ৳ ০.৩৫/এসএমএস',
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingSmsTemplate((prev) => !prev)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-primary font-semibold hover:bg-surface-container inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <span>
                      {editingSmsTemplate
                        ? t('Done Editing', 'সম্পাদনা শেষ')
                        : t('Edit Template Text', 'টেমপ্লেট সম্পাদনা করুন')}
                    </span>
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 4: Team & Counter Access */}
          <section
            id="settings-section-team"
            aria-labelledby="heading-team-access"
            className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 p-5 sm:p-6 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-outline-variant/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="heading-team-access"
                    className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                  >
                    {t('Team & Counter Access', 'কর্মচারী ও কাউন্টার অ্যাক্সেস')}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Manage role privileges for reception desk operators, calling room assistants, and chamber owners',
                      'রিসেপশন ডেস্ক অপারেটর, কলিং সহকারী এবং চেম্বার মালিকদের অনুমোদন ও ভূমিকা পরিচালনা করুন',
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  inviteInputRef.current?.focus();
                  inviteInputRef.current?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center',
                  });
                }}
                className="min-h-[44px] px-4 py-2.5 bg-primary text-on-primary hover:bg-primary-container rounded-xl text-[13px] font-semibold shadow-xs transition-colors inline-flex items-center justify-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>{t('Invite Staff Member', 'নতুন কর্মী যোগ করুন')}</span>
              </button>
            </div>

            {/* Active Staff Roster Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-surface-container-low text-on-surface-variant text-xs font-semibold">
                    <th className="py-3 px-4 rounded-l-lg">
                      {t('Staff Name & Contact', 'কর্মীর নাম ও যোগাযোগ')}
                    </th>
                    <th className="py-3 px-3">{t('Role', 'ভূমিকা')}</th>
                    <th className="py-3 px-3">
                      {t('Module Permissions', 'মডিউল অনুমতি')}
                    </th>
                    <th className="py-3 px-3">
                      {t('Terminal Status', 'টার্মিনাল অবস্থা')}
                    </th>
                    <th className="py-3 px-4 rounded-r-lg text-right">
                      {t('Actions', 'কার্যক্রম')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/15">
                  {/* Real Signed-In Current Staff Operator Row */}
                  <tr className="hover:bg-surface-container-low/60 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary-container text-on-primary-container text-sm font-bold flex items-center justify-center shrink-0">
                          {operatorInitials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-on-surface truncate">
                              {operatorLabel}
                            </p>
                            <span className="px-1.5 py-0.5 bg-surface-container text-primary text-[10px] font-bold rounded">
                              {t('YOU', 'আপনি')}
                            </span>
                          </div>
                          <p className="font-mono text-xs text-on-surface-variant truncate">
                            {auth.user?.email ??
                              t(
                                'Authenticated staff account',
                                'যাচাইকৃত স্টাফ অ্যাকাউন্ট',
                              )}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container text-on-surface text-xs font-semibold">
                        <ShieldCheck
                          className="h-3.5 w-3.5 text-primary"
                          aria-hidden="true"
                        />
                        {t('Chamber Staff', 'চেম্বার স্টাফ')}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-xs text-on-surface">
                      {t(
                        'Token Issuance • Live Queue Desk • Settings',
                        'টোকেন ইস্যু • লাইভ কিউ ডেস্ক • সেটিংস',
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-high text-primary text-xs font-medium">
                        <span
                          className="w-2 h-2 rounded-full bg-primary"
                          aria-hidden="true"
                        />
                        {t('Counter 1 (Active)', 'কাউন্টার ১ (সক্রিয়)')}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {auth.user?.email ? (
                        <button
                          type="button"
                          onClick={() => void handleCopy(auth.user!.email!, 'email')}
                          className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-container whitespace-nowrap transition-colors cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {copiedField === 'email'
                              ? t('Copied', 'কপি হয়েছে')
                              : t('Copy Email', 'ইমেইল কপি')}
                          </span>
                        </button>
                      ) : null}
                    </td>
                  </tr>

                  {/* Newly Invited / Linked Team Members in This Session */}
                  {linkedMembers.map((member) => {
                    const memberLabel = member.email ?? member.user_id;
                    const memberInitials = member.email
                      ? member.email.slice(0, 2).toUpperCase()
                      : member.role === 'owner'
                        ? 'OW'
                        : 'RC';
                    return (
                      <tr
                        key={`${member.org_id}:${member.user_id}`}
                        className="hover:bg-surface-container-low/60 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-surface-container text-on-surface-variant text-xs font-bold flex items-center justify-center shrink-0">
                              {memberInitials}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-on-surface break-all">
                                {memberLabel}
                              </p>
                              <p className="text-[11px] text-on-surface-variant">
                                {member.invited
                                  ? t(
                                      'Invited via email',
                                      'ইমেইলের মাধ্যমে আমন্ত্রিত',
                                    )
                                  : t(
                                      'Access granted via email',
                                      'ইমেইলের মাধ্যমে অ্যাক্সেস যুক্ত',
                                    )}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                              member.role === 'owner'
                                ? 'bg-surface-container text-on-surface'
                                : 'bg-surface-container text-secondary'
                            }`}
                          >
                            {member.role === 'owner'
                              ? t('owner', 'মালিক')
                              : t('receptionist', 'রিসেপশনিস্ট')}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-on-surface">
                          {member.role === 'owner'
                            ? t(
                                'Full Master Admin • Reports • Audit Logs',
                                'সম্পূর্ণ প্রশাসক • রিপোর্ট • অডিট লগ',
                              )
                            : t(
                                'Token Issuance • Patient Intake • Queue Call',
                                'টোকেন ইস্যু • রোগী নিবন্ধন • সিরিয়াল কল',
                              )}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-high text-primary text-xs font-medium">
                            <span
                              className="w-2 h-2 rounded-full bg-primary"
                              aria-hidden="true"
                            />
                            {member.added
                              ? member.invited
                                ? t('Invite sent', 'আমন্ত্রণ পাঠানো হয়েছে')
                                : t('Added', 'যুক্ত হয়েছে')
                              : t('Already added', 'ইতিমধ্যেই যুক্ত')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right text-xs text-on-surface-variant">
                          {member.invited
                            ? t('Pending', 'অপেক্ষমাণ')
                            : t('Active', 'সক্রিয়')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {linkedMembers.length > 0 ? (
              <p className="text-xs font-semibold text-primary">
                {t(
                  `Invited in This Session (${linkedMembers.length})`,
                  `এই সেশনে আমন্ত্রিত হয়েছেন (${n(linkedMembers.length)})`,
                )}
              </p>
            ) : null}

            {/* Owner-Only Email Invite Form */}
            <div className="rounded-xl bg-surface-container-low/80 border border-outline-variant/25 p-5">
              <div className="mb-4">
                <h3 className="font-display text-base font-semibold text-on-surface">
                  {t(
                    'Invite Staff Member by Email (Owner Only)',
                    'ইমেইলে স্টাফ আমন্ত্রণ করুন (শুধু মালিক)',
                  )}
                </h3>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  {t(
                    'Enter your receptionist or co-owner email address to grant chamber access. Existing users get instant access; new users receive an email invite.',
                    'রিসেপশনিস্ট বা সহ-মালিকের ইমেইল দিন। আগে থেকে অ্যাকাউন্ট থাকলে সাথে সাথেই অ্যাক্সেস পাবেন, আর নতুন হলে ইমেইলে আমন্ত্রণ লিংক যাবে।',
                  )}
                </p>
              </div>

              <form
                onSubmit={handleInviteSubmit}
                noValidate
                className="space-y-4"
              >
                <div className="max-w-xl">
                  <Input
                    ref={inviteInputRef}
                    id="settings-member-email"
                    type="email"
                    autoComplete="email"
                    label={t('Staff Email Address', 'স্টাফের ইমেইল ঠিকানা')}
                    value={memberEmail}
                    onChange={(e) => {
                      setMemberEmail(e.target.value);
                      setMemberError(null);
                    }}
                    placeholder="receptionist@chamber.com"
                    hint={t(
                      chamberName
                        ? `Grants access to ${chamberName}.`
                        : 'Grants access to your active chamber.',
                      chamberName
                        ? `${chamberName} চেম্বারে অ্যাক্সেস দেওয়া হবে।`
                        : 'আপনার সক্রিয় চেম্বারে অ্যাক্সেস দেওয়া হবে।',
                    )}
                    error={memberError}
                    disabled={submitting}
                  />
                </div>

                <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
                  <fieldset className="space-y-1.5">
                    <legend className="text-xs font-semibold text-on-surface">
                      {t('Role', 'ভূমিকা')}
                    </legend>
                    <div
                      role="group"
                      aria-label={t('Member role', 'সদস্যের ভূমিকা')}
                      className="inline-flex rounded-xl border border-outline-variant/35 bg-surface-container-lowest p-1"
                    >
                      <button
                        type="button"
                        aria-pressed={memberRole === 'receptionist'}
                        disabled={submitting}
                        onClick={() => setMemberRole('receptionist')}
                        className={`min-h-[38px] rounded-lg px-4 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          memberRole === 'receptionist'
                            ? 'bg-primary text-on-primary shadow-xs'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {t('Receptionist', 'রিসেপশনিস্ট')}
                      </button>
                      <button
                        type="button"
                        aria-pressed={memberRole === 'owner'}
                        disabled={submitting}
                        onClick={() => setMemberRole('owner')}
                        className={`min-h-[38px] rounded-lg px-4 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          memberRole === 'owner'
                            ? 'bg-primary text-on-primary shadow-xs'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {t('Owner', 'মালিক')}
                      </button>
                    </div>
                  </fieldset>

                  <Button
                    type="submit"
                    loading={submitting}
                    disabled={
                      submitting || !targetOrgId.trim() || !memberEmail.trim()
                    }
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {memberRole === 'owner'
                        ? t('Grant Owner Access', 'মালিক অ্যাক্সেস দিন')
                        : t('Send Staff Invite', 'আমন্ত্রণ পাঠান')}
                    </span>
                  </Button>
                </div>
              </form>
            </div>
          </section>

          {/* SECTION 5: Hardware & ESC/POS Thermal Printing */}
          <section
            id="settings-section-hardware"
            aria-labelledby="heading-thermal-printing"
            className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-5 border-b border-outline-variant/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <ReceiptText className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="heading-thermal-printing"
                    className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                  >
                    {t(
                      'Hardware & ESC/POS Thermal Printing',
                      'হার্ডওয়্যার ও থার্মাল প্রিন্টার সেটিংস',
                    )}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Configure thermal slip format, automated cutting commands, and USB/browser receipt printing',
                      'থার্মাল স্লিপের মাপ, স্বয়ংক্রিয় কাগজ কাটার কমান্ড এবং প্রিন্টিং সেটিংস ঠিক করুন',
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  showToastNotice(
                    t('Browser Print Bridge Ready', 'ব্রাউজার প্রিন্ট ব্রিজ প্রস্তুত'),
                    t(
                      'QueuePulse prints directly to your OS-installed 58mm, 80mm, or A6 thermal printer.',
                      'কিউপালস সরাসরি আপনার সিস্টেমে যুক্ত ৫৮ মিমি, ৮০ মিমি বা A6 থার্মাল প্রিন্টারে প্রিন্ট করে।',
                    ),
                  )
                }
                className="min-h-[40px] px-4 py-2 bg-surface-container text-primary hover:bg-surface-container-high rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>{t('Scan USB Devices', 'ইউএসবি প্রিন্টার খুঁজুন')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Detected / Active Printer Profile */}
              <div className="lg:col-span-6 bg-surface-container-low p-5 rounded-xl flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-surface-container-lowest flex items-center justify-center text-primary shadow-xs shrink-0">
                        <Printer className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="font-display text-[15px] font-semibold text-on-surface">
                          {t(
                            'ESC/POS Thermal Printer (Browser Spooler)',
                            'থার্মাল রিসিট প্রিন্টার (ব্রাউজার স্পুলার)',
                          )}
                        </h3>
                        <p className="font-mono text-xs text-on-surface-variant">
                          {t(
                            'Native CSS @page • 58mm / 80mm / A6',
                            'নেটিভ প্রিন্ট লেআউট • ৫৮ মিমি / ৮০ মিমি / A6',
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 bg-surface-container text-primary rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0">
                      <span
                        className="w-2 h-2 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                      {t('Ready', 'প্রস্তুত')}
                    </span>
                  </div>

                  {/* Thermal Paper Roll Width Selector */}
                  <div className="mt-5 space-y-2">
                    <p className="text-[13px] font-semibold text-on-surface">
                      {t('Thermal Paper Roll Width', 'থার্মাল কাগজের মাপ')}
                    </p>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          {
                            id: '58mm',
                            title: t('58 mm', '৫৮ মিমি'),
                            sub: t('Standard Slip', 'সাধারণ স্লিপ'),
                          },
                          {
                            id: '80mm',
                            title: t('80 mm', '৮০ মিমি'),
                            sub: t('Wide Receipt', 'প্রশস্ত রশিদ'),
                          },
                          {
                            id: 'a6',
                            title: t('A6 Sheet', 'A6 কাগজ'),
                            sub: t('Prescription Pad', 'প্রেসক্রিপশন প্যাড'),
                          },
                        ] as const
                      ).map((opt) => {
                        const active = printerWidth === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setPrinterWidth(opt.id)}
                            className={`min-w-0 min-h-[56px] p-2.5 sm:p-3 rounded-xl text-center transition-colors cursor-pointer ${
                              active
                                ? 'bg-primary text-on-primary shadow-sm'
                                : 'bg-surface-container-lowest text-on-surface hover:bg-surface-container shadow-2xs'
                            }`}
                          >
                            <span className="block text-[13px] font-bold leading-snug">
                              {opt.title}
                            </span>
                            <span
                              className={`block text-[11px] leading-snug ${
                                active
                                  ? 'text-on-primary-container'
                                  : 'text-on-surface-variant'
                              }`}
                            >
                              {opt.sub}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-outline-variant/20 flex flex-wrap items-center justify-between gap-3">
                  <label
                    htmlFor="settings-autocut"
                    className="inline-flex items-center gap-2 text-[13px] font-medium text-on-surface cursor-pointer"
                  >
                    <input
                      id="settings-autocut"
                      type="checkbox"
                      checked={autoCut}
                      onChange={(e) => setAutoCut(e.target.checked)}
                      className="h-4 w-4 rounded accent-primary cursor-pointer"
                    />
                    <span>
                      {t(
                        'Auto-cut paper after printing',
                        'প্রিন্ট শেষে স্বয়ংক্রিয় কাগজ কাটার কমান্ড',
                      )}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined' && window.print) {
                        try {
                          window.print();
                        } catch {
                          // ignore print error in headless test environments
                        }
                      }
                    }}
                    className="min-h-[40px] px-3.5 py-2 bg-surface-container-lowest text-on-surface hover:bg-surface-container rounded-xl text-xs font-semibold shadow-2xs border border-outline-variant/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <ReceiptText
                      className="h-4 w-4 text-primary"
                      aria-hidden="true"
                    />
                    <span>{t('Test Print Slip', 'টেস্ট স্লিপ প্রিন্ট')}</span>
                  </button>
                </div>
              </div>

              {/* Thermal Slip Visual Preview */}
              <div className="lg:col-span-6 flex flex-col items-center justify-center p-5 bg-surface-container rounded-xl">
                <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider mb-3">
                  {t('Printed Output Sample', 'প্রিন্ট আউটপুট নমুনা')} (
                  {printerWidth === '58mm'
                    ? t('58mm ESC/POS', '৫৮ মিমি থার্মাল')
                    : printerWidth === '80mm'
                      ? t('80mm ESC/POS', '৮০ মিমি থার্মাল')
                      : t('A6 Prescription Sheet', 'A6 প্রেসক্রিপশন শিট')}
                  )
                </span>
                <div
                  className={`bg-surface-container-lowest p-4 rounded-xl shadow-md text-on-surface text-center flex flex-col gap-1 transition-all ${
                    printerWidth === '58mm'
                      ? 'w-60'
                      : printerWidth === '80mm'
                        ? 'w-72'
                        : 'w-full max-w-xs'
                  }`}
                >
                  <p className="font-mono font-bold text-sm uppercase tracking-wider truncate">
                    {displayChamberName}
                  </p>
                  <p className="text-[11px] text-on-surface-variant truncate">
                    {displayAddress}
                  </p>
                  <div className="my-1 border-b border-dashed border-outline-variant/70" />
                  <p className="text-[11px] text-on-surface">
                    {t('Today', 'আজ')} • {displayTimezone}
                  </p>
                  <div className="my-1.5 py-2.5 bg-surface-container-low rounded-lg">
                    <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                      {t('Your Token Serial', 'আপনার টোকেন নম্বর')}
                    </span>
                    <span className="font-mono text-4xl leading-tight font-extrabold text-primary tabular-nums">
                      {n('A-19')}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-on-surface truncate">
                    {displayDoctorName}
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    {t(
                      `Approx Wait: ${serviceMinutes * 2}–${Math.round(serviceMinutes * 2.5)} mins (2 ahead)`,
                      `আনুমানিক অপেক্ষা: ${n(serviceMinutes * 2)}–${n(Math.round(serviceMinutes * 2.5))} মি. (২ জন বাকি)`,
                    )}
                  </p>
                  <div className="my-1 border-b border-dashed border-outline-variant/70" />
                  <p className="text-[10px] font-mono text-on-surface-variant">
                    {t('Track live:', 'লাইভ দেখুন:')} qpulse.bd/q/krm19
                  </p>
                  <p className="text-[10px] text-on-surface-variant">
                    {t('Powered by QueuePulse', 'QueuePulse দ্বারা পরিচালিত')}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 6: Danger Zone */}
          <section
            id="settings-section-danger"
            aria-labelledby="heading-danger-zone"
            className="bg-error-container text-on-error-container rounded-xl p-5 sm:p-6 shadow-xs"
          >
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-lg bg-error text-on-error flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="heading-danger-zone"
                  className="font-display text-lg sm:text-[20px] font-semibold text-on-error-container"
                >
                  {t('Danger Zone', 'সতর্কতা অঞ্চল')}
                </h2>
                <p className="text-xs text-on-error-container">
                  {t(
                    'Irreversible queue session closure and authentication termination actions',
                    'সেশন বন্ধ করা এবং লগআউট সংক্রান্ত গুরুত্বপূর্ণ অ্যাকশনসমূহ',
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Reset Today's Queue Counter */}
              <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-on-surface">
                    {t(
                      "Reset Today's Queue Counter",
                      'আজকের কিউ কাউন্টার রিসেট করুন',
                    )}
                  </h3>
                  <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                    {t(
                      'Closes the currently active queue session so the next chamber shift starts cleanly from token #1.',
                      'বর্তমান সক্রিয় সেশন বন্ধ করে যাতে পরবর্তী শিফট নতুনভাবে টোকেন #১ থেকে শুরু করা যায়।',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!activeSessionId) {
                      showToastNotice(
                        t('No active session running', 'কোনো সক্রিয় সেশন চালু নেই'),
                        t(
                          'Start a queue session from Reception Desk to manage live tokens.',
                          'লাইভ টোকেন পরিচালনা করতে রিসেপশন ডেস্ক থেকে একটি সেশন চালু করুন।',
                        ),
                      );
                      return;
                    }
                    setCloseQueueDialogOpen(true);
                  }}
                  className="w-full sm:w-auto sm:self-start min-h-[44px] px-4 py-2.5 bg-surface-container-low text-on-error-container hover:bg-error hover:text-on-error rounded-xl text-[13px] font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {t(
                      'Flush Queue & Reset Counter',
                      'কিউ বন্ধ ও কাউন্টার রিসেট করুন',
                    )}
                  </span>
                </button>
              </div>

              {/* Sign Out of All Chamber Terminals */}
              <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-on-surface">
                    {t(
                      'Sign Out of All Chamber Terminals',
                      'সকল চেম্বার টার্মিনাল থেকে লগআউট করুন',
                    )}
                  </h3>
                  <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                    {t(
                      'Ends your active staff authentication session and returns to the secure QueuePulse sign-in screen.',
                      'আপনার চলমান স্টাফ লগইন সেশন শেষ করে নিরাপদ লগইন পাতায় ফিরিয়ে নিয়ে যায়।',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => setSignOutDialogOpen(true)}
                  className="w-full sm:w-auto sm:self-start min-h-[44px] px-4 py-2.5 bg-surface-container-low text-on-error-container hover:bg-error hover:text-on-error rounded-xl text-[13px] font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{t('Sign Out Terminals', 'টার্মিনাল লগআউট')}</span>
                </button>
              </div>
            </div>

            {/* Dedicated Chamber Support Footer */}
            <div className="mt-5 pt-4 border-t border-on-error-container/15 flex flex-col sm:flex-row items-center justify-between text-xs text-on-error-container gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {t(
                    'Dedicated Chamber Support (Dhaka):',
                    'চেম্বার সহায়তা হটলাইন (ঢাকা):',
                  )}{' '}
                  <strong>{hotline.trim() || '+880 1912-345678'}</strong>{' '}
                  {t('(9 AM – 11 PM)', '(সকাল ৯টা – রাত ১১টা)')}
                </span>
              </span>
              <span className="font-mono text-xs font-semibold">
                {t('QueuePulse Engine', 'কিউপালস ইঞ্জিন')} • {displayTimezone}
              </span>
            </div>
          </section>
        </div>

        {/* Confirm Team Invite Dialog */}
        <Dialog
          open={confirmInviteOpen && pendingInvite !== null}
          onClose={() => {
            if (!submitting) {
              setConfirmInviteOpen(false);
              setPendingInvite(null);
            }
          }}
          title={
            pendingInvite?.role === 'owner'
              ? t(
                  'Grant Owner access to this email?',
                  'এই ইমেইলে মালিকের অ্যাক্সেস দেবেন?',
                )
              : t(
                  'Invite receptionist to this chamber?',
                  'এই চেম্বারে রিসেপশনিস্ট আমন্ত্রণ করবেন?',
                )
          }
          description={
            pendingInvite?.role === 'owner'
              ? t(
                  'Owner access grants full permission to invite other staff and inspect daily reports and audit logs.',
                  'মালিক অ্যাক্সেস পেলে তিনি অন্যান্য স্টাফ আমন্ত্রণ করতে এবং দৈনিক রিপোর্ট ও অডিট লগ দেখতে পারবেন।',
                )
              : t(
                  'This staff member will gain permission to manage live queue sessions and issue walk-in tokens for this chamber.',
                  'এই স্টাফ সদস্য চেম্বারের লাইভ কিউ পরিচালনা এবং নতুন টোকেন ইস্যু করার অনুমতি পাবেন।',
                )
          }
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => {
                  setConfirmInviteOpen(false);
                  setPendingInvite(null);
                }}
              >
                {t('Cancel', 'বাতিল')}
              </Button>
              <Button
                type="button"
                variant={
                  pendingInvite?.role === 'owner' ? 'destructive' : 'default'
                }
                loading={submitting}
                disabled={submitting}
                onClick={() => void handleConfirmInvite()}
              >
                {pendingInvite?.role === 'owner'
                  ? t('Confirm Owner Access', 'মালিক অ্যাক্সেস নিশ্চিত করুন')
                  : t('Confirm Invite', 'আমন্ত্রণ নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          {pendingInvite ? (
            <div className="space-y-3 text-sm text-on-surface-variant">
              {pendingInvite.role === 'owner' ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t(
                      'Verify the email address carefully before granting owner privileges.',
                      'মালিকের অধিকার দেওয়ার আগে ইমেইল ঠিকানা ভালোভাবে যাচাই করে নিন।',
                    )}
                  </span>
                </div>
              ) : null}
              <dl className="space-y-1.5 text-xs">
                <div>
                  <dt className="text-on-surface-variant">
                    {t('Staff Email', 'স্টাফের ইমেইল')}
                  </dt>
                  <dd className="font-semibold text-on-surface break-all">
                    {pendingInvite.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant">
                    {t('Role', 'ভূমিকা')}
                  </dt>
                  <dd className="capitalize font-semibold text-on-surface">
                    {pendingInvite.role === 'owner'
                      ? t('owner', 'মালিক')
                      : t('receptionist', 'রিসেপশনিস্ট')}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}
        </Dialog>

        {/* Confirm Close Active Session Dialog */}
        <Dialog
          open={closeQueueDialogOpen}
          onClose={() => {
            if (!closingSession) setCloseQueueDialogOpen(false);
          }}
          title={t(
            "Close today's active queue session?",
            'আজকের সক্রিয় কিউ সেশন বন্ধ করবেন?',
          )}
          description={t(
            'This will close the active session immediately so new walk-ins cannot join until you open a new session.',
            'এটি সক্রিয় সেশনটি তাৎক্ষণিকভাবে বন্ধ করবে এবং নতুন সেশন চালু না করা পর্যন্ত নতুন রোগী যুক্ত হবে না।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={closingSession}
                onClick={() => setCloseQueueDialogOpen(false)}
              >
                {t('Cancel', 'বাতিল')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                loading={closingSession}
                disabled={closingSession}
                onClick={() => void handleCloseActiveSession()}
              >
                {t('Close Session & Reset', 'সেশন বন্ধ করুন')}
              </Button>
            </>
          }
        >
          <p className="text-xs text-on-surface-variant">
            {t(
              'Patients tracking tokens from this session will automatically see the session closed notice.',
              'এই সেশনের রোগীরা তাদের লাইভ ট্র্যাকারে সেশন বন্ধের বার্তা দেখতে পাবেন।',
            )}
          </p>
        </Dialog>

        {/* Confirm Sign Out Dialog */}
        <Dialog
          open={signOutDialogOpen}
          onClose={() => {
            if (!signingOut) setSignOutDialogOpen(false);
          }}
          title={t('Sign out of chamber terminal?', 'চেম্বার টার্মিনাল থেকে লগআউট করবেন?')}
          description={t(
            'You will need to sign in again with your staff email and password to access Reception Desk and Queue Control.',
            'রিসেপশন ডেস্ক ও কিউ কন্ট্রোলে প্রবেশ করতে আবার ইমেইল ও পাসওয়ার্ড দিয়ে সাইন ইন করতে হবে।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={signingOut}
                onClick={() => setSignOutDialogOpen(false)}
              >
                {t('Cancel', 'বাতিল')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                loading={signingOut}
                disabled={signingOut}
                onClick={() => void handleSignOutAll()}
              >
                {t('Confirm Sign Out', 'লগআউট নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <p className="text-xs text-on-surface-variant">
            {t('Signed in as:', 'বর্তমান একাউন্ট:')}{' '}
            <strong className="text-on-surface">
              {auth.user?.email ?? 'Staff'}
            </strong>
          </p>
        </Dialog>
      </main>
    </RequireStaffAuth>
  );
}
