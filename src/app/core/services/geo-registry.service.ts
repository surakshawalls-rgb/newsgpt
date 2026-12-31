import { Injectable } from '@angular/core';
import { GEO_AREAS, GEO_DATASET_VERSION, GeoArea } from '../data/geo-areas';
import type { Language } from './language.service';

export type FeedScope = 'local' | 'nearby' | 'state' | 'india' | 'world';
export type GeoEvidenceType = 'editorial' | 'metadata' | 'alias_match' | 'nearby_match' | 'state_match' | 'unverified';

export interface GeoMatchEvidence {
  matchedArea: GeoArea | null;
  scope: FeedScope;
  confidence: number;
  evidenceType: GeoEvidenceType;
  labelHi: string;
  labelEn: string;
}

/**
 * Normalizes Hindi (Devanagari) and English text for reliable alias matching:
 * strips nukta, unifies chandrabindu/anusvara, strips district suffixes, lowercases.
 */
export function normalizeGeoText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\u093C/g, '') // nukta
    .replace(/\u0901/g, '\u0902') // chandrabindu -> anusvara
    .replace(/[ङञणनम]\u094D(?=[क-ह])/g, '\u0902') // half nasals -> anusvara
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+(district|dist\.?|जिला|जनपद)$/iu, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

@Injectable({ providedIn: 'root' })
export class GeoRegistryService {
  readonly version = GEO_DATASET_VERSION;
  readonly allAreas = GEO_AREAS;

  private readonly byId = new Map<string, GeoArea>();
  private readonly aliasIndex: { normalized: string; area: GeoArea }[] = [];

  constructor() {
    for (const area of GEO_AREAS) {
      this.byId.set(area.id, area);
      const allNames = new Set([area.nameEn, area.nameHi, ...area.aliases]);
      for (const name of allNames) {
        const normalized = normalizeGeoText(name);
        if (normalized.length >= 2) {
          this.aliasIndex.push({ normalized, area });
        }
      }
    }
    // Prefer longer/more specific aliases first (e.g. Gyanpur before Bhadohi when exact)
    this.aliasIndex.sort((a, b) => b.normalized.length - a.normalized.length);
  }

  getById(id: string | null | undefined): GeoArea | null {
    if (!id) return null;
    return this.byId.get(id) ?? null;
  }

  getSelectableAreas(): GeoArea[] {
    return GEO_AREAS.filter((a) => a.kind === 'district' || a.kind === 'locality');
  }

  getStates(): GeoArea[] {
    return GEO_AREAS.filter((a) => a.kind === 'state');
  }

  getDistrictsByState(stateId: string): GeoArea[] {
    return GEO_AREAS.filter(
      (a) => a.stateId === stateId && (a.kind === 'district' || a.kind === 'locality'),
    );
  }

  getNearbyAreas(areaId: string): GeoArea[] {
    const area = this.getById(areaId);
    if (!area) return [];
    const ids = new Set<string>(area.nearbyIds);
    // Include parent district's nearby districts for child localities like Gyanpur
    if (area.districtId && area.districtId !== area.id) {
      const parent = this.getById(area.districtId);
      if (parent) {
        ids.add(parent.id);
        for (const n of parent.nearbyIds) ids.add(n);
      }
    }
    ids.delete(area.id);
    return Array.from(ids)
      .map((id) => this.byId.get(id))
      .filter((a): a is GeoArea => Boolean(a));
  }

  /** Instant offline Hindi & English typeahead search over the canonical registry. */
  search(query: string, stateId?: string | null, limit = 15): GeoArea[] {
    const normalized = normalizeGeoText(query);
    const pool = stateId
      ? this.getDistrictsByState(stateId)
      : this.getSelectableAreas();
    if (!normalized) return pool.slice(0, limit);

    const scored: { area: GeoArea; score: number }[] = [];
    for (const area of pool) {
      const candidates = [area.nameEn, area.nameHi, ...area.aliases].map(normalizeGeoText);
      let best = 0;
      for (const c of candidates) {
        if (c === normalized) best = Math.max(best, 100);
        else if (c.startsWith(normalized)) best = Math.max(best, 60);
        else if (c.includes(normalized)) best = Math.max(best, 30);
      }
      if (best > 0) scored.push({ area, score: best });
    }

    return scored
      .sort((a, b) => b.score - a.score || a.area.nameEn.localeCompare(b.area.nameEn))
      .slice(0, limit)
      .map((s) => s.area);
  }

