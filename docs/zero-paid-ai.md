# NewsGPT — Zero-Paid-AI Architecture

NewsGPT guarantees that **no paid AI API, paid translation API, paid embedding API, or billing-enabled trial** is required for any core feature.

## What Runs Locally (100% Free, Deterministic TypeScript)
- **Daily Briefing (`NewsAiService.generateDailyBriefing`):** Aggregates top distinct cached/fetched stories, counts breaking items, calculates topic distribution, and prepares a TTS script.
- **5W1H Key Facts (`NewsAiService.extract5W1H`):** Rule-based extraction returning `"Not stated"` / `"उल्लेख नहीं"` when a fact is missing — never fabricates details.
- **Headline-Only Honesty:** When an article has no excerpt, `summaryKind` is `'headline_only'` and the UI explicitly directs the reader to the original publisher.
- **Search Synthesis (`answerQuestion`):** Keyword-ranked search over IndexedDB/Supabase with source attribution chips and no hallucinated filler.
- **Related Stories (`findRelatedStories`):** Normalized Hindi/English token overlap (Jaccard similarity).
- **Audio Reader (`NewsReaderService`):** OS/browser native text-to-speech (`@capacitor-community/text-to-speech`).
- **Newsroom OCR (`NewsStudioService`):** Lazy-loaded `tesseract.js` used **only** inside staff portals (`/admin/publish`, `/reporter/publish`). Zero OCR payload enters the reader bundle.

## Optional Device-Native Enhancements
- Chrome built-in `Summarizer` API is feature-detected passively when already available on supported devices — never required, never triggers silent model downloads on mobile WebView.
- No cloud LLM endpoint or paid API key exists in the client or APK bundle.
