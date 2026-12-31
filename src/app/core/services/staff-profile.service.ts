import { Injectable, inject } from '@angular/core';
import {
  AdminUpdateStaffInput,
  AuditLogEntry,
  SaveMyProfileInput,
  StaffDirectoryEntry,
  StaffProfile,
} from '../models/staff.models';
import { AuthService } from './auth.service';

export type ProfileSaveResult =
  | { ok: true; profile: StaffProfile }
  | { ok: false; reason: 'migration-missing' | 'invalid' | 'denied' | 'failed' };

export type PasswordResult = { ok: true } | { ok: false; message: string };

/**
 * Newsroom Staff Profile, Avatar, Promotion, Audit Log & Password Management Service.
 * Works for BOTH Reporters and Admins/Editors. All authorization is enforced by Supabase RLS & RPCs.
 */
@Injectable({ providedIn: 'root' })
export class StaffProfileService {
  private readonly auth = inject(AuthService);

  async loadMyProfile(): Promise<{ profile: StaffProfile | null; migrationMissing: boolean }> {
    const { data, error } = await this.auth.db.rpc('my_staff_profile');
    if (error) {
      const missing = error.code === 'PGRST202' || error.code === '42883';
      return { profile: null, migrationMissing: missing };
    }
    return { profile: (data as StaffProfile) ?? null, migrationMissing: false };
  }

  async saveMyProfile(input: SaveMyProfileInput): Promise<ProfileSaveResult> {
    const { data, error } = await this.auth.db.rpc('save_my_staff_profile', {
      p_full_name: input.full_name,
      p_designation: input.designation,
      p_department: input.department,
      p_bio: input.bio,
      p_coverage_area: input.coverage_area,
      p_preferred_language: input.preferred_language,
      p_avatar_path: input.avatar_path,
      p_phone: input.phone,
      p_show_public_credit: input.show_public_credit,
    });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        return { ok: false, reason: 'migration-missing' };
      }
      if (error.code === '22023') return { ok: false, reason: 'invalid' };
      if (error.code === '42501') return { ok: false, reason: 'denied' };
      return { ok: false, reason: 'failed' };
    }
    return { ok: true, profile: data as StaffProfile };
  }

  async uploadAvatar(image: Blob): Promise<string | null> {
    const { data: userData } = await this.auth.db.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return null;

    const path = `${userId}/avatar-${crypto.randomUUID()}.jpg`;
    const { error } = await this.auth.db.storage
      .from('staff-avatars')
      .upload(path, image, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    return error ? null : path;
  }

  async updatePassword(newPassword: string): Promise<PasswordResult> {
    const trimmed = newPassword.trim();
    if (trimmed.length < 8) {
      return { ok: false, message: 'Password must be at least 8 characters long.' };
    }
    const { error } = await this.auth.db.auth.updateUser({ password: trimmed });
    if (error) {
      return { ok: false, message: error.message || 'Could not update password.' };
    }
    return { ok: true };
  }

  async listDirectory(): Promise<{ staff: StaffDirectoryEntry[]; migrationMissing: boolean }> {
    const { data, error } = await this.auth.db.rpc('admin_list_staff_profiles');
    if (error) {
      const missing = error.code === 'PGRST202' || error.code === '42883';
      return { staff: [], migrationMissing: missing };
    }
    return { staff: (data as StaffDirectoryEntry[]) ?? [], migrationMissing: false };
  }

  async adminUpdateStaff(input: AdminUpdateStaffInput): Promise<{ ok: boolean; error?: string }> {
    const { error } = await this.auth.db.rpc('admin_update_staff_profile', {
      p_target_user_id: input.target_user_id,
      p_full_name: input.full_name,
      p_designation: input.designation,
      p_department: input.department,
      p_coverage_area: input.coverage_area,
      p_bio: input.bio,
      p_is_active: input.is_active,
      p_show_public_credit: input.show_public_credit,
      p_role: input.role,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  async loadAuditLogs(limit = 40): Promise<AuditLogEntry[]> {
    const { data, error } = await this.auth.db.rpc('admin_recent_audit_logs', { p_limit: limit });
    if (error) return [];
    return (data as AuditLogEntry[]) ?? [];
  }
}
