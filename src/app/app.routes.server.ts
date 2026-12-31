import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  { path: 'admin', renderMode: RenderMode.Client },
  { path: 'admin/**', renderMode: RenderMode.Client },
  { path: 'login', renderMode: RenderMode.Client },
  { path: 'reporter', renderMode: RenderMode.Client },
  { path: 'reporter/**', renderMode: RenderMode.Client },
  { path: 'news/:id', renderMode: RenderMode.Client },
  { path: 'history', renderMode: RenderMode.Client },
  { path: 'local/:state/:district', renderMode: RenderMode.Client },
  { path: 'about', renderMode: RenderMode.Prerender },
  {
    path: '**',
    renderMode: RenderMode.Prerender
  }
];