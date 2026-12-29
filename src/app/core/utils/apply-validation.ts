/**
 * Checks and helpers for the verified reporter application. The database repeats every one of
 * these checks (reporter_submit_verification); here they only give quick, friendly feedback.
 * ID numbers are handled in memory only: they are never logged or saved by the app.
 */

export const ID_TYPES = ['voter_id', 'driving_licence', 'pan', 'press_card'] as const;
export type IdType = (typeof ID_TYPES)[number];

export const ID_TYPE_LABELS: Record<IdType, [string, string]> = {
  voter_id: ['मतदाता पहचान पत्र (Voter ID)', 'Voter ID'],
  driving_licence: ['ड्राइविंग लाइसेंस', 'Driving licence'],
  pan: ['पैन कार्ड (PAN)', 'PAN card'],
  press_card: ['प्रेस कार्ड', 'Press card'],
};

export const APPLY_LIMITS = {
  nameMin: 2,
  nameMax: 80,
  passwordMin: 8,
  passwordMax: 72,
  idNumberMin: 5,
  idNumberMax: 30,
  areaMax: 80,
  linksMax: 300,
  aboutMax: 560,
  referralMax: 20,
  /** Same as the private bucket: 3 MB. */
  proofMaxBytes: 3 * 1024 * 1024,
} as const;

/** Removes spaces and dashes and a leading +91 or 91, the same way the database does. */
export function normalizePhone(raw: string): string {
  return raw.replace(/[\s-]/g, '').replace(/^(\+91|91(?=[0-9]{10}$))/, '');
}

/** An Indian mobile number: ten digits starting with 6, 7, 8 or 9. */
export function isValidPhone(raw: string): boolean {
  return /^[6-9][0-9]{9}$/.test(normalizePhone(raw));
}

/** Letters and digits only, in capitals (spaces, dashes and slashes are ignored). */
export function normalizeIdNumber(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function isValidIdNumber(raw: string): boolean {
  const length = normalizeIdNumber(raw).length;
  return length >= APPLY_LIMITS.idNumberMin && length <= APPLY_LIMITS.idNumberMax;
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim()) && raw.trim().length <= 254;
}

/**
 * The database has one free-text field (about_text, 1000 characters). The coverage area,
 * links and the applicant's own words share it, each on its own labelled line. The three
 * limits plus the labels stay under the database's 1000-character check (80 + 300 + 560 + labels).
 * Returns null when all three are empty.
 */
export function buildAbout(parts: { area: string; links: string; about: string }): string | null {
  const clip = (value: string, max: number) => value.replace(/\r/g, '').trim().slice(0, max);
  const area = clip(parts.area, APPLY_LIMITS.areaMax).replace(/\s*\n\s*/g, ' ');
  const links = clip(parts.links, APPLY_LIMITS.linksMax).replace(/\s*\n\s*/g, ' ');
  const about = clip(parts.about, APPLY_LIMITS.aboutMax);
  const lines = [
    area && `Area: ${area}`,
    links && `Links: ${links}`,
    about && `About: ${about}`,
  ].filter((line): line is string => Boolean(line));
  return lines.length ? lines.join('\n') : null;
}

export type ProofKind = 'pdf' | 'jpeg' | 'png' | 'webp';

/** Press proof may be a picture or a PDF. The type is read from the file's first bytes. */
export function sniffProofType(bytes: Uint8Array): ProofKind | null {
  const starts = (signature: number[], offset = 0) =>
    signature.every((value, index) => bytes[offset + index] === value);
  if (bytes.length >= 5 && starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (bytes.length >= 3 && starts([0xff, 0xd8, 0xff])) return 'jpeg';
  if (bytes.length >= 8 && starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (bytes.length >= 12 && starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  return null;
}

export type SubmitProblem =
  | 'phone'
  | 'id_type'
  | 'id_number'
  | 'selfie_expired'
  | 'files'
  | 'consent'
  | 'already'
  | 'not_allowed'
  | 'too_many'
  | 'phone_used'
  | 'failed';

/** Turns the database's error text into one of a few cases the screen can explain. */
export function mapSubmitError(message: string | undefined): SubmitProblem {
  const text = (message ?? '').toLowerCase();
  if (text.includes('invalid phone')) return 'phone';
  if (text.includes('invalid id type')) return 'id_type';
  if (text.includes('invalid id number')) return 'id_number';
  if (text.includes('selfie code expired')) return 'selfie_expired';
  if (text.includes('file missing') || text.includes('files required')) return 'files';
  if (text.includes('consent')) return 'consent';
  if (text.includes('already submitted')) return 'already';
  if (text.includes('not allowed')) return 'not_allowed';
  if (text.includes('too many attempts')) return 'too_many';
  if (text.includes('phone not accepted')) return 'phone_used';
  return 'failed';
}