  /** Resolves legacy stored district/state strings (e.g. "Chennai District") into a canonical GeoArea. */
  resolveLegacy(district: string, state?: string): GeoArea | null {
    const normDistrict = normalizeGeoText(district);
    if (!normDistrict) return null;
    const normState = state ? normalizeGeoText(state) : '';

    const exact = this.aliasIndex.filter((e) => e.normalized === normDistrict && (e.area.kind === 'district' || e.area.kind === 'locality'));
    if (exact.length === 1) return exact[0].area;
    if (exact.length > 1 && normState) {
      const scoped = exact.find((e) => {
        const st = this.getById(e.area.stateId);
        return st && (normalizeGeoText(st.nameEn) === normState || normalizeGeoText(st.nameHi) === normState);
      });
      if (scoped) return scoped.area;
    }

    // Contains match fallback for strings like "Varanasi District, UP"
    const partial = this.aliasIndex.find(
      (e) =>
        (e.area.kind === 'district' || e.area.kind === 'locality') &&
        e.normalized.length >= 3 &&
        (normDistrict.includes(e.normalized) || e.normalized.includes(normDistrict)),
    );
    return partial?.area ?? null;
  }

  displayName(area: GeoArea | null, language: Language): string {
    if (!area) return language === 'hi' ? 'भारत' : 'India';
    return language === 'hi' ? area.nameHi : area.nameEn;
  }

  stateName(area: GeoArea | null, language: Language): string {
    const st = area?.stateId ? this.getById(area.stateId) : null;
    if (!st) return '';
    return language === 'hi' ? st.nameHi : st.nameEn;
  }

  /**
   * Builds a narrow, alias-aware search query for a canonical area (used ONLY
   * by server-backed fallback/discovery, never pretending results are verified local).
   */
  buildAreaQuery(area: GeoArea, language: Language): string {
    const state = this.getById(area.stateId);
    if (area.id === 'in-up-bhadohi') {
      return language === 'hi'
        ? 'भदोही OR "संत रविदास नगर" OR ज्ञानपुर'
        : 'Bhadohi OR "Sant Ravidas Nagar" OR Gyanpur';
    }
    if (area.kind === 'locality' && area.districtId) {
      const parent = this.getById(area.districtId);
      const localName = language === 'hi' ? area.nameHi : area.nameEn;
      const parentName = parent ? (language === 'hi' ? parent.nameHi : parent.nameEn) : '';
      return [localName, parentName].filter(Boolean).join(' ');
    }
    const primary = language === 'hi' ? area.nameHi : area.nameEn;
    const stateLabel = state ? (language === 'hi' ? state.nameHi : state.nameEn) : '';
    return [primary, stateLabel].filter(Boolean).join(' ').trim();
  }

