import React from 'react';
import { useStaffAuth, type StaffAuthState } from '../../../features/auth/useStaffAuth';
import { AdminOverviewScreen } from '../../../features/staff/AdminOverviewScreen';

export interface PlatformAdminPageProps {
  auth?: StaffAuthState;
  onNavigate?: (path: string) => void;
}

export default function PlatformAdminPage({
  auth,
  onNavigate,
}: PlatformAdminPageProps) {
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

  return <AdminOverviewScreen auth={activeAuth} onNavigate={navigate} />;
}
