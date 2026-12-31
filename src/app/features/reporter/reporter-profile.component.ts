import { Component } from '@angular/core';
import { StaffProfileEditorComponent } from '../shared/staff-profile-editor.component';

@Component({
  selector: 'app-reporter-profile',
  imports: [StaffProfileEditorComponent],
  template: `<app-staff-profile-editor role="reporter" />`,
})
export class ReporterProfileComponent {}
