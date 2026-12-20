import { STORY_TOPIC_KEYS, isEditable, statusLabel, topicLabel } from './story.models';

describe('story models', () => {
  it('lets reporters pick real topics only, never the "all" filter', () => {
    expect(STORY_TOPIC_KEYS).toContain('local-news');
    expect(STORY_TOPIC_KEYS).not.toContain('all' as never);
  });

  it('names topics in both languages and keeps unknown keys readable', () => {
    expect(topicLabel('local-news', 'hi')).toBe('स्थानीय समाचार');
    expect(topicLabel('local-news', 'en')).toBe('Local news');
    expect(topicLabel('something-else', 'en')).toBe('something-else');
  });

  it('allows editing only drafts and rejected stories', () => {
    expect(isEditable('draft')).toBe(true);
    expect(isEditable('rejected')).toBe(true);
    expect(isEditable('pending_review')).toBe(false);
    expect(isEditable('published')).toBe(false);
  });

  it('labels statuses', () => {
    expect(statusLabel('pending_review', 'en')).toBe('In review');
    expect(statusLabel('published', 'hi')).toBe('प्रकाशित');
  });
});
