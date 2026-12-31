# NewsGPT — News Sources, Rights & Ingestion Policy

## Source Priority Order
1. **Original reporting** from verified NewsGPT reporters and editors (`staff_profiles`).
2. **Official public notices** from district administration, state departments, and municipal bodies (after confirming each site's redistribution rules).
3. **Authorized local publishers & opted-in RSS/Atom/JSON feeds** with recorded license/excerpt/image permissions in `news_sources`.
4. **GDELT discovery** as a supplemental metadata/discovery signal only.
5. **Google News RSS** only where acceptable use and redistribution rules are confirmed by the owner.

## Rights Guardrails Enforced in Database & Server
- `auto_publish = true` is rejected by `admin_upsert_news_source` unless `trust_state` is `verified` or `approved`.
- `image_allowed` defaults to `false`; show neutral editorial placeholder unless image license is verified.
- `excerpt_allowed` governs whether authorized snippets are stored; headline-only items display *"Headline only — read original source"*.
- No scraping of paywalls, private feeds, or protected article bodies.
- SSRF protections in `src/server/feed-safety.mjs` block `localhost`, RFC1918 private IPs, IPv6 loopback/link-local, and cloud metadata (`169.254.169.254`).
- XML guard rejects `<!DOCTYPE>` and `<!ENTITY>` expansion payloads and caps body size at 2 MB.

## Deduplication & Clustering
- `canonicalizeArticleUrl` strips tracking params (`utm_*`, `fbclid`, `gclid`, `ref`, `mc_*`) while retaining meaningful query params (`id`, `v`).
- `clusterStories` groups multi-source coverage within a 48h window when Hindi/English normalized headline overlap is ≥ 3 shared tokens and ≥ 45% of the shorter title.
