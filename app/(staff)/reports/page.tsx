import React from 'react';
import { useStaffAuth, type StaffAuthState } from '../../../features/auth/useStaffAuth';
import { OwnerReportsScreen } from '../../../features/staff/OwnerReportsScreen';

export interface StaffReportsPageProps {
  auth?: StaffAuthState;
  onNavigate?: (path: string) => void;
}

export default function StaffReportsPage({
  auth,
  onNavigate,
}: StaffReportsPageProps) {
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

  return <OwnerReportsScreen auth={activeAuth} onNavigate={navigate} />;
}
