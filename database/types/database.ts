// Generated/aligned from database/supabase/migrations/0001_core.sql (db-v1)
// Target: @supabase/supabase-js v2 GenericSchema

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type OrgRole = 'owner' | 'receptionist';
export type SessionStatus = 'open' | 'paused' | 'closed';
export type TokenStatus = 'waiting' | 'serving' | 'completed' | 'skipped' | 'cancelled';
export type AdvanceAction = 'complete' | 'skip';

export type DbErrorCode =
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'SESSION_ALREADY_ACTIVE'
  | 'SESSION_CLOSED'
  | 'SESSION_PAUSED'
  | 'STALE_VERSION'
  | 'NO_WAITING_TOKEN'
  | 'NOTHING_TO_SKIP'
  | 'INVALID_TRANSITION'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface PublicTokenProjectionFound {
  found: true;
  org_name: string;
  channel: string;
  session_status: SessionStatus;
  session_version: number;
  token_number: number;
  token_status: TokenStatus;
  serving_number: number | null;
  serving_elapsed_seconds: number | null;
  people_ahead: number;
  sample_size: number;
  avg_service_seconds: number | null;
  service_stddev_seconds: number;
  default_service_seconds: number;
  near_turn_threshold: number;
  server_time: string;
}

export interface PublicTokenProjectionNotFound {
  found: false;
}

export type PublicTokenProjection =
  | PublicTokenProjectionFound
  | PublicTokenProjectionNotFound;

export interface SessionSnapshot {
  id: string;
  org_id: string;
  name: string;
  session_date: string;
  status: SessionStatus;
  version: number;
  last_token_number: number;
  last_seq: number;
  public_channel: string;
  paused_at: string | null;
  closed_at: string | null;
  created_at: string;
}

export interface TokenSnapshot {
  id: string;
  org_id: string;
  session_id: string;
  token_number: number;
  sort_seq: number;
  public_code: string;
  label: string | null;
  status: TokenStatus;
  interrupted: boolean;
  serving_started_at: string | null;
  finished_at: string | null;
  skipped_reason: string | null;
  created_at: string;
}

export interface CreateOrganizationResult {
  id: string;
  name: string;
  timezone: string;
  default_service_minutes: number;
  near_turn_threshold: number;
  role: 'owner';
  created_at: string;
}

export interface OpenSessionResult {
  replayed: boolean;
  session: SessionSnapshot;
}

export interface IssueTokenResult {
  replayed: boolean;
  session: SessionSnapshot;
  token: TokenSnapshot;
}

export interface AdvanceQueueResult {
  replayed: boolean;
  session: SessionSnapshot;
  finished_token_id: string | null;
  serving_token: TokenSnapshot | null;
}

export interface SetSessionStatusResult {
  replayed: boolean;
  session: SessionSnapshot;
}

export interface RecallTokenResult {
  replayed: boolean;
  session: SessionSnapshot;
  token: TokenSnapshot;
}

export interface CancelTokenResult {
  replayed: boolean;
  session: SessionSnapshot;
  token: TokenSnapshot;
}

export interface UndoLastActionResult {
  replayed: boolean;
  session: SessionSnapshot;
  undone_action: string;
  serving_token: TokenSnapshot | null;
}

export interface AddMemberResult {
  added: boolean;
  org_id: string;
  user_id: string;
  role: OrgRole;
  created_at: string;
}

export interface OrgReportDayRow {
  day: string;
  total_tokens: number;
  completed_tokens: number;
  skipped_tokens: number;
  cancelled_tokens: number;
}

export interface OrgReportPeakHourRow {
  hour: number;
  token_count: number;
}

