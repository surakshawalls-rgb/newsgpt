import { describe, expect, it } from 'vitest';
import {
  buildConsistentSingleDraft,
  isBoilerplateSentence,
  segmentTranscriptIntoStories,
  validateHeadlineDescriptionConsistency,
} from './story-segmenter';

describe('story-segmenter', () => {
  it('filters Hindi and English anchor greetings, intros, and promos accurately', () => {
    expect(
      isBoilerplateSentence('एक बार फिर भदोही जिले के सत्यम न्यूज़ वेब टीवी की खबरों में आप सभी का बहुत-बहुत स्वागत है।'),
    ).toBe(true);
    expect(isBoilerplateSentence('सुप्रभात, आदाब, नमस्कार।')).toBe(true);
    expect(
      isBoilerplateSentence('आप देख रहे हैं सत्यम न्यूज़ वेब टीवी और भदोही जिले के हर इलाके की छोटी बड़ी फटाफट खबरों को लेकर हाजिर हूं मैं नसीर कुरैशी।'),
    ).toBe(true);
    expect(isBoilerplateSentence('आज गुरुवार की खबरों में क्या कुछ है?')).toBe(true);
    expect(isBoilerplateSentence('देखिए इस बड़ी खबर के साथ।')).toBe(true);
    expect(isBoilerplateSentence('Welcome to our morning bulletin, subscribe and hit the bell icon.')).toBe(true);

    // Real news facts must NEVER be marked boilerplate!
    expect(
      isBoilerplateSentence('दुर्गागंज के भानीपुर गांव में चोरों ने बंद मकान को निशाना बनाकर लाखों रुपए का सामान पार कर दिया है।'),
    ).toBe(false);
  });

  it('segments the exact multi-story Hindi bulletin into isolated stories with zero greeting leakage', () => {
    const transcript = [
      'एक बार फिर भदोही जिले के सत्यम न्यूज़ वेब टीवी की खबरों में आप सभी का बहुत-बहुत स्वागत है।',
      'सुप्रभात, आदाब, नमस्कार।',
      'आप देख रहे हैं सत्यम न्यूज़ वेब टीवी और भदोही जिले के हर इलाके की छोटी बड़ी फटाफट खबरों को लेकर हाजिर हूं मैं नसीर कुरैशी।',
      'आज गुरुवार की खबरों में क्या कुछ है?',
      'देखिए इस बड़ी खबर के साथ।',
      'दुर्गागंज के भानीपुर गांव में चोरों ने बंद मकान को निशाना बनाकर लाखों रुपए का सामान पार कर दिया है।',
      'पुलिस ने मौके पर पहुंचकर चोरी के मामले की जांच शुरू कर दी है।',
      'अगली खबर गोपीगंज से है जहां कपड़े के गोदाम में देर रात आग लग गई।',
      'शॉर्ट सर्किट से आग लगने की आशंका जताई जा रही है।',
      'वहीं दूसरी ओर ज्ञानपुर में जन आशीर्वाद रैली के चलते गुरुवार को रूट डायवर्जन लागू रहेगा।',
      'यातायात पुलिस के मुताबिक भारी वाहनों को अन्य मार्गों से भेजा जाएगा।',
    ].join(' ');

    const stories = segmentTranscriptIntoStories(transcript, {
      language: 'hi',
      area: 'भदोही',
      sourceLabel: 'SATYAM NEWS WEB TV',
    });

    expect(stories.length).toBe(3);

    // Zero greeting leakage anywhere!
    for (const s of stories) {
      expect(s.headline).not.toContain('स्वागत');
      expect(s.body).not.toContain('स्वागत');
      expect(s.body).not.toContain('नसीर कुरैशी');
      expect(s.body).not.toContain('फटाफट खबरों');
      expect(s.consistency.ok).toBe(true);
    }

    // Story 1: Durgaganj burglary
    expect(stories[0].headline).toContain('दुर्गागंज');
    expect(stories[0].body).toContain('पुलिस');
    expect(stories[0].body).not.toContain('कपड़े के गोदाम');
    expect(stories[0].category).toBe('local-news');

    // Story 2: Gopiganj fire
    expect(stories[1].headline).toContain('गोपीगंज');
    expect(stories[1].body).toContain('शॉर्ट सर्किट');
    expect(stories[1].body).not.toContain('भानीपुर');

    // Story 3: Gyanpur rally / traffic diversion
    expect(stories[2].headline).toContain('ज्ञानपुर');
    expect(stories[2].body).toContain('रूट डायवर्जन');
    expect(stories[2].body).not.toContain('कपड़े के गोदाम');
  });

  it('builds description first and catches headline-description mismatch, conflicting locations, and unsupported numbers', () => {
    const mismatch = validateHeadlineDescriptionConsistency(
      'लखनऊ में 500 करोड़ की मेट्रो परियोजना शुरू',
      'गोपीगंज में कपड़े के गोदाम में शॉर्ट सर्किट से आग लग गई।',
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.warnings.length).toBeGreaterThanOrEqual(2);

    const leak = validateHeadlineDescriptionConsistency(
      'दुर्गागंज में चोरी की वारदात',
      'दुर्गागंज में बंद मकान से चोरी। सुप्रभात, आदाब, नमस्कार।',
    );
    expect(leak.ok).toBe(false);
    expect(leak.warnings.join(' ')).toMatch(/greeting|promotional/i);

    const single = buildConsistentSingleDraft(
      'आप सभी का स्वागत है। दुर्गागंज के भानीपुर गांव में चोरों ने बंद मकान का ताला तोड़कर सामान चोरी कर लिया। पुलिस जांच कर रही है।',
      { language: 'hi', area: 'भदोही' },
    );
    expect(single).not.toBeNull();
    expect(single!.body).not.toContain('स्वागत');
    expect(single!.consistency.ok).toBe(true);
  });
});
