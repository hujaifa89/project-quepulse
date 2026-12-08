import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BriefcaseMedical,
  Building2,
  CheckCircle2,
  ChevronRight,
  Contact,
  Eye,
  EyeOff,
  Headset,
  Lock,
  MessageSquareText,
  Phone,
  ShieldCheck,
  Stethoscope,
  User,
  X,
  Zap,
} from 'lucide-react';
import { LanguageSwitcher } from '../../components/layout/LanguageSwitcher';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Toast } from '../../components/ui/toast';
import { StaffSignInSchema, StaffSignUpSchema } from '../auth/schemas';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import { sanitizeNextPath } from '../navigation/router';

export interface StaffAuthScreenProps {
  mode: 'signin' | 'signup';
  auth: StaffAuthState;
  nextPath?: string | null;
  onNavigate: (path: string) => void;
}

type RoleOption = 'doctor' | 'receptionist' | 'owner';

function evaluatePasswordStrength(
  pw: string,
  t: (en: string, bn: string) => string,
  n: (val: number | string) => string,
): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  toneClass: string;
  barClass: string;
  hasLength: boolean;
  hasMixedCase: boolean;
  hasNumberOrSymbol: boolean;
} {
  const hasLength = pw.length >= 8;
  const hasMixedCase = /[A-Z]/.test(pw) && /[a-z]/.test(pw);
  const hasNumberOrSymbol = /\d/.test(pw) || /[^A-Za-z0-9]/.test(pw);

  if (!pw) {
    return {
      score: 0,
      label: t('Empty', 'ফাঁকা'),
      toneClass: 'text-on-surface-variant',
      barClass: 'bg-surface-container-highest',
      hasLength: false,
      hasMixedCase: false,
      hasNumberOrSymbol: false,
    };
  }
  let score = 0;
  if (hasLength) score += 1;
  if (pw.length >= 10 || (hasLength && hasMixedCase && hasNumberOrSymbol))
    score += 1;
  if (hasMixedCase) score += 1;
  if (hasNumberOrSymbol) score += 1;
  if (pw.length < 6) {
    score = 1;
  } else if (pw.length < 8) {
    score = Math.min(2, Math.max(2, score));
  }
  const clamped = Math.min(4, Math.max(1, score)) as 0 | 1 | 2 | 3 | 4;
  const label =
    clamped <= 1
      ? t('Weak (25%)', `দুর্বল (${n(25)}%)`)
      : clamped === 2
        ? t('Fair (50%)', `মধ্যম (${n(50)}%)`)
        : clamped === 3
          ? t('Good (75%)', `ভালো (${n(75)}%)`)
          : t('Strong (92%)', `শক্তিশালী (${n(92)}%)`);
  const toneClass =
    clamped <= 1
      ? 'text-[#B91C1C]'
      : clamped === 2
        ? 'text-[#7C3F00]'
        : 'text-primary';
  const barClass =
    clamped <= 1
      ? 'bg-[#BA1A1A]'
      : clamped === 2
        ? 'bg-[#D97706]'
        : 'bg-primary';
  return {
    score: clamped,
    label,
    toneClass,
    barClass,
    hasLength,
    hasMixedCase,
    hasNumberOrSymbol,
  };
}

