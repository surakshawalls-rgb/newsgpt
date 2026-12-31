import type { Language } from '../services/language.service';

export type StoryNewsType = 'regular' | 'breaking' | 'trending';

export interface TimedTextSegment {
  time: string;
  seconds: number;
  dur: number;
  text: string;
}

export interface ConsistencyResult {
  score: number;
  ok: boolean;
  warnings: string[];
}

export interface DetectedStoryCandidate {
  id: string;
  index: number;
  headline: string;
  shortDescription: string;
  detailedDescription: string;
  body: string;
  sourceText: string;
  category: string;
  locations: string[];
  keywords: string[];
  newsType: StoryNewsType;
  consistency: ConsistencyResult;
  startSec: number | null;
  endSec: number | null;
  timeLabel: string;
  sentenceCount: number;
}

const BOILERPLATE_PATTERNS: readonly RegExp[] = [
  /आप\s*सभी\s*का\s*(बहुत[- ]*बहुत\s*)?स्वागत/iu,
  /एक\s*बार\s*फिर.*स्वागत/iu,
  /(सुप्रभात|आदाब|नमस्कार|नमस्ते|गुड\s*मॉर्निंग|प्रणाम)[।,.\s!]/iu,
  /^(सुप्रभात|आदाब|नमस्कार|नमस्ते|प्रणाम)$/iu,
  /आप\s*देख\s*रहे\s*हैं/iu,
  /लेकर\s*हाजिर\s*हूं/iu,
  /खबरों\s*में\s*क्या\s*कुछ\s*है/iu,
  /छोटी[- ]*बड़ी\s*फटाफट\s*खबर/iu,
  /देखिए\s*(इस|यह|ये)\s*(बड़ी\s*)?खबर\s*के\s*साथ/iu,
  /(वेब\s*टीवी|न्यूज़\s*चैनल|चैनल\s*को\s*सब्सक्राइब|बेल\s*आइकन|लाइक\s*(और|व)\s*शेयर|कमेंट\s*करके)/iu,
  /(बने\s*रहिए\s*हमारे\s*साथ|देखते\s*रहिए|धन्यवाद\s*(मिलते|आपका)|फिर\s*मिलेंगे)/iu,
  /(welcome\s+to|good\s+morning|thanks\s+for\s+watching|you\s+are\s+watching|stay\s+tuned|don'?t\s+forget\s+to\s+subscribe|like\s+and\s+share|hit\s+the\s+bell|follow\s+us\s+on)/iu,
  /\[(music|संगीत|applause|तालियाँ|laughter|हंसी|gasps?|sighs?|silence)\]/iu,
];

const TRANSITION_CUE_RE =
  /^(?:अब\s*|वहीं\s*|उधर\s*)?(अगली\s*खबर|दूसरी\s*खबर|तीसरी\s*खबर|चौथी\s*खबर|एक\s*और\s*खबर|बढ़ते\s*हैं\s*(?:आगे|अगली)|रुख\s*करते\s*हैं|बात\s*करते\s*हैं|वहीं\s*दूसरी\s*ओर|इस\s*बीच|अब\s*खबर|पहली\s*खबर|आखिरी\s*खबर|next\s+story|moving\s+on|meanwhile|in\s+other\s+news|another\s+update|turning\s+now\s+to|finally\s*,)/iu;

const EVENT_VERB_RE =
  /(ताला\s*टूटा|ताले\s*भी?\s*टूटे|चोरी|चोरों|सामान\s*पार|लूट|डकैती|आग\s*लग|जलकर\s*खाक|हादस|दुर्घटना|गिरफ्तार|मौत|निधन|घायल|बरामद|घोषणा|उद्घाटन|हड़ताल|प्रदर्शन|अभियान|कार्रवाई|जांच|शिलान्यास|डायवर्जन|रैली|शॉर्ट\s*सर्किट|शिविर|theft|robbery|burglary|stolen|fire|accident|crash|arrested|died|killed|injured|seized|launched|announced|inaugurated|protest|strike|raid|diversion|rally|camp|warning|alert)/giu;

const BREAKING_SIGNAL_RE =
  /(ब्रेकिंग|तत्काल|आपातकालीन|आपदा|अग्निकांड|भीषण\s*आग|बड़ा\s*हादसा|धारा\s*144|कर्फ्यू|breaking|emergency|evacuat|curfew|major\s+fire|fatal)/iu;

const KNOWN_LOCATIONS: readonly { canonical: string; aliases: readonly string[] }[] = [
  { canonical: 'भदोही', aliases: ['भदोही', 'bhadohi', 'संत रविदास नगर', 'sant ravidas nagar'] },
  { canonical: 'दुर्गागंज', aliases: ['दुर्गागंज', 'durgaganj', 'भानीपुर', 'bhanipur'] },
  { canonical: 'गोपीगंज', aliases: ['गोपीगंज', 'gopiganj', 'गोपुर', 'gopur'] },
  { canonical: 'ज्ञानपुर', aliases: ['ज्ञानपुर', 'gyanpur'] },
  { canonical: 'सुरियावां', aliases: ['सुरियावां', 'suriyawan', 'suriyawa'] },
  { canonical: 'औराई', aliases: ['औराई', 'aurai'] },
  { canonical: 'वाराणसी', aliases: ['वाराणसी', 'बनारस', 'काशी', 'varanasi', 'banaras', 'kashi'] },
  { canonical: 'प्रयागराज', aliases: ['प्रयागराज', 'इलाहाबाद', 'prayagraj', 'allahabad'] },
  { canonical: 'लखनऊ', aliases: ['लखनऊ', 'lucknow'] },
  { canonical: 'मिर्ज़ापुर', aliases: ['मिर्ज़ापुर', 'मिर्जापुर', 'mirzapur'] },
  { canonical: 'जौनपुर', aliases: ['जौनपुर', 'jaunpur'] },
  { canonical: 'कानपुर', aliases: ['कानपुर', 'kanpur'] },
  { canonical: 'आगरा', aliases: ['आगरा', 'agra'] },
  { canonical: 'नोएडा', aliases: ['नोएडा', 'noida'] },
  { canonical: 'दिल्ली', aliases: ['दिल्ली', 'नई दिल्ली', 'delhi', 'new delhi'] },
  { canonical: 'मुंबई', aliases: ['मुंबई', 'mumbai'] },
];

const TOPIC_LEXICON: Readonly<Record<string, readonly string[]>> = {
  crime: ['चोर', 'चोरी', 'ताला', 'लूट', 'डकैती', 'गिरफ्तार', 'पुलिस', 'मुकदमा', 'अपराध', 'धोखाधड़ी', 'theft', 'burglary', 'robbery', 'police', 'arrested', 'stolen', 'crime'],
  accident: ['आग', 'दमकल', 'हादसा', 'दुर्घटना', 'टक्कर', 'जलकर', 'शॉर्ट', 'सर्किट', 'घायल', 'मौत', 'fire', 'accident', 'crash', 'injured', 'died', 'blaze'],
  politics: ['रैली', 'मुख्यमंत्री', 'उपमुख्यमंत्री', 'मंत्री', 'भाजपा', 'सपा', 'कांग्रेस', 'चुनाव', 'बैठक', 'वीवीआईपी', 'rally', 'minister', 'election', 'party', 'cm'],
  traffic: ['डायवर्जन', 'रूट', 'जाम', 'सड़क', 'रेलवे', 'ट्रेन', 'स्टेशन', 'वाहन', 'यातायात', 'diversion', 'traffic', 'road', 'highway', 'railway', 'train'],
  health: ['अस्पताल', 'स्वास्थ्य', 'डॉक्टर', 'शिविर', 'टीका', 'बीमारी', 'दवा', 'मरीज', 'hospital', 'health', 'doctor', 'camp', 'vaccine', 'medicine'],
  education: ['स्कूल', 'कॉलेज', 'परीक्षा', 'छात्र', 'शिक्षक', 'विश्वविद्यालय', 'school', 'college', 'exam', 'student', 'teacher', 'university'],
  jobs: ['भर्ती', 'नौकरी', 'रोजगार', 'वेकेंसी', 'आवेदन', 'recruitment', 'job', 'vacancy', 'hiring'],
  agriculture: ['किसान', 'फसल', 'धान', 'गेहूं', 'मंडी', 'उर्वरक', 'farmer', 'crop', 'agriculture', 'mandi'],
};

const STOP_WORDS = new Set([
  'है', 'हैं', 'था', 'थे', 'थी', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'ने', 'और', 'या', 'कि', 'जो',
  'यह', 'ये', 'वह', 'वे', 'इस', 'उस', 'भी', 'ही', 'तो', 'कर', 'किया', 'गया', 'गई', 'गए', 'हुआ', 'हुई',
  'हुए', 'हो', 'रहा', 'रही', 'रहे', 'रहेगा', 'एक', 'दो', 'अपने', 'साथ', 'बाद', 'लिए', 'दिया', 'दिए',
  'तक', 'द्वारा', 'होने', 'कहा', 'बताया', 'गया', 'वाले', 'वाली', 'वाला', 'जा', 'जाए', 'जाएंगे',
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'was', 'were', 'be',
  'with', 'at', 'by', 'from', 'as', 'that', 'this', 'it', 'they', 'he', 'she', 'has', 'have', 'had',
  'will', 'would', 'after', 'before', 'about', 'into', 'over', 'said', 'news', 'today',
]);

export function splitCleanSentences(rawText: string): string[] {
  return rawText
    .normalize('NFC')
    .replace(/\r/g, '\n')
    .split(/\n+|(?<=[।.?!])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 12);
}

export function isBoilerplateSentence(sentence: string): boolean {
  const cleaned = sentence.trim();
  if (!cleaned) return true;
  if (cleaned.length < 14) return true;
  return BOILERPLATE_PATTERNS.some((re) => re.test(cleaned));
}

export function stripLeadingTransitionCue(sentence: string): string {
  return sentence.replace(TRANSITION_CUE_RE, '').replace(/^[,:;\-\s]+/, '').trim();
}

export function extractTokens(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function extractLocations(text: string): string[] {
  const lower = text.normalize('NFC').toLowerCase();
  const found: string[] = [];
  for (const loc of KNOWN_LOCATIONS) {
    if (loc.aliases.some((alias) => lower.includes(alias.toLowerCase()))) {
      found.push(loc.canonical);
    }
  }
  return found;
}

export function detectTopicKey(text: string): string {
  const tokens = extractTokens(text);
  let best = 'general';
  let bestCount = 0;
  for (const [topic, words] of Object.entries(TOPIC_LEXICON)) {
    const set = new Set(words);
    const hits = tokens.filter((t) => set.has(t) || words.some((w) => w.length >= 3 && t.includes(w))).length;
    if (hits > bestCount) {
      bestCount = hits;
      best = topic;
    }
  }
  return best;
}

export function mapTopicToFeedCategory(topic: string): string {
  switch (topic) {
    case 'health':
      return 'health';
    case 'education':
      return 'education';
    case 'jobs':
      return 'jobs';
    case 'agriculture':
      return 'agriculture';
    case 'politics':
      return 'politics';
    default:
      return 'local-news';
  }
}

export function extractTopKeywords(text: string, limit = 6): string[] {
  const freq = new Map<string, number>();
  for (const token of extractTokens(text)) {
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([t]) => t);
}

export function sentenceSimilarity(a: string, b: string): number {
  const setA = new Set(extractTokens(a));
  const setB = new Set(extractTokens(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared++;
  }
  return shared / Math.min(setA.size, setB.size);
}

function scoreEventSalience(sentence: string): number {
  let score = 0;
  const events = sentence.match(EVENT_VERB_RE);
  const locs = extractLocations(sentence);
  if (events) score += Math.min(events.length, 3) * 8;
  // A true newsroom lead answers BOTH What (event) AND Where (location)!
  if (events && locs.length > 0) score += 10;
  else if (locs.length > 0) score += 2;
  if (/\d/.test(sentence)) score += events ? 3 : 1;
  if (/(तैनात\s+है|रहते\s+हैं|बना\s+रखा\s+है|चले\s+गए\s+थे|lives?\s+in|was\s+sleeping)/iu.test(sentence) && !events) {
    score -= 6;
  }
  return score;
}

function normalizePunctuation(text: string, lang: Language): string {
  const cleaned = text.replace(/\s+/g, ' ').replace(/[।.]{2,}/g, lang === 'hi' ? '।' : '.').trim();
  if (!cleaned) return '';
  return /[।.?!…]$/.test(cleaned) ? cleaned : `${cleaned}${lang === 'hi' ? '।' : '.'}`;
}

function shortenClean(text: string, maxLen: number): string {
  const cleaned = text.replace(/\s+/g, ' ').replace(/[।.]+$/, '').trim();
  if (cleaned.length <= maxLen) return cleaned;
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.55 ? cut.slice(0, lastSpace) : cut).trim();
}

function extractNumbers(text: string): string[] {
  return [...text.matchAll(/\d+(?:[.,:]\d+)*/g)].map((m) => m[0]);
}

/**
 * Validates that a generated headline strictly represents its description:
 * - Sufficient content-word overlap
 * - No boilerplate leakage inside the description
 * - No conflicting location introduced in the headline
 * - No unsupported numeric figures in the headline
 */
export function validateHeadlineDescriptionConsistency(
  headline: string,
  description: string,
): ConsistencyResult {
  const warnings: string[] = [];
  const headTokens = new Set(extractTokens(headline));
  const descTokens = new Set(extractTokens(description));

  let overlap = 0;
  if (headTokens.size > 0 && descTokens.size > 0) {
    let matched = 0;
    for (const t of headTokens) {
      if (descTokens.has(t)) matched++;
    }
    overlap = matched / headTokens.size;
  }

  let score = Math.round(overlap * 80);

  if (overlap < 0.45 && headTokens.size >= 2) {
    warnings.push('Headline words do not strongly match the story description.');
  }

  // Conflicting / unsupported locations in headline
  const headLocs = extractLocations(headline);
  const descLocs = extractLocations(description);
  const unsupportedLocs = headLocs.filter((loc) => !descLocs.includes(loc));
  if (unsupportedLocs.length > 0) {
    warnings.push(`Headline mentions location not found in description: ${unsupportedLocs.join(', ')}.`);
    score -= 25;
  } else if (headLocs.length > 0 || descLocs.length > 0) {
    score += 10;
  }

  // Unsupported numbers in headline
  const descNums = new Set(extractNumbers(description));
  const unsupportedNums = extractNumbers(headline).filter((n) => !descNums.has(n));
  if (unsupportedNums.length > 0) {
    warnings.push(`Headline contains number(s) missing from description: ${unsupportedNums.join(', ')}.`);
    score -= 20;
  } else {
    score += 10;
  }

  // Boilerplate leakage in description
  if (BOILERPLATE_PATTERNS.some((re) => re.test(description))) {
    warnings.push('Description still contains anchor greeting or channel promotional text.');
    score -= 30;
  }

  const bounded = Math.max(0, Math.min(100, score));
  return {
    score: bounded,
    ok: warnings.length === 0 && bounded >= 55,
    warnings,
  };
}

function buildStoryFromSentences(
  sentences: string[],
  options: {
    index: number;
    language: Language;
    area?: string;
    sourceLabel?: string;
    startSec: number | null;
    endSec: number | null;
    style?: StoryNewsType;
  },
): DetectedStoryCandidate {
  const lang = options.language;
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const s of sentences) {
    const key = s.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key) || isBoilerplateSentence(s)) continue;
    seen.add(key);
    unique.push(s);
  }

  // 1) BUILD DESCRIPTION FIRST (lead event sentence + remaining unique coherent sentences)
  const ranked = unique
    .map((text, idx) => ({ text, idx, score: scoreEventSalience(text) }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx);
  const lead = ranked[0]?.text ?? unique[0] ?? '';
  const others = unique.filter((s) => s !== lead);

  const shortWords = [lead, others[0] ?? ''].filter(Boolean).join(' ').split(/\s+/).filter(Boolean);
  const shortDescription = normalizePunctuation(shortWords.slice(0, 60).join(' '), lang);
  const detailedDescription = others.map((s) => normalizePunctuation(s, lang)).join(' ').trim();

  const locs = extractLocations([lead, ...others].join(' '));
  const preferredArea = (options.area ?? '').trim();
  const displayLoc = locs[0] ?? preferredArea;

  const bodyParts: string[] = [];
  const leadWithLoc =
    displayLoc && !lead.toLowerCase().includes(displayLoc.toLowerCase()) && locs.includes(displayLoc)
      ? `${displayLoc}: ${normalizePunctuation(lead, lang)}`
      : normalizePunctuation(lead, lang);
  bodyParts.push(leadWithLoc);

  if (options.style === 'breaking' || options.style === 'trending') {
    if (others.length > 0) {
      const bullets = others
        .slice(0, 4)
        .map((s) => `• ${normalizePunctuation(shortenClean(s, 140), lang)}`)
        .join('\n');
      bodyParts.push(
        lang === 'hi'
          ? `${options.style === 'breaking' ? 'ताज़ा मुख्य बिंदु:' : 'खास बातें:'}\n${bullets}`
          : `${options.style === 'breaking' ? 'Key updates:' : 'Highlights:'}\n${bullets}`,
      );
    }
  } else if (detailedDescription) {
    bodyParts.push(detailedDescription);
  }

  if (options.sourceLabel) {
    bodyParts.push(
      lang === 'hi'
        ? `स्रोत / संदर्भ: ${options.sourceLabel}`
        : `Source / reference: ${options.sourceLabel}`,
    );
  }

  const body = bodyParts.join('\n\n').trim();
  const fullDescForValidation = [lead, ...others].join(' ');

  // 2) DERIVE HEADLINE STRICTLY FROM THE VERIFIED DESCRIPTION FACTS
  const rawHeadlineBase = shortenClean(lead, 92);
  const headline = rawHeadlineBase || shortenClean(fullDescForValidation, 72);

  // 3) VALIDATE HEADLINE ↔ DESCRIPTION CONSISTENCY
  const consistency = validateHeadlineDescriptionConsistency(headline, fullDescForValidation);

  const topic = detectTopicKey(fullDescForValidation);
  const category = mapTopicToFeedCategory(topic);
  const keywords = extractTopKeywords(fullDescForValidation, 6);
  const newsType: StoryNewsType =
    options.style ?? (BREAKING_SIGNAL_RE.test(fullDescForValidation) ? 'breaking' : 'regular');

  const formatTs = (sec: number): string => {
    const m = Math.floor(Math.max(0, sec) / 60);
    const r = Math.floor(Math.max(0, sec) % 60);
    return `${m}:${String(r).padStart(2, '0')}`;
  };
  const timeLabel =
    options.startSec !== null && options.endSec !== null
      ? `${formatTs(options.startSec)} – ${formatTs(options.endSec)}`
      : '';

  return {
    id: `story-${options.index}-${options.startSec ?? 0}`,
    index: options.index,
    headline,
    shortDescription,
    detailedDescription,
    body,
    sourceText: unique.join(' '),
    category,
    locations: locs,
    keywords,
    newsType,
    consistency,
    startSec: options.startSec,
    endSec: options.endSec,
    timeLabel,
    sentenceCount: unique.length,
  };
}

