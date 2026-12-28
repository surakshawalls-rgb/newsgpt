import { Component, input, output, signal } from '@angular/core';
import { ReporterAdminService, VerificationAction, VerificationDocs, VerificationRow } from '../../../core/services/reporter-admin.service';
import { inject } from '@angular/core';

const ID_TYPES: Record<string, string> = {
  voter_id: 'वोटर आईडी', driving_licence: 'ड्राइविंग लाइसेंस', pan: 'पैन', press_card: 'प्रेस कार्ड',
};
const CHECKS = ['चेहरा आईडी से मिलता है', 'कोड मिलता है', 'फ़ोन पर बात हो गई', 'दस्तावेज़ असली लगते हैं'];

/** One applicant: documents (shown on request), the four checks, and the three decisions. */
@Component({
  selector: 'app-verification-card',
  template: `
    @let r = row();
    <article>
      <strong>{{ r.name }}</strong>
      <small>{{ r.email }} · <a [href]="'tel:' + r.phone">{{ r.phone }}</a></small>
      <small>{{ idLabel() }} · अंतिम 4: {{ r.id_last4 }} · सेल्फ़ी कोड: <b>{{ r.selfie_code }}</b></small>
      @if (r.duplicate) { <p class="warn" role="alert">चेतावनी: यही आईडी किसी और आवेदन में भी इस्तेमाल हुई है।</p> }
      @if (r.referral) { <small>रेफ़रल कोड: {{ r.referral }}</small> }
      @if (r.about) { <p class="about">{{ r.about }}</p> }
      @if (!docs()) {
        <button type="button" [disabled]="busy()" (click)="show()">दस्तावेज़ देखें</button>
      } @else if (docs(); as d) {
        <div class="docs">
          <figure><img [src]="d.front" alt="आईडी आगे" /><figcaption>आईडी आगे</figcaption></figure>
          <figure><img [src]="d.back" alt="आईडी पीछे" /><figcaption>आईडी पीछे</figcaption></figure>
          <figure><img [src]="d.selfie" alt="सेल्फ़ी" /><figcaption>सेल्फ़ी (कोड {{ r.selfie_code }})</figcaption></figure>
          @if (d.proof) {
            @if (d.proofIsPdf) { <a [href]="d.proof" target="_blank" rel="noopener noreferrer">प्रेस प्रमाण (PDF)</a> }
            @else { <figure><img [src]="d.proof" alt="प्रेस प्रमाण" /><figcaption>प्रेस प्रमाण (वैकल्पिक)</figcaption></figure> }
          }
        </div>
        <small>लिंक 60 सेकंड में बंद हो जाते हैं। दोबारा देखने के लिए पेज रीफ़्रेश करें।</small>
      }
      <fieldset>
        <legend>जाँच सूची</legend>
        @for (label of checks; track $index) {
          <label><input type="checkbox" [checked]="ticks()[$index]" (change)="tick($index)" /> {{ label }}</label>
        }
      </fieldset>
      <label>ज़िला (स्वीकृत करने के लिए ज़रूरी)
        <input #area maxlength="80" placeholder="जैसे भदोही" (input)="areaText.set(area.value)" />
      </label>
      <label>कारण (अस्वीकार या बेहतर फ़ोटो के लिए ज़रूरी, आवेदक को दिखेगा)
        <textarea #why maxlength="300" rows="2" (input)="reasonText.set(why.value)"></textarea>
      </label>
      @if (error()) { <p class="warn" role="alert">{{ error() }}</p> }
      <div>
        <button type="button" [disabled]="busy() || !canApprove()" (click)="decide('approve')">स्वीकृत करें</button>
        <button type="button" [disabled]="busy() || !hasReason()" (click)="decide('better_photo')">बेहतर फ़ोटो माँगें</button>
        <button type="button" [disabled]="busy() || !hasReason()" (click)="decide('reject')">अस्वीकार करें</button>
      </div>
    </article>
  `,
  styles: [`
    article{display:flex;flex-direction:column;gap:8px;padding:14px;margin-bottom:10px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface)}
    div{display:flex;flex-wrap:wrap;gap:8px}
    .docs figure{margin:0;flex:1 1 140px}.docs img{width:100%;max-height:260px;object-fit:contain;border-radius:8px;background:var(--color-canvas)}
    .warn{margin:0;padding:8px 10px;border-left:4px solid #d64545;background:#fdeeee;color:#8a1f1f}
    .about{margin:0;white-space:pre-line}fieldset{border:1px solid var(--color-border);border-radius:8px}
    label{display:flex;flex-direction:column;gap:4px;font-size:14px}fieldset label{flex-direction:row;align-items:center}
    input,textarea,button{min-height:40px;padding:6px 12px;border:1px solid var(--color-border);border-radius:var(--radius-control);font:inherit}
    input[type=checkbox]{min-height:0;width:20px;height:20px}
  `],
})
export class VerificationCardComponent {
  private readonly api = inject(ReporterAdminService);
  readonly row = input.required<VerificationRow>();
  readonly decided = output<{ cleaned: boolean }>();
  readonly checks = CHECKS;
  readonly docs = signal<VerificationDocs | null>(null);
  readonly ticks = signal([false, false, false, false]);
  readonly areaText = signal('');
  readonly reasonText = signal('');
  readonly busy = signal(false);
  readonly error = signal('');

  idLabel(): string {
    return ID_TYPES[this.row().id_type] ?? this.row().id_type;
  }
  canApprove(): boolean {
    return this.ticks().every(Boolean) && this.areaText().trim().length > 0;
  }
  hasReason(): boolean {
    const n = this.reasonText().trim().length;
    return n >= 3 && n <= 300;
  }
  tick(i: number): void {
    this.ticks.update((t) => t.map((v, j) => (j === i ? !v : v)));
  }

  async show(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    const docs = await this.api.documents(this.row().user_id);
    if (docs) this.docs.set(docs);
    else this.error.set('दस्तावेज़ नहीं खुल सके।');
    this.busy.set(false);
  }

  async decide(action: VerificationAction): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    const result = await this.api.decide(
      this.row().user_id, action,
      action === 'approve' ? null : this.reasonText().trim(),
      action === 'approve' ? this.areaText().trim() : null,
    );
    if (result.ok) this.decided.emit({ cleaned: result.cleaned });
    else this.error.set('फ़ैसला सहेजा नहीं गया।');
    this.busy.set(false);
  }
}
