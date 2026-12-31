import { Component } from '@angular/core';
import { StaffProfileEditorComponent } from '../../shared/staff-profile-editor.component';

@Component({
  selector: 'app-admin-profile',
  imports: [StaffProfileEditorComponent],
  template: `<app-staff-profile-editor role="admin" />`,
})
export class AdminProfileComponent {}
