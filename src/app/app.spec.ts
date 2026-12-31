import { DatePipe } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { NewsApp } from './app';
import { routes } from './app.routes';
import './app.config';
import { LocationService } from './core/services/location.service';

describe('NewsApp', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NewsApp],
      providers: [
        provideRouter([]),
        {
          provide: LocationService,
          useValue: {
            ready: signal(false),
            area: signal(null),
            canonicalAreaId: signal(null),
            promptVisible: signal(false),
            status: signal('idle'),
            error: signal(''),
            startInitialDetection: vi.fn(),
          },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(NewsApp);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(NewsApp);
    fixture.componentInstance.lang.ready.set(true);
    fixture.componentInstance.lang.choose('hi');
    fixture.componentInstance.location.ready.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand')?.textContent).toContain('न्यूज़ जीपीटी');
  });

  it('offers matching topic links in the sidebar and mobile menu', () => {
    const fixture = TestBed.createComponent(NewsApp);
    fixture.componentInstance.lang.ready.set(true);
    fixture.componentInstance.lang.choose('en');
    fixture.componentInstance.location.ready.set(true);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const links = (selector: string) =>
      Array.from(root.querySelectorAll(selector + ' .sections a'), a => a.getAttribute('href'));
    expect(links('.rail')).toContain('/?topic=local-news');
    expect(links('dialog')).toEqual(links('.rail'));
    const drawer = root.querySelector('dialog')!;
    drawer.showModal = vi.fn();
    root.querySelector<HTMLButtonElement>('.mobile-nav button')!.click();
    expect(drawer.showModal).toHaveBeenCalledOnce();
    expect(drawer.querySelector('.top-link')?.getAttribute('href')).toBe('/?topic=top');
  });

  it('asks for local-news location after language selection', () => {
    const fixture = TestBed.createComponent(NewsApp);
    fixture.componentInstance.lang.ready.set(true);
    fixture.componentInstance.chooseLanguage('en');
    fixture.componentInstance.location.ready.set(true);
    fixture.componentInstance.location.promptVisible.set(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.location.startInitialDetection).toHaveBeenCalledOnce();
    expect(compiled.querySelector('#location-title')?.textContent).toContain(
      'Choose a location for local news',
    );
    expect(compiled.querySelector('.brand')).toBeNull();
  });

  it('protects the admin route with a guard and keeps the login route reachable', () => {
    const admin = routes.find((route) => route.path === 'admin');
    const login = routes.find((route) => route.path === 'admin/login');
    expect(admin?.canActivate?.length).toBeGreaterThan(0);
    expect(login).toBeTruthy();
    expect(routes[routes.length - 1].path).toBe('**');
  });

  it('formats Hindi and English dates using Indian locale data', () => {
    const datePipe = new DatePipe('en-US');
    expect(() =>
      datePipe.transform('2026-12-08T12:00:00Z', 'dd MMM', '+0530', 'hi-IN'),
    ).not.toThrow();
    expect(() =>
      datePipe.transform('2026-12-08T12:00:00Z', 'dd MMM', '+0530', 'en-IN'),
    ).not.toThrow();
  });
});