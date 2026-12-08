import React from 'react';
import { Phone, User } from 'lucide-react';
import { useLanguage } from '../../features/i18n/LanguageContext';
import type {
  PatientGender,
  PatientVisitType,
} from '../../features/staff/patientIntakeStorage';
import { Input } from '../ui/input';
import { cn } from '../ui/utils';

export interface PatientIntakeFieldsProps {
  idPrefix: string;
  nameRef?: React.Ref<HTMLInputElement>;
  name: string;
  onNameChange: (val: string) => void;
  nameError?: string | null;
  phone: string;
  onPhoneChange: (val: string) => void;
  phoneError?: string | null;
  age: string;
  onAgeChange: (val: string) => void;
  ageError?: string | null;
  gender: PatientGender | null;
  onGenderChange: (val: PatientGender | null) => void;
  visitType: PatientVisitType;
  onVisitTypeChange: (val: PatientVisitType) => void;
  disabled?: boolean;
}

const GENDER_OPTIONS: ReadonlyArray<{
  id: PatientGender;
  en: string;
  bn: string;
}> = [
  { id: 'male', en: 'Male', bn: 'পুরুষ' },
  { id: 'female', en: 'Female', bn: 'মহিলা' },
  { id: 'other', en: 'Other', bn: 'অন্যান্য' },
];

const VISIT_TYPE_OPTIONS: ReadonlyArray<{
  id: PatientVisitType;
  en: string;
  bn: string;
}> = [
  { id: 'new', en: 'New Visit', bn: 'নতুন' },
  { id: 'followup', en: 'Follow-up', bn: 'ফলো-আপ' },
  { id: 'report', en: 'Report Check', bn: 'রিপোর্ট' },
  { id: 'urgent', en: 'Urgent', bn: 'জরুরি' },
];

export function PatientIntakeFields({
  idPrefix,
  nameRef,
  name,
  onNameChange,
  nameError,
  phone,
  onPhoneChange,
  phoneError,
  age,
  onAgeChange,
  ageError,
  gender,
  onGenderChange,
  visitType,
  onVisitTypeChange,
  disabled = false,
}: PatientIntakeFieldsProps) {
  const { isBn, t } = useLanguage();

  return (
    <div className="space-y-3.5">
      {/* Patient Full Name */}
      <div className="relative">
        <Input
          ref={nameRef}
          id={`${idPrefix}-label`}
          label={t('Patient Full Name', 'রোগীর পুরো নাম')}
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={t(
            'e.g. Mrs. Nasreen Akter',
            'যেমন: মিসেস নাসরিন আক্তার',
          )}
          maxLength={60}
          error={nameError}
          disabled={disabled}
          className="pl-10"
        />
        <User
          className="pointer-events-none absolute left-3.5 top-[41px] h-4 w-4 text-outline"
          aria-hidden="true"
        />
      </div>

      {/* Mobile Number */}
      <div className="relative">
        <Input
          id={`${idPrefix}-phone`}
          label={t('Mobile Number (Optional)', 'মোবাইল নম্বর (ঐচ্ছিক)')}
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => onPhoneChange(e.target.value)}
          placeholder="017XX-XXXXXX"
          maxLength={24}
          error={phoneError}
          disabled={disabled}
          className="pl-10 font-mono"
        />
        <Phone
          className="pointer-events-none absolute left-3.5 top-[41px] h-4 w-4 text-outline"
          aria-hidden="true"
        />
      </div>

      {/* Age + Gender Row */}
      <div className="flex items-start gap-2.5">
        <div className="w-[84px] shrink-0">
          <Input
            id={`${idPrefix}-age`}
            label={t('Age', 'বয়স')}
            type="number"
            min={0}
            max={130}
            value={age}
            onChange={(e) => onAgeChange(e.target.value)}
            placeholder={t('32', '৩২')}
            error={ageError}
            disabled={disabled}
            className="font-mono"
          />
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <p className="text-sm font-semibold text-on-surface">
            {t('Gender', 'লিঙ্গ')}
          </p>
          <div
            role="group"
            aria-label={t('Patient gender', 'রোগীর লিঙ্গ')}
            className="grid grid-cols-3 gap-1 rounded-xl border border-outline-variant/40 bg-surface-container-low p-1"
          >
            {GENDER_OPTIONS.map((opt) => {
              const active = gender === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => onGenderChange(active ? null : opt.id)}
                  className={cn(
                    'min-w-0 min-h-[38px] rounded-lg px-1.5 text-xs font-bold inline-flex items-center justify-center truncate transition-colors cursor-pointer disabled:opacity-50',
                    active
                      ? 'bg-primary text-on-primary shadow-xs'
                      : 'text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface',
                  )}
                >
                  {isBn ? opt.bn : opt.en}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Visit Type Quick Chips */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-on-surface-variant">
          {t('Visit Type', 'ভিজিটের ধরন')}
        </p>
        <div
          role="group"
          aria-label={t('Visit type', 'ভিজিটের ধরন')}
          className="grid grid-cols-2 gap-2"
        >
          {VISIT_TYPE_OPTIONS.map((opt) => {
            const active = visitType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => onVisitTypeChange(opt.id)}
                className={cn(
                  'min-w-0 min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold inline-flex items-center justify-center text-center leading-tight transition-colors cursor-pointer disabled:opacity-50',
                  active
                    ? opt.id === 'urgent'
                      ? 'border-error bg-error-container text-on-error-container'
                      : 'border-primary bg-primary-fixed/60 text-on-primary-fixed'
                    : 'border-outline-variant/35 bg-surface-container-low text-on-surface-variant hover:bg-surface-container',
                )}
              >
                {isBn ? opt.bn : opt.en}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
