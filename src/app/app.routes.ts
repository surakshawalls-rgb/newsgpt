import { Routes } from '@angular/router';
import { adminGuard } from './core/guards/admin.guard';
import { loginGuard, reporterGuard } from './core/guards/role.guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./features/home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'reels',
    loadComponent: () =>
      import('./features/reels/reels.component').then((m) => m.ReelsComponent),
  },
  {
    path: 'search',
    loadComponent: () =>
      import('./features/search/search.component').then((m) => m.SearchComponent),
  },
  {
    path: 'saved',
    loadComponent: () =>
      import('./features/saved/saved.component').then((m) => m.SavedNewsComponent),
  },
  {
    path: 'story/:id',
    loadComponent: () => import('./features/story/story.component').then((m) => m.StoryComponent),
  },
  {
    path: 'login',
    canActivate: [loginGuard],
    loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  // The old admin login address now leads to the shared login page.
  {
    path: 'apply',
    loadComponent: () => import('./features/apply/apply.component').then((m) => m.ApplyComponent),
  },
  { path: 'admin/login', redirectTo: 'login', pathMatch: 'full' },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./features/admin/admin-shell.component').then((m) => m.AdminShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        data: { heading: 'Dashboard' },
        loadComponent: () =>
          import('./features/admin/dashboard/admin-dashboard.component').then(
            (m) => m.AdminDashboardComponent,
          ),
      },
      {
        path: 'notifications',
        data: { heading: 'Notifications' },
        loadComponent: () =>
          import('./features/admin/notifications/admin-notifications.component').then(
            (m) => m.AdminNotificationsComponent,
          ),
      },
      {
        path: 'reporters',
        data: { heading: 'Reporters' },
        loadComponent: () =>
          import('./features/admin/reporters/admin-reporters.component').then(
            (m) => m.AdminReportersComponent,
          ),
      },
      {
        path: 'news',
        data: { heading: 'News Management' },
        loadComponent: () =>
          import('./features/admin/news/admin-news.component').then((m) => m.AdminNewsComponent),
      },
      {
        path: 'providers',
        data: { heading: 'News Provider' },
        loadComponent: () =>
          import('./features/admin/providers/admin-providers.component').then(
            (m) => m.AdminProvidersComponent,
          ),
      },
      { path: '**', redirectTo: '' },
    ],
  },
  {
    path: 'reporter',
    canActivate: [reporterGuard],
    loadComponent: () =>
      import('./features/reporter/reporter-shell.component').then((m) => m.ReporterShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/reporter/reporter-pages.component').then((m) => m.ReporterDashboardComponent),
      },
      {
        path: 'publish',
        loadComponent: () =>
          import('./features/reporter/reporter-publish.component').then(
            (m) => m.ReporterPublishComponent,
          ),
      },
      {
        path: 'publish/:id',
        loadComponent: () =>
          import('./features/reporter/reporter-publish.component').then(
            (m) => m.ReporterPublishComponent,
          ),
      },
      {
        path: 'stories',
        loadComponent: () =>
          import('./features/reporter/reporter-stories.component').then(
            (m) => m.ReporterStoriesComponent,
          ),
      },
      {
        path: 'alerts',
        loadComponent: () =>
          import('./features/reporter/reporter-pages.component').then((m) => m.ReporterAlertsComponent),
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/reporter/reporter-pages.component').then((m) => m.ReporterProfileComponent),
      },
      {
        path: 'guidelines',
        loadComponent: () =>
          import('./features/reporter/reporter-guidelines.component').then(
            (m) => m.ReporterGuidelinesComponent,
          ),
      },
      { path: '**', redirectTo: '' },
    ],
  },
  { path: '**', redirectTo: '' },
];
