import { describe, expect, it } from 'vitest';
import { buildLocalTopicName, isWithinQuietHours } from './push-notification.service';

describe('PushNotificationService helpers', () => {
  it('builds sanitized Firebase-safe local district topic names', () => {
    expect(buildLocalTopicName('in-up-bhadohi', 'hi')).toBe('local_in-up-bhadohi_hi');
    expect(buildLocalTopicName('IN / UP Bhadohi!!', 'en')).toBe('local_in_up_bhadohi_en');
    expect(buildLocalTopicName('', 'hi')).toBeNull();
    expect(buildLocalTopicName(null, 'en')).toBeNull();
  });

  it('evaluates overnight and daytime quiet-hour windows accurately', () => {
    const lateNight = new Date('2026-12-31T23:30:00');
    const earlyMorning = new Date('2026-12-31T06:15:00');
    const midday = new Date('2026-12-31T13:00:00');

    expect(isWithinQuietHours(lateNight, '22:00', '07:00')).toBe(true);
    expect(isWithinQuietHours(earlyMorning, '22:00', '07:00')).toBe(true);
    expect(isWithinQuietHours(midday, '22:00', '07:00')).toBe(false);

    expect(isWithinQuietHours(midday, '12:00', '14:00')).toBe(true);
    expect(isWithinQuietHours(lateNight, '12:00', '14:00')).toBe(false);
    expect(isWithinQuietHours(midday, 'bad', '07:00')).toBe(false);
  });
});