export function StaffAuthScreen({
  mode,
  auth,
  nextPath,
  onNavigate,
}: StaffAuthScreenProps) {
  const { t, n } = useLanguage();
  const safeNext = sanitizeNextPath(
    nextPath,
    mode === 'signup' ? '/onboarding' : '/dashboard',
  );

  const [roleChoice, setRoleChoice] = useState<RoleOption>('doctor');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    email?: string;
    password?: string;
    acceptedTerms?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [helperNotice, setHelperNotice] = useState<string | null>(null);

  useEffect(() => {
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setHelperNotice(null);
  }, [mode]);

  useEffect(() => {
    if (!auth.loading && auth.user) {
      onNavigate(safeNext);
    }
  }, [auth.loading, auth.user, onNavigate, safeNext]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setHelperNotice(null);

    if (mode === 'signin') {
      const parsed = StaffSignInSchema.safeParse({ email, password });
      if (!parsed.success) {
        const nextErrors: { email?: string; password?: string } = {};
        for (const issue of parsed.error.issues) {
          const key = issue.path[0];
          if (key === 'email' && !nextErrors.email)
            nextErrors.email = issue.message;
          if (key === 'password' && !nextErrors.password)
            nextErrors.password = issue.message;
        }
        setFieldErrors(nextErrors);
        return;
      }

      setSubmitting(true);
      try {
        const res = await auth.signIn(parsed.data.email, parsed.data.password);
        if (res.error) {
          setFormError(res.error);
          return;
        }
        onNavigate(safeNext);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const parsed = StaffSignUpSchema.safeParse({
      fullName,
      email,
      password,
      acceptedTerms,
    });
    if (!parsed.success) {
      const nextErrors: {
        fullName?: string;
        email?: string;
        password?: string;
        acceptedTerms?: string;
      } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'fullName' && !nextErrors.fullName)
          nextErrors.fullName = issue.message;
        if (key === 'email' && !nextErrors.email)
          nextErrors.email = issue.message;
        if (key === 'password' && !nextErrors.password)
          nextErrors.password = issue.message;
        if (key === 'acceptedTerms' && !nextErrors.acceptedTerms)
          nextErrors.acceptedTerms = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await auth.signUp(parsed.data.email, parsed.data.password);
      if (res.error) {
        setFormError(res.error);
        return;
      }
      if (res.hasSession) {
        onNavigate('/onboarding');
      } else {
        setNotice(
          t(
            'Account created. Check your inbox to confirm your email, then sign in.',
            'একাউন্ট তৈরি হয়েছে। ইমেইল নিশ্চিত করতে আপনার ইনবক্স দেখুন, তারপর সাইন ইন করুন।',
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const oppositeRoute =
    mode === 'signin'
      ? nextPath
        ? `/sign-up?next=${encodeURIComponent(safeNext)}`
        : '/sign-up'
      : nextPath
        ? `/sign-in?next=${encodeURIComponent(safeNext)}`
        : '/sign-in';

  const pwStrength = evaluatePasswordStrength(password, t, n);
  const hasSignInAuthError = mode === 'signin' && Boolean(formError);

  return (
    <main className="relative min-h-[calc(100vh-64px)] bg-surface px-4 py-8 sm:px-6 sm:py-12 overflow-x-clip flex flex-col items-center justify-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/3 h-80 w-80 rounded-full bg-primary-fixed/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-12 right-1/4 h-72 w-72 rounded-full bg-secondary-fixed/25 blur-3xl"
      />

      <div
        className={`relative w-full mx-auto space-y-5 ${
          mode === 'signup' ? 'max-w-2xl' : 'max-w-[540px]'
        }`}
      >
        {!auth.configured ? (
          <div
            role="status"
            className="rounded-2xl border border-outline-variant/50 bg-surface-container-low p-4 text-sm text-on-surface"
          >
            <p className="font-bold">
              {t(
                'Supabase Public Configuration Needed',
                'সুপাবেজ পাবলিক কনফিগারেশন প্রয়োজন',
              )}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
              {t(
                'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment to enable live staff authentication.',
                'লাইভ স্টাফ লগইন চালু করতে এনভায়রনমেন্টে VITE_SUPABASE_URL এবং VITE_SUPABASE_ANON_KEY যুক্ত করুন।',
              )}
            </p>
          </div>
        ) : null}

        {auth.user ? (
          <Card className="qp-clinical-shadow">
            <CardHeader>
              <CardTitle>
                {t('Already Signed In', 'ইতোমধ্যেই লগইন করা আছে')}
              </CardTitle>
              <CardDescription>
                {t('Signed in as', 'লগইন করা ইমেইল:')}{' '}
                <span className="font-semibold text-on-surface">
                  {auth.user.email ?? auth.user.id}
                </span>
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button onClick={() => onNavigate(safeNext)}>
                {t('Continue', 'এগিয়ে যান')}
              </Button>
              <Button variant="outline" onClick={() => void auth.signOut()}>
                {t('Sign Out', 'লগআউট')}
              </Button>
            </CardContent>
          </Card>
        ) : mode === 'signin' ? (
          /* ===================== S2 SIGN IN SCREEN ===================== */
          <div className="space-y-5">
            <div className="relative overflow-hidden rounded-[26px] bg-surface-container-lowest shadow-[0_24px_56px_-18px_rgba(13,28,46,0.12)] border border-outline-variant/15">
              {/* Top-right soft mint ambient corner wash matching S2 screenshot */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-12 -right-12 h-56 w-56 rounded-full bg-primary-fixed/30 blur-3xl"
              />

              <div className="relative px-6 pt-8 pb-7 sm:px-10 sm:pt-10 sm:pb-8 space-y-6">
                {/* Brand Lockup */}
                <div className="flex items-center justify-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-primary-container text-on-primary flex items-center justify-center shadow-sm shrink-0">
                    <Zap className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="text-left leading-tight">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xl font-extrabold tracking-tight text-on-surface">
                        QueuePulse
                      </span>
                      <span className="rounded-full bg-primary-fixed/70 px-2 py-0.5 text-[10px] font-bold tracking-wider text-on-primary-fixed uppercase">
                        {t('BD Clinic', 'বিডি ক্লিনিক')}
                      </span>
                    </div>
                    <p className="text-[11px] font-medium text-primary mt-0.5">
                      {t('Clinic & Chamber Management', 'ক্লিনিক ও চেম্বার ম্যানেজমেন্ট')}
                    </p>
                  </div>
                </div>

                {/* Headline + Subtitle */}
                <div className="text-center space-y-1.5">
                  <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-on-surface">
                    {t('Welcome back', 'স্বাগতম')}
                  </h1>
                  <p className="text-[13px] text-on-surface-variant max-w-sm mx-auto leading-relaxed">
                    {t(
                      'Sign in to manage your chamber or your medical queue roster',
                      'আপনার চেম্বার ও লাইভ সিরিয়াল পরিচালনা করতে সাইন ইন করুন',
                    )}
                  </p>
                </div>

                {/* Validation / Auth Error Banner (matches S2 Validation Error screenshot) */}
                {hasSignInAuthError ? (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEE2E2]/90 border border-[#FCA5A5]/60 px-4 py-3 text-left flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle
                        className="h-4 w-4 text-[#B91C1C] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#991B1B]">
                          {t('Invalid credentials', 'ভুল তথ্য প্রদান করা হয়েছে')}
                        </p>
                        <p className="text-xs text-[#991B1B]/90 mt-0.5 leading-snug">
                          {formError ||
                            t(
                              'Please check your password or contact your chamber administrator.',
                              'আপনার পাসওয়ার্ড যাচাই করুন অথবা চেম্বার অ্যাডমিনের সাথে যোগাযোগ করুন।',
                            )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFormError(null)}
                      aria-label={t('Dismiss error', 'ত্রুটি বার্তা বন্ধ করুন')}
                      className="rounded-md p-1 text-[#991B1B] hover:bg-[#FECACA] cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {helperNotice ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-3 text-xs text-on-surface flex items-start justify-between gap-2"
                  >
                    <span>{helperNotice}</span>
                    <button
                      type="button"
                      onClick={() => setHelperNotice(null)}
                      aria-label={t('Dismiss notice', 'বার্তা বন্ধ করুন')}
                      className="text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {/* S2 Sign-In Form */}
                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {/* Work Email or Phone */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="staff-email"
                        className="text-xs font-semibold text-on-surface"
                      >
                        {t('Work Email or Phone', 'ফোন বা ইমেইল')}{' '}
                        <span className="text-error" aria-hidden="true">
                          *
                        </span>
                      </label>
                      <span className="font-mono text-[11px] font-medium text-on-surface-variant">
                        {t('BD +880', 'বিডি +৮৮০')}
                      </span>
                    </div>
                    <div className="relative">
                      <Contact
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-on-surface-variant"
                        aria-hidden="true"
                      />
                      <input
                        id="staff-email"
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (fieldErrors.email) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              email: undefined,
                            }));
                          }
                        }}
                        placeholder="receptionist@karimchamber.com.bd"
                        autoComplete="email"
                        disabled={submitting || !auth.configured}
                        aria-invalid={Boolean(fieldErrors.email)}
                        className={`w-full min-h-[48px] rounded-xl pl-10 pr-4 text-sm text-on-surface placeholder:text-outline transition-colors focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                          fieldErrors.email
                            ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                            : 'bg-surface-container-low/90 border border-transparent focus:bg-surface-container-lowest focus:border-primary'
                        }`}
                      />
                    </div>
                    {fieldErrors.email ? (
                      <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                        {fieldErrors.email}
                      </p>
                    ) : null}
                  </div>

                  {/* Password */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="staff-password"
                        className="text-xs font-semibold text-on-surface"
                      >
                        {t('Password', 'পাসওয়ার্ড')}{' '}
                        <span className="text-error" aria-hidden="true">
                          *
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setHelperNotice(
                            t(
                              'To reset your chamber staff password, contact your clinic owner or call Dhaka Chamber Desk at +880 1912-345678.',
                              'পাসওয়ার্ড রিসেট করতে আপনার চেম্বার অ্যাডমিন অথবা ঢাকা চেম্বার ডেস্ক (+880 1912-345678)-এ যোগাযোগ করুন।',
                            ),
                          )
                        }
                        className="text-[11px] font-semibold text-primary hover:text-primary-container hover:underline cursor-pointer"
                      >
                        {t('Forgot password?', 'পাসওয়ার্ড ভুলে গেছেন?')}
                      </button>
                    </div>
                    <div className="relative">
                      <Lock
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-on-surface-variant"
                        aria-hidden="true"
                      />
                      <input
                        id="staff-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              password: undefined,
                            }));
                          }
                          if (formError) setFormError(null);
                        }}
                        placeholder="••••••••••••"
                        autoComplete="current-password"
                        disabled={submitting || !auth.configured}
                        aria-invalid={Boolean(
                          fieldErrors.password || hasSignInAuthError,
                        )}
                        className={`w-full min-h-[48px] rounded-xl pl-10 pr-12 text-sm text-on-surface placeholder:text-outline transition-colors focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                          fieldErrors.password || hasSignInAuthError
                            ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                            : 'bg-surface-container-low/90 border border-transparent focus:bg-surface-container-lowest focus:border-primary'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword
                            ? t('Hide password', 'পাসওয়ার্ড লুকান')
                            : t('Show password', 'পাসওয়ার্ড দেখুন')
                        }
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password ? (
                      <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                        {fieldErrors.password}
                      </p>
                    ) : hasSignInAuthError ? (
                      <p className="text-xs font-medium text-[#B91C1C]">
                        {t(
                          'Authentication failed for this chamber credentials.',
                          'এই চেম্বার তথ্যের জন্য প্রমাণীকরণ ব্যর্থ হয়েছে।',
                        )}
                      </p>
                    ) : null}
                  </div>

                  {/* Remember Counter Row */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-on-surface-variant cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberDevice}
                        onChange={(e) => setRememberDevice(e.target.checked)}
                        className="h-4 w-4 rounded accent-primary"
                      />
                      <span>
                        {t(
                          'Remember this counter for 30 days',
                          'এই রিসেপশন কাউন্টার ৩০ দিন মনে রাখুন',
                        )}
                      </span>
                    </label>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-fixed/45 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                      {t('Counter 01', 'কাউন্টার ০১')}
                    </span>
                  </div>

                  {/* Primary Sign In CTA */}
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full font-bold shadow-md"
                    loading={submitting}
                    disabled={submitting || !auth.configured}
                  >
                    <span>
                      {t('Sign In to Chamber', 'চেম্বারে লগইন করুন')}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>

                  {/* OR Divider */}
                  <div className="relative flex items-center justify-center py-1">
                    <div
                      className="h-px w-full bg-outline-variant/30"
                      aria-hidden="true"
                    />
                    <span className="absolute bg-surface-container-lowest px-3 text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
                      {t('OR', 'অথবা')}
                    </span>
                  </div>

                  {/* Secondary SMS OTP Option */}
                  <button
                    type="button"
                    onClick={() =>
                      setHelperNotice(
                        t(
                          'SMS OTP login is available for registered clinic phone numbers. Please sign in with your work email and password above.',
                          'নিবন্ধিত ক্লিনিক নম্বরে SMS OTP চালু হলে ব্যবহার করা যাবে। আপাতত উপরের ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।',
                        ),
                      )
                    }
                    className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-surface-container-low/90 hover:bg-surface-container text-on-surface text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <MessageSquareText
                      className="h-4 w-4 text-primary"
                      aria-hidden="true"
                    />
                    <span>
                      {t('Sign in via SMS OTP', 'মোবাইল ওটিপি দিয়ে সাইন ইন')}
                    </span>
                  </button>
                </form>

                {/* Create Account Link */}
                <p className="text-center text-xs sm:text-[13px] text-on-surface-variant pt-1">
                  {t(
                    'New chamber or receptionist?',
                    'নতুন চেম্বার বা রিসেপশনিস্ট?',
                  )}{' '}
                  <a
                    href={oppositeRoute}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(oppositeRoute);
                    }}
                    className="font-bold text-primary hover:text-primary-container hover:underline underline-offset-4"
                  >
                    {t('Create an account', 'নতুন একাউন্ট খুলুন')}
                  </a>
                </p>
              </div>

              {/* Warm-to-Cool Bottom Support, Encryption & Language Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/15 bg-gradient-to-r from-[#FFF7F0] via-[#F8FAFF] to-[#F3F8FF] px-6 py-4 sm:px-8">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container-low text-primary shrink-0">
                    <Headset className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="leading-tight">
                    <p className="text-[11px] text-on-surface-variant">
                      {t('Dhaka Chamber Desk', 'ঢাকা চেম্বার ডেস্ক')}
                    </p>
                    <a
                      href="tel:+8801912345678"
                      className="font-mono text-xs font-bold text-on-surface hover:text-primary"
                    >
                      +880 1912-345678
                    </a>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-on-surface-variant">
                  <ShieldCheck
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t('256-bit Encrypted Session', '২৫৬-বিট এনক্রিপ্টেড সেশন')}
                  </span>
                </span>

                <LanguageSwitcher compact />
              </div>
            </div>

            {/* Subtle Below-Card Chamber Auth Status */}
            <p className="flex items-center justify-center gap-2 text-xs text-on-surface-variant">
              <span className="h-2 w-2 rounded-full bg-[#15803D]" />
              <span>
                {t(
                  'QueuePulse Chamber Auth Hub:',
                  'QueuePulse চেম্বার অথ হাব:',
                )}{' '}
                <strong className="font-semibold text-primary">
                  {t('Connected', 'সক্রিয়')}
                </strong>
              </span>
            </p>
          </div>
        ) : (
          /* ===================== S3 REGISTRATION SCREEN ===================== */
          <div className="w-full overflow-hidden rounded-2xl bg-surface-container-lowest shadow-[0_24px_56px_-18px_rgba(13,28,46,0.12)] border border-outline-variant/15">
            {/* Top Progress / Step Teaser Bar */}
            <div className="w-full bg-surface-container px-5 py-2.5 sm:px-7 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-on-primary shrink-0">
                  {n(1)}
                </span>
                <span className="font-medium text-on-surface">
                  {t(
                    'Step 1 of 2: Profile & Role Setup',
                    'ধাপ ১ / ২: প্রোফাইল ও ভূমিকা সেটআপ',
                  )}
                </span>
                <span className="text-on-surface-variant">
                  {t(
                    '→ Next: Chamber & Pace Config',
                    '→ পরবর্তী: চেম্বার ও গতি নির্ধারণ',
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-primary">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('DGHS Privacy Ready', 'ডিজিএইচএস প্রাইভেসি প্রস্তুত')}</span>
              </div>
            </div>

            {/* Main Registration Container */}
            <div className="p-6 sm:p-8 flex flex-col gap-6">
              {/* Brand & Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shadow-sm shrink-0">
                    <BriefcaseMedical className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-display text-xl font-bold tracking-tight text-on-surface">
                        QueuePulse
                      </span>
                      <span
                        className="relative flex h-2.5 w-2.5 ml-0.5"
                        aria-hidden="true"
                      >
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary" />
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant uppercase tracking-wider font-semibold mt-0.5">
                      {t(
                        'Clinical Serial Engine • Bangladesh',
                        'ক্লিনিক্যাল সিরিয়াল ইঞ্জিন • বাংলাদেশ',
                      )}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-surface-container-high text-[#7C3F00] text-[13px] font-medium">
                  <span
                    className="w-2 h-2 rounded-full bg-[#FE932C] shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t(
                      '14-Day Free Pilot • No Credit Card',
                      '১৪ দিনের ফ্রি পাইলট • কোনো কার্ডের প্রয়োজন নেই',
                    )}
                  </span>
                </div>
              </div>

              {/* Title Area */}
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-[32px] leading-tight text-on-surface font-bold tracking-tight">
                  {t('Start Your Chamber Pilot', 'আপনার চেম্বার পাইলট শুরু করুন')}
                </h1>
                <p className="text-sm text-on-surface-variant">
                  {t(
                    'Set up instant digital serials, dynamic SMS, and thermal slips in under 2 minutes.',
                    'দুই মিনিটের মধ্যেই ডিজিটাল সিরিয়াল, ডায়নামিক এসএমএস এবং থার্মাল স্লিপ চালু করুন।',
                  )}
                </p>
              </div>

              {helperNotice ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-3 text-xs text-on-surface flex items-start justify-between gap-2"
                >
                  <span>{helperNotice}</span>
                  <button
                    type="button"
                    onClick={() => setHelperNotice(null)}
                    aria-label={t('Dismiss notice', 'বার্তা বন্ধ করুন')}
                    className="text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {/* Registration Form */}
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {/* Role Selection Segment */}
                <fieldset className="space-y-2">
                  <legend className="block text-[13px] font-semibold text-on-surface">
                    {t('Select Your Chamber Role', 'আপনার ভূমিকা চিহ্নিত করুন')}
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'doctor',
                          label: t('Doctor', 'চেম্বার চিকিৎসক'),
                          icon: Stethoscope,
                        },
                        {
                          id: 'receptionist',
                          label: t('Assistant', 'অভ্যর্থনাকারী'),
                          icon: Headset,
                        },
                        {
                          id: 'owner',
                          label: t('Clinic Owner', 'পরিচালক'),
                          icon: Building2,
                        },
                      ] as const
                    ).map((role) => {
                      const active = roleChoice === role.id;
                      const Icon = role.icon;
                      return (
                        <button
                          key={role.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setRoleChoice(role.id)}
                          className={`flex items-center gap-2.5 p-3.5 rounded-xl text-left transition cursor-pointer select-none ${
                            active
                              ? 'bg-surface-container shadow-sm ring-1 ring-primary/25'
                              : 'bg-surface-container-low hover:bg-surface-container-high'
                          }`}
                        >
                          <div
                            className={`w-9 h-9 rounded-lg bg-surface-container-lowest flex items-center justify-center shadow-sm shrink-0 transition ${
                              active ? 'text-primary' : 'text-on-surface-variant'
                            }`}
                          >
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <span className="text-[13px] font-bold text-on-surface leading-snug min-w-0">
                            {role.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Full Name */}
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="staff-full-name"
                      className="block text-[13px] font-semibold text-on-surface"
                    >
                      {t('Full Name', 'পুরো নাম')}
                    </label>
                    <span className="text-[11px] text-on-surface-variant">
                      {t('Professional Title Included', 'পদবীসহ')}
                    </span>
                  </div>
                  <div className="relative flex items-center">
                    <User
                      className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-on-surface-variant"
                      aria-hidden="true"
                    />
                    <input
                      id="staff-full-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (fieldErrors.fullName) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            fullName: undefined,
                          }));
                        }
                      }}
                      placeholder={t(
                        'e.g. Dr. Mahmudul Hasan or Nazia Sultana',
                        'যেমন: ডা. মাহমুদুল হাসান বা নাজিয়া সুলতানা',
                      )}
                      autoComplete="name"
                      disabled={submitting || !auth.configured}
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      className={`w-full h-12 pl-11 pr-4 rounded-xl text-sm text-on-surface placeholder:text-outline transition focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                        fieldErrors.fullName
                          ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                          : 'bg-surface-container-lowest border border-outline-variant/25 shadow-sm focus:border-primary'
                      }`}
                    />
                  </div>
                  {fieldErrors.fullName ? (
                    <p
                      role="alert"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] pt-0.5"
                    >
                      <AlertCircle
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{fieldErrors.fullName}</span>
                    </p>
                  ) : null}
                </div>

                {/* Work Mobile or Email */}
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="staff-email"
                      className="block text-[13px] font-semibold text-on-surface"
                    >
                      {t('Work Mobile or Email', 'ফোন বা ইমেইল')}
                    </label>
                    <span className="text-[11px] font-medium text-primary">
                      {t('OTP via SMS / WhatsApp', 'SMS / WhatsApp-এ ওটিপি')}
                    </span>
                  </div>
                  <div className="relative flex items-center">
                    <Phone
                      className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-on-surface-variant"
                      aria-hidden="true"
                    />
                    <input
                      id="staff-email"
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            email: undefined,
                          }));
                        }
                      }}
                      placeholder="doctor@karimchamber.com.bd"
                      autoComplete="email"
                      disabled={submitting || !auth.configured}
                      aria-invalid={Boolean(fieldErrors.email)}
                      className={`w-full h-12 pl-11 pr-4 rounded-xl text-sm text-on-surface placeholder:text-outline tabular-nums transition focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                        fieldErrors.email
                          ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                          : 'bg-surface-container-lowest border border-outline-variant/25 shadow-sm focus:border-primary'
                      }`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 px-0.5">
                    <span className="text-xs text-on-surface-variant">
                      {t(
                        '+880 1XXX-XXXXXX for automated queue alerts and backup sync',
                        'স্বয়ংক্রিয় কিউ সতর্কতা ও ব্যাকআপের জন্য +880 1XXX-XXXXXX',
                      )}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-primary tracking-tight">
                      {t('BANGLADESH (+880)', 'বাংলাদেশ (+৮৮০)')}
                    </span>
                  </div>
                  {fieldErrors.email ? (
                    <p
                      role="alert"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] pt-0.5"
                    >
                      <AlertCircle
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{fieldErrors.email}</span>
                    </p>
                  ) : null}
                </div>

                {/* Security Password with Dynamic Strength Indicator */}
                <div className="space-y-1">
                  <label
                    htmlFor="staff-password"
                    className="block text-[13px] font-semibold text-on-surface"
                  >
                    {t('Security Password', 'পাসওয়ার্ড')}
                  </label>
                  <div className="relative flex items-center">
                    <Lock
                      className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-on-surface-variant"
                      aria-hidden="true"
                    />
                    <input
                      id="staff-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldErrors.password) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            password: undefined,
                          }));
                        }
                      }}
                      placeholder={t('Minimum 8 characters', 'ন্যূনতম ৮ অক্ষর')}
                      autoComplete="new-password"
                      disabled={submitting || !auth.configured}
                      aria-invalid={Boolean(fieldErrors.password)}
                      className={`w-full h-12 pl-11 pr-12 rounded-xl text-sm text-on-surface placeholder:text-outline transition focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                        fieldErrors.password
                          ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                          : 'bg-surface-container-lowest border border-outline-variant/25 shadow-sm focus:border-primary'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('Hide password', 'পাসওয়ার্ড লুকান')
                          : t('Show password', 'পাসওয়ার্ড দেখুন')
                      }
                      className="absolute right-1.5 inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {/* Live Dynamic Password Strength */}
                  <div className="bg-surface-container-low p-3 rounded-lg mt-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-on-surface-variant font-medium">
                        {t('Chamber Security Score:', 'চেম্বার নিরাপত্তা স্কোর:')}
                      </span>
                      <span className={`font-semibold ${pwStrength.toneClass}`}>
                        {pwStrength.label}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-surface-container-highest rounded-full overflow-hidden flex gap-1">
                      {[1, 2, 3, 4].map((bar) => (
                        <div
                          key={bar}
                          className={`h-full w-1/4 transition-all duration-300 ${
                            pwStrength.score >= bar
                              ? pwStrength.barClass
                              : 'bg-surface-container-highest'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1 pt-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          pwStrength.hasLength
                            ? 'text-primary font-medium'
                            : 'text-on-surface-variant'
                        }`}
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        {t('8+ Chars', '৮+ অক্ষর')}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          pwStrength.hasMixedCase
                            ? 'text-primary font-medium'
                            : 'text-on-surface-variant'
                        }`}
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        {t('Mixed Case', 'বড় ও ছোট হাতের অক্ষর')}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          pwStrength.hasNumberOrSymbol
                            ? 'text-primary font-medium'
                            : 'text-on-surface-variant'
                        }`}
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        {t('Numbers/Symbols', 'সংখ্যা ও চিহ্ন')}
                      </span>
                    </div>
                  </div>

                  {fieldErrors.password ? (
                    <p
                      role="alert"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] pt-0.5"
                    >
                      <AlertCircle
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{fieldErrors.password}</span>
                    </p>
                  ) : null}
                </div>

                {/* Terms Agreement Checkbox */}
                <div className="pt-1">
                  <label
                    htmlFor="staff-terms"
                    className="flex items-start gap-2.5 cursor-pointer select-none"
                  >
                    <input
                      id="staff-terms"
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        if (fieldErrors.acceptedTerms) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            acceptedTerms: undefined,
                          }));
                        }
                      }}
                      className="mt-0.5 h-5 w-5 rounded accent-primary cursor-pointer shrink-0"
                    />
                    <div className="text-xs text-on-surface leading-snug">
                      {t('I agree to the', 'আমি')}{' '}
                      <button
                        type="button"
                        onClick={() =>
                          setHelperNotice(
                            t(
                              'QueuePulse Chamber Service Agreement: Free 14-day pilot with no automatic billing. You retain full ownership of your chamber queue logs.',
                              'কিউপালস চেম্বার সার্ভিস এগ্রিমেন্ট: কোনো অটোমেটিক চার্জ ছাড়াই ১৪ দিনের ফ্রি পাইলট। আপনার চেম্বারের সকল তথ্যের পূর্ণ মালিকানা আপনার।',
                            ),
                          )
                        }
                        className="text-primary underline font-medium hover:text-on-surface cursor-pointer"
                      >
                        {t(
                          'QueuePulse Chamber Service Agreement',
                          'কিউপালস চেম্বার সার্ভিস চুক্তি',
                        )}
                      </button>{' '}
                      {t('&', 'এবং')}{' '}
                      <button
                        type="button"
                        onClick={() =>
                          setHelperNotice(
                            t(
                              'Bangladesh Health Data Privacy Terms: Public patient QR links expose only serial number and estimated wait—never phone numbers or clinical notes.',
                              'বাংলাদেশ হেলথ ডেটা প্রাইভেসি নীতিমালা: রোগীর QR লিংকে শুধুমাত্র সিরিয়াল নম্বর ও আনুমানিক সময় দেখানো হয়—কোনো ফোন নম্বর বা ব্যক্তিগত তথ্য প্রকাশ হয় না।',
                            ),
                          )
                        }
                        className="text-primary underline font-medium hover:text-on-surface cursor-pointer"
                      >
                        {t(
                          'Bangladesh Health Data Privacy Terms',
                          'বাংলাদেশ হেলথ ডেটা প্রাইভেসি নীতিমালায় সম্মত',
                        )}
                      </button>
                      {t('.', '।')}
                    </div>
                  </label>
                  {fieldErrors.acceptedTerms ? (
                    <p
                      role="alert"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] mt-1.5 pl-7"
                    >
                      <AlertCircle
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{fieldErrors.acceptedTerms}</span>
                    </p>
                  ) : null}
                </div>

                {formError ? (
                  <Toast
                    variant="error"
                    title={t('Registration Error', 'একাউন্ট তৈরি ত্রুটি')}
                    description={formError}
                  />
                ) : null}

                {notice ? (
                  <Toast
                    variant="success"
                    title={t('Account Created', 'একাউন্ট তৈরি হয়েছে')}
                    description={notice}
                  />
                ) : null}

                {/* Primary CTA Trigger */}
                <div className="pt-1">
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full min-h-[52px] rounded-xl font-semibold shadow-md hover:shadow-lg"
                    loading={submitting}
                    disabled={submitting || !auth.configured}
                  >
                    <span>
                      {t('Create Chamber Account', 'চেম্বার একাউন্ট তৈরি করুন')}
                    </span>
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                  </Button>
                </div>
              </form>
            </div>

            {/* Bottom Card Trust & Switcher Strip */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-surface-container-low px-6 py-4 sm:px-8 border-t border-outline-variant/15">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-on-surface-variant">
                  {t(
                    'Already using QueuePulse?',
                    'ইতোমধ্যেই QueuePulse ব্যবহার করছেন?',
                  )}
                </span>
                <a
                  href={oppositeRoute}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(oppositeRoute);
                  }}
                  className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-primary hover:underline underline-offset-4"
                >
                  <span>{t('Sign In', 'লগইন করুন')}</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant bg-surface-container-lowest px-3 py-1.5 rounded-full shadow-sm">
                  <span
                    className="w-2 h-2 rounded-full bg-primary shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t(
                      'Dhaka Hub Live Support (09:00 - 22:00)',
                      'ঢাকা হাব লাইভ সাপোর্ট (০৯:০০ - ২২:০০)',
                    )}
                  </span>
                </span>
                <LanguageSwitcher compact />
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
