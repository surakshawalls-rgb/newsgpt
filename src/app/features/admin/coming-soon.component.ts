import { Component } from '@angular/core';

@Component({
  selector: 'app-coming-soon',
  template: `<div class="box">यह सेक्शन जल्द आ रहा है।</div>`,
  styles: [
    `.box{padding:24px;border:1px dashed #b9c7c1;border-radius:10px;background:white;color:#5f706a}`,
  ],
})
export class ComingSoonComponent {}