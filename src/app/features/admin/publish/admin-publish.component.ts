import { Component } from '@angular/core';
import { AiNewsStudioComponent } from '../../shared/ai-news-studio.component';

@Component({
  selector: 'app-admin-publish',
  imports: [AiNewsStudioComponent],
  template: `<app-ai-news-studio role="admin" />`,
})
export class AdminPublishComponent {}
