import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export interface ReporterRow {
  user_id: string;
  name: string;
  email: string;
  status: 'pending' | 'approved' | 'suspended';
  area: string | null;
  confirmed: boolean;
}

@Injectable({ providedIn: 'root' })
export class ReporterAdminService {
  private readonly auth = inject(AuthService);

  /** Creates the account; the database trigger adds the pending profile. */
  async apply(name: string, email: string, password: string, language: 'hi' | 'en'): Promise<boolean> {
    const { data, error } = await this.auth.db.auth.signUp({
      email,
      password,
      options: {
        data: { reporter_application: 'true', display_name: name, preferred_language: language },
      },
    });
    if (error) alert(error.status + " | " + error.code + " | " + error.message); if (data.session) await this.auth.signOut();
    // An existing email gets the same answer, so accounts cannot be discovered.
    return !error || error.code === 'user_already_exists';
  }

  async list(): Promise<ReporterRow[] | null> {
    const { data, error } = await this.auth.db.rpc('admin_list_reporters');
    return error ? null : (data as ReporterRow[]);
  }

  async manage(id: string, action: string, area: string | null = null): Promise<boolean> {
    const { error } = await this.auth.db.rpc('admin_manage_reporter', {
      p_user_id: id,
      p_action: action,
      p_area: area,
    });
    return !error;
  }
}
