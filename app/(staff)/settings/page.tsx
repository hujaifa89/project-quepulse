import React from 'react';
import {
  useStaffAuth,
  type StaffAuthState,
} from '../../../features/auth/useStaffAuth';
import { SettingsScreen } from '../../../features/staff/SettingsScreen';

export interface StaffSettingsPageProps {
  auth?: StaffAuthState;
  onNavigate?: (path: string) => void;
}

export default function StaffSettingsPage({
  auth,
  onNavigate,
}: StaffSettingsPageProps) {
  const internalAuth = useStaffAuth();
  const activeAuth = auth ?? internalAuth;

  const navigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(path);
    }
  };

  return <SettingsScreen auth={activeAuth} onNavigate={navigate} />;
}