  /**
   * Evaluates truthful geographic evidence for an article against the reader's selected area.
   * NEVER blindly echoes the requested query location when the text does not support it!
   */
  evaluateArticleGeo(
    headline: string,
    summary: string,
    explicitLocation: string | null | undefined,
    targetArea: GeoArea | null,
  ): GeoMatchEvidence {
    const text = normalizeGeoText(`${headline} ${summary}`);
    const normExplicit = explicitLocation ? normalizeGeoText(explicitLocation) : '';

    // 1. Check explicit editorial/reporter area field first (highest trust)
    if (normExplicit) {
      const explicitArea = this.resolveLegacy(explicitLocation ?? '');
      if (explicitArea && targetArea && this.isSameOrChild(explicitArea, targetArea)) {
        return {
          matchedArea: explicitArea,
          scope: 'local',
          confidence: 0.98,
          evidenceType: 'editorial',
          labelHi: `${explicitArea.nameHi} की खबर`,
          labelEn: `Reported in ${explicitArea.nameEn}`,
        };
      }
      if (explicitArea && targetArea && this.isNearby(explicitArea, targetArea)) {
        return {
          matchedArea: explicitArea,
          scope: 'nearby',
          confidence: 0.92,
          evidenceType: 'editorial',
          labelHi: `नज़दीकी: ${explicitArea.nameHi}`,
          labelEn: `Nearby: ${explicitArea.nameEn}`,
        };
      }
      if (explicitArea && targetArea && explicitArea.stateId && explicitArea.stateId === targetArea.stateId) {
        return {
          matchedArea: explicitArea,
          scope: 'state',
          confidence: 0.9,
          evidenceType: 'editorial',
          labelHi: explicitArea.nameHi,
          labelEn: explicitArea.nameEn,
        };
      }
      if (explicitArea) {
        return {
          matchedArea: explicitArea,
          scope: 'india',
          confidence: 0.85,
          evidenceType: 'metadata',
          labelHi: explicitArea.nameHi,
          labelEn: explicitArea.nameEn,
        };
      }
    }

    // 2. Match target area & its child localities strictly inside headline/summary
    if (targetArea) {
      if (this.matchesAreaInText(text, targetArea)) {
        return {
          matchedArea: targetArea,
          scope: 'local',
          confidence: 0.84,
          evidenceType: 'alias_match',
          labelHi: `${targetArea.nameHi} क्षेत्र`,
          labelEn: `${targetArea.nameEn} area`,
        };
      }

      // Check child localities (e.g., Gyanpur inside Bhadohi district)
      const children = GEO_AREAS.filter((a) => a.parentId === targetArea.id);
      for (const child of children) {
        if (this.matchesAreaInText(text, child)) {
          return {
            matchedArea: child,
            scope: 'local',
            confidence: 0.88,
            evidenceType: 'alias_match',
            labelHi: `${child.nameHi} (${targetArea.nameHi})`,
            labelEn: `${child.nameEn} (${targetArea.nameEn})`,
          };
        }
      }

      // 3. Check verified nearby districts
      for (const nearby of this.getNearbyAreas(targetArea.id)) {
        if (this.matchesAreaInText(text, nearby)) {
          return {
            matchedArea: nearby,
            scope: 'nearby',
            confidence: 0.78,
            evidenceType: 'nearby_match',
            labelHi: `नज़दीकी: ${nearby.nameHi}`,
            labelEn: `Nearby: ${nearby.nameEn}`,
          };
        }
      }

      // 4. Check same state
      if (targetArea.stateId) {
        const state = this.getById(targetArea.stateId);
        if (state && this.matchesAreaInText(text, state)) {
          return {
            matchedArea: state,
            scope: 'state',
            confidence: 0.72,
            evidenceType: 'state_match',
            labelHi: state.nameHi,
            labelEn: state.nameEn,
          };
        }
      }
    }

    // 5. Check whether text clearly mentions another known Indian district (never relabel as target!)
    for (const entry of this.aliasIndex) {
      if (entry.area.kind !== 'district' && entry.area.kind !== 'locality') continue;
      if (entry.normalized.length < 4) continue;
      if (this.containsToken(text, entry.normalized)) {
        const sameState = targetArea?.stateId && entry.area.stateId === targetArea.stateId;
        return {
          matchedArea: entry.area,
          scope: sameState ? 'state' : 'india',
          confidence: 0.7,
          evidenceType: 'alias_match',
          labelHi: entry.area.nameHi,
          labelEn: entry.area.nameEn,
        };
      }
    }

    return {
      matchedArea: null,
      scope: 'india',
      confidence: 0.2,
      evidenceType: 'unverified',
      labelHi: 'व्यापक कवरेज',
      labelEn: 'Broader coverage',
    };
  }

  private isSameOrChild(candidate: GeoArea, target: GeoArea): boolean {
    if (candidate.id === target.id) return true;
    if (candidate.parentId === target.id) return true;
    if (target.districtId && candidate.districtId === target.districtId && candidate.kind === 'locality') return true;
    return false;
  }

  private isNearby(candidate: GeoArea, target: GeoArea): boolean {
    return this.getNearbyAreas(target.id).some((n) => n.id === candidate.id || n.id === candidate.districtId);
  }

  private matchesAreaInText(normalizedText: string, area: GeoArea): boolean {
    if (!normalizedText) return false;
    const candidates = [area.nameEn, area.nameHi, ...area.aliases]
      .map(normalizeGeoText)
      .filter((c) => c.length >= 2);
    return candidates.some((c) => this.containsToken(normalizedText, c));
  }

  private containsToken(haystack: string, needle: string): boolean {
    if (!haystack || !needle) return false;
    const padded = ` ${haystack} `;
    return padded.includes(` ${needle} `);
  }
}
