import {
  buildAbout,
  isValidEmail,
  isValidIdNumber,
  isValidPhone,
  mapSubmitError,
  normalizeIdNumber,
  normalizePhone,
  sniffProofType,
} from './apply-validation';

const bytes = (...values: number[]) => new Uint8Array(values);

describe('apply checks', () => {
  it('accepts Indian mobile numbers written in common ways', () => {
    expect(normalizePhone('+91 98765-43210')).toBe('9876543210');
    expect(normalizePhone('919876543210')).toBe('9876543210');
    expect(isValidPhone('98765 43210')).toBe(true);
    expect(isValidPhone('+919876543210')).toBe(true);
  });

  it('rejects numbers that cannot be Indian mobiles', () => {
    expect(isValidPhone('1234567890')).toBe(false);
    expect(isValidPhone('98765')).toBe(false);
    expect(isValidPhone('98765432100')).toBe(false);
    expect(isValidPhone('abcdefghij')).toBe(false);
  });

  it('cleans an ID number to capital letters and digits', () => {
    expect(normalizeIdNumber('abc-123 / x9')).toBe('ABC123X9');
    expect(isValidIdNumber('ABCDE1234F')).toBe(true);
    expect(isValidIdNumber('AB 12')).toBe(false);
    expect(isValidIdNumber('A'.repeat(31))).toBe(false);
  });

  it('checks emails loosely but safely', () => {
    expect(isValidEmail(' a@b.in ')).toBe(true);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('a b@c.in')).toBe(false);
  });

  it('puts area, links and the applicant’s words on labelled lines', () => {
    expect(buildAbout({ area: 'Bhadohi', links: 'https://x.in/a', about: 'Fresher' })).toBe(
      'Area: Bhadohi\nLinks: https://x.in/a\nAbout: Fresher',
    );
    expect(buildAbout({ area: '', links: '', about: '  ' })).toBeNull();
    expect(buildAbout({ area: 'Gyanpur', links: '', about: '' })).toBe('Area: Gyanpur');
  });

  it('keeps the combined text within the database limit of 1000 characters', () => {
    const text = buildAbout({ area: 'a'.repeat(500), links: 'b'.repeat(900), about: 'c'.repeat(5000) })!;
    expect(text.length).toBeLessThan(1000);
    expect(text.split('\n').length).toBe(3);
  });

  it('keeps line breaks out of the area and links lines', () => {
    const text = buildAbout({ area: 'Bha\ndohi', links: 'x\r\ny', about: '' })!;
    expect(text).toBe('Area: Bha dohi\nLinks: x y');
  });

  it('recognises PDFs and pictures by their first bytes, nothing else', () => {
    expect(sniffProofType(new TextEncoder().encode('%PDF-1.7 ....'))).toBe('pdf');
    expect(sniffProofType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('jpeg');
    expect(sniffProofType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0))).toBe('png');
    expect(sniffProofType(new TextEncoder().encode('<html><script>'))).toBeNull();
    expect(sniffProofType(new TextEncoder().encode('MZ executable'))).toBeNull();
  });

  it('turns database errors into a few cases', () => {
    expect(mapSubmitError('invalid phone')).toBe('phone');
    expect(mapSubmitError('invalid id number')).toBe('id_number');
    expect(mapSubmitError('selfie code expired')).toBe('selfie_expired');
    expect(mapSubmitError('file missing')).toBe('files');
    expect(mapSubmitError('consent required')).toBe('consent');
    expect(mapSubmitError('already submitted')).toBe('already');
    expect(mapSubmitError('not allowed')).toBe('not_allowed');
    expect(mapSubmitError('something else')).toBe('failed');
    expect(mapSubmitError(undefined)).toBe('failed');
  });
});
