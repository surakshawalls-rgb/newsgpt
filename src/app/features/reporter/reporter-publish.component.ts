import { Component } from '@angular/core';
import { AiNewsStudioComponent } from '../shared/ai-news-studio.component';

@Component({
  selector: 'app-reporter-publish',
  imports: [AiNewsStudioComponent],
  template: `<app-ai-news-studio role="reporter" />`,
})
export class ReporterPublishComponent {}
