import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  it('switches between dark and light modes on document root', () => {
    TestBed.configureTestingModule({ providers: [ThemeService] });
    const theme = TestBed.inject(ThemeService);

    theme.setMode('dark');
    expect(theme.resolved()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    theme.toggle();
    expect(theme.resolved()).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