/**
 * Intelligently segments a raw or timed news transcript into independent,
 * topically coherent story candidates — removing anchor intros, greetings,
 * promos, and splitting on transition cues, topic shifts, and location shifts.
 */
export function segmentTranscriptIntoStories(
  rawText: string,
  options: {
    language: Language;
    area?: string;
    sourceLabel?: string;
    timedSegments?: TimedTextSegment[];
    style?: StoryNewsType;
  },
): DetectedStoryCandidate[] {
  const sentences = splitCleanSentences(rawText);
  const cleanItems: { text: string; cue: boolean; topic: string; locs: string[] }[] = [];

  for (const rawSentence of sentences) {
    if (isBoilerplateSentence(rawSentence)) continue;
    const cue = TRANSITION_CUE_RE.test(rawSentence);
    const text = stripLeadingTransitionCue(rawSentence);
    if (!text || isBoilerplateSentence(text)) continue;
    cleanItems.push({
      text,
      cue,
      topic: detectTopicKey(text),
      locs: extractLocations(text),
    });
  }

  if (cleanItems.length === 0) return [];

  const clusters: (typeof cleanItems)[] = [];
  let current: typeof cleanItems = [cleanItems[0]];

  for (let i = 1; i < cleanItems.length; i++) {
    const item = cleanItems[i];
    const clusterTopic = detectTopicKey(current.map((c) => c.text).join(' '));
    const clusterLocs = extractLocations(current.map((c) => c.text).join(' '));
    const lastText = current[current.length - 1].text;

    const topicChanged =
      item.topic !== 'general' && clusterTopic !== 'general' && item.topic !== clusterTopic;
    const locationChanged =
      item.locs.length > 0 &&
      clusterLocs.length > 0 &&
      !item.locs.some((l) => clusterLocs.includes(l)) &&
      // Ignore parent district "भदोही" overlapping with sub-towns like Durgaganj/Gopiganj
      !item.locs.includes('भदोही');
    const sim = sentenceSimilarity(lastText, item.text);
    const hasDanglingPronoun = /^(वह|वे|उसने|उन्होंने|उसी|इसके|he|she|they)\s+/iu.test(item.text);
    const strongSplit =
      item.cue ||
      (!hasDanglingPronoun && topicChanged && current.length >= 2) ||
      (!hasDanglingPronoun && locationChanged && current.length >= 2 && sim < 0.25) ||
      (!hasDanglingPronoun && current.length >= 5 && topicChanged);

    if (strongSplit) {
      clusters.push(current);
      current = [item];
    } else {
      current.push(item);
    }
  }
  clusters.push(current);

  // Map approximate timestamps from timedSegments when provided
  const timed = options.timedSegments ?? [];
  const findTimestamp = (snippet: string): number | null => {
    if (timed.length === 0) return null;
    const probe = extractTokens(snippet).slice(0, 3);
    if (probe.length === 0) return null;
    const match = timed.find((seg) => {
      const lower = seg.text.toLowerCase();
      return probe.filter((p) => lower.includes(p)).length >= Math.min(2, probe.length);
    });
    return match ? Math.floor(match.seconds) : null;
  };

  const candidates = clusters.map((cluster, idx) => {
    const startSec = findTimestamp(cluster[0].text);
    const lastSec = findTimestamp(cluster[cluster.length - 1].text);
    const endSec = lastSec !== null && startSec !== null ? Math.max(startSec + 10, lastSec + 10) : startSec;
    return buildStoryFromSentences(
      cluster.map((c) => c.text),
      {
        index: idx,
        language: options.language,
        area: options.area,
        sourceLabel: options.sourceLabel,
        startSec,
        endSec,
        style: options.style,
      },
    );
  });

  // Prioritize stories matching preferred locality when present (without inventing location!)
  const pref = (options.area ?? '').trim().toLowerCase();
  if (pref) {
    return [...candidates].sort((a, b) => {
      const aMatch = a.locations.some((l) => l.toLowerCase() === pref) ? 1 : 0;
      const bMatch = b.locations.some((l) => l.toLowerCase() === pref) ? 1 : 0;
      return bMatch - aMatch || a.index - b.index;
    });
  }
  return candidates;
}

/**
 * Generates ONE clean, consistent draft from an isolated story text:
 * strips boilerplate, builds description FIRST, derives headline from it,
 * and returns a consistency validation result.
 */
export function buildConsistentSingleDraft(
  rawText: string,
  options: {
    language: Language;
    area?: string;
    sourceLabel?: string;
    style?: StoryNewsType;
  },
): DetectedStoryCandidate | null {
  const candidates = segmentTranscriptIntoStories(rawText, options);
  if (candidates.length === 0) return null;
  // Pick the strongest coherent story (prefer stories containing real event keywords + higher salience)
  return [...candidates].sort((a, b) => {
    const aHasEvent = EVENT_VERB_RE.test(a.sourceText) ? 1 : 0;
    EVENT_VERB_RE.lastIndex = 0;
    const bHasEvent = EVENT_VERB_RE.test(b.sourceText) ? 1 : 0;
    EVENT_VERB_RE.lastIndex = 0;
    return (
      bHasEvent - aHasEvent ||
      b.sentenceCount * 2 + b.consistency.score - (a.sentenceCount * 2 + a.consistency.score)
    );
  })[0];
}
