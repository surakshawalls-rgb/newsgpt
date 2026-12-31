export type StaffRole = 'super_admin' | 'admin' | 'reporter' | 'pending' | 'suspended' | 'none';

export interface StaffProfile {
  user_id: string;
  email: string;
  role: StaffRole;
  full_name: string;
  designation: string;
  department: string;
  bio: string | null;
  coverage_area: string | null;
  preferred_language: 'hi' | 'en';
  avatar_path: string | null;
  avatar_url: string | null;
  phone: string | null;
  is_active: boolean;
  show_public_credit: boolean;
  published_count: number;
  total_stories: number;
  updated_at: string;
}

export interface SaveMyProfileInput {
  full_name: string;
  designation: string;
  department: string;
  bio: string | null;
  coverage_area: string | null;
  preferred_language: 'hi' | 'en';
  avatar_path: string | null;
  phone: string | null;
  show_public_credit: boolean;
}

export interface StaffDirectoryEntry {
  user_id: string;
  email: string;
  role: StaffRole;
  full_name: string;
  designation: string;
  department: string;
  bio: string | null;
  coverage_area: string | null;
  preferred_language: 'hi' | 'en';
  avatar_url: string | null;
  phone: string | null;
  is_active: boolean;
  show_public_credit: boolean;
  published_count: number;
  pending_count: number;
  updated_at: string;
}

export interface AdminUpdateStaffInput {
  target_user_id: string;
  full_name: string;
  designation: string;
  department: string;
  coverage_area: string | null;
  bio: string | null;
  is_active: boolean;
  show_public_credit: boolean;
  role: 'admin' | 'reporter' | 'pending' | 'suspended' | null;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entity_type: string;
  details: Record<string, unknown> | null;
  created_at: string;
  actor_name: string;
}

export const DESIGNATION_PRESETS = [
  'Reporter',
  'Senior Reporter',
  'District Correspondent',
  'Bureau Chief',
  'Video Journalist',
  'Sub Editor',
  'Senior Editor',
  'Chief Editor',
  'Managing Admin',
] as const;

export const DEPARTMENT_PRESETS = [
  'Local Desk',
  'State Desk',
  'National Desk',
  'Editorial',
  'Digital & AI',
  'Video & Reels',
  'Sports & Culture',
] as const;
