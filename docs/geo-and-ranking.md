# NewsGPT — Geo Registry & Local-First Ranking

## Canonical Hierarchy (`src/app/core/data/geo-areas.ts`, v`2026.12.1-in-core`)
- `country` (`in`) → `state` (`in-up`, `in-mh`, `in-dl`, `in-tn`, …) → `district` (`in-up-bhadohi`, `in-up-varanasi`, …) → verified child `locality` (`in-up-bhadohi-gyanpur`).
- Hindi Devanagari normalization (`normalizeGeoText`) handles nukta, chandrabindu/anusvara, half nasals, punctuation, and district suffixes (`जिला`, `जनपद`, `District`).

## Evidence Rules (No Location Spoofing)
1. **Editorial / reporter metadata** (`evidenceType: 'editorial'`, confidence `0.98`) takes highest trust.
2. **Canonical alias match** inside headline/summary (`evidenceType: 'alias_match'`, confidence `0.84`–`0.88`).
3. **Verified nearby district** (`evidenceType: 'nearby_match'`, confidence `0.78`).
4. **Same state** (`evidenceType: 'state_match'`, confidence `0.72`).
5. **Unmatched or other-city story** (e.g., Mumbai returned for a Bhadohi search) is explicitly labeled with its real city or *"Broader coverage"* (`unverified`), never relabeled as the reader's district.

## Deterministic Ranking (`NewsService.rankAndFilterByScope`)
- **Latest mode:** `publishedAt DESC`, tie-broken by `id DESC`.
- **Ranked mode:** `breaking (+30) + geoScope (+40 local / +22 nearby / +12 state) + evidence (+15 editorial / +8 alias) + freshness (up to +24 over 48h) + preferredTopic (+6)`, tie-broken by `publishedAt DESC, id DESC`.
- Zero random shuffling.