export interface OrgReportsResult {
  org_id: string;
  timezone: string;
  window_days: number;
  total_tokens: number;
  avg_service_seconds: number | null;
  avg_wait_seconds: number | null;
  tokens_per_day: OrgReportDayRow[];
  peak_hours: OrgReportPeakHourRow[];
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          is_platform_admin: boolean;
          created_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          is_platform_admin?: boolean;
          created_at?: string;
        };
        Update: {
          full_name?: string;
        };
        Relationships: [];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          timezone: string;
          default_service_minutes: number;
          near_turn_threshold: number;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          timezone?: string;
          default_service_minutes?: number;
          near_turn_threshold?: number;
          created_by: string;
          created_at?: string;
        };
        Update: {
          name?: string;
          timezone?: string;
          default_service_minutes?: number;
          near_turn_threshold?: number;
        };
        Relationships: [];
      };
      organization_members: {
        Row: {
          org_id: string;
          user_id: string;
          role: OrgRole;
          created_at: string;
        };
        Insert: {
          org_id: string;
          user_id: string;
          role: OrgRole;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'organization_members_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'organization_members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          }
        ];
      };
      queue_sessions: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          session_date: string;
          status: SessionStatus;
          version: number;
          last_token_number: number;
          last_seq: number;
          public_channel: string;
          paused_at: string | null;
          closed_at: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'queue_sessions_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          }
        ];
      };
      queue_tokens: {
        Row: {
          id: string;
          org_id: string;
          session_id: string;
          token_number: number;
          sort_seq: number;
          public_code: string;
          label: string | null;
          status: TokenStatus;
          interrupted: boolean;
          serving_started_at: string | null;
          finished_at: string | null;
          skipped_reason: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'queue_tokens_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'queue_tokens_session_id_fkey';
            columns: ['session_id'];
            isOneToOne: false;
            referencedRelation: 'queue_sessions';
            referencedColumns: ['id'];
          }
        ];
      };
      service_events: {
        Row: {
          id: string;
          org_id: string;
          session_id: string;
          token_id: string;
          started_at: string;
          ended_at: string;
          duration_seconds: number;
          is_valid: boolean;
          invalid_reason: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'service_events_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'service_events_session_id_fkey';
            columns: ['session_id'];
            isOneToOne: false;
            referencedRelation: 'queue_sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'service_events_token_id_fkey';
            columns: ['token_id'];
            isOneToOne: true;
            referencedRelation: 'queue_tokens';
            referencedColumns: ['id'];
          }
        ];
      };
      audit_logs: {
        Row: {
          id: number;
          org_id: string;
          session_id: string | null;
          actor_id: string | null;
          action: string;
          token_id: string | null;
          idempotency_key: string | null;
          details: Json;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'audit_logs_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audit_logs_session_id_fkey';
            columns: ['session_id'];
            isOneToOne: false;
            referencedRelation: 'queue_sessions';
            referencedColumns: ['id'];
          }
        ];
      };
    };
    Views: {
      admin_overview: {
        Row: {
          total_organizations: number;
          active_sessions: number;
          sessions_today_utc: number;
          tokens_today_utc: number;
          valid_services_today_utc: number;
          interrupted_services_today_utc: number;
          generated_at: string;
        };
        Relationships: [];
      };
      admin_org_summary: {
        Row: {
          org_id: string;
          org_name: string;
          timezone: string;
          created_at: string;
          member_count: number;
          active_session_status: SessionStatus | null;
          tokens_today_utc: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      create_organization: {
        Args: {
          p_name: string;
          p_timezone?: string;
          p_default_service_minutes?: number;
          p_near_turn_threshold?: number;
        };
        Returns: CreateOrganizationResult;
      };
      open_session: {
        Args: {
          p_org_id: string;
          p_name: string;
          p_idempotency_key?: string | null;
        };
        Returns: OpenSessionResult;
      };
      issue_token: {
        Args: {
          p_session_id: string;
          p_label?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: IssueTokenResult;
      };
      advance_queue: {
        Args: {
          p_session_id: string;
          p_action: AdvanceAction;
          p_expected_version: number;
          p_idempotency_key: string;
          p_reason?: string | null;
        };
        Returns: AdvanceQueueResult;
      };
      set_session_status: {
        Args: {
          p_session_id: string;
          p_status: SessionStatus;
          p_expected_version: number;
          p_idempotency_key: string;
        };
        Returns: SetSessionStatusResult;
      };
      get_public_token_status: {
        Args: {
          p_code: string;
        };
        Returns: PublicTokenProjection;
      };
      recall_token: {
        Args: {
          p_token_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
        };
        Returns: RecallTokenResult;
      };
      cancel_token: {
        Args: {
          p_token_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
        };
        Returns: CancelTokenResult;
      };
      undo_last_action: {
        Args: {
          p_session_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
        };
        Returns: UndoLastActionResult;
      };
      add_member: {
        Args: {
          p_org_id: string;
          p_user_id: string;
          p_role?: OrgRole;
        };
        Returns: AddMemberResult;
      };
      get_org_reports: {
        Args: {
          p_org_id: string;
          p_days?: number;
        };
        Returns: OrgReportsResult;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
