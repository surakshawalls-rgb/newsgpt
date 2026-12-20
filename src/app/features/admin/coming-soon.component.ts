import { Component } from '@angular/core';

@Component({
  selector: 'app-coming-soon',
  template: `<div class="box">यह सेक्शन जल्द आ रहा है।</div>`,
  styles: [
    `.box{padding:24px;border:1px dashed var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);color:var(--color-muted)}`,
  ],
})
export class ComingSoonComponent {}