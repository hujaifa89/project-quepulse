import React from 'react';
import { LiveQueueScreen } from '../../../../features/staff/LiveQueueScreen';
import type { StaffAuthState } from '../../../../features/auth/useStaffAuth';

export interface StaffQueuePageProps {
  sessionId: string;
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

export default function StaffQueuePage({
  sessionId,
  auth,
  onNavigate,
}: StaffQueuePageProps) {
  return (
    <LiveQueueScreen
      sessionId={sessionId}
      auth={auth}
      onNavigate={onNavigate}
    />
  );
}
