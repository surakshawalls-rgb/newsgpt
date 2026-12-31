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
    path: 'news/:id',
    loadComponent: () =>
      import('./features/news-detail/news-detail.component').then((m) => m.NewsDetailComponent),
  },
  {
    path: 'history',
    loadComponent: () =>
      import('./features/history/history.component').then((m) => m.HistoryComponent),
  },
  {
    path: 'local/:state/:district',
    loadComponent: () =>
      import('./features/local/local-district.component').then((m) => m.LocalDistrictComponent),
  },
  {
    path: 'about',
    loadComponent: () =>
      import('./features/about/editorial-policy.component').then((m) => m.EditorialPolicyComponent),
  },
  {
    path: 'login',
    canActivate: [loginGuard],
    loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  // The old admin login address now leads to the shared login page.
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
        path: 'news',
        data: { heading: 'News Management' },
        loadComponent: () =>
          import('./features/admin/news/admin-news.component').then((m) => m.AdminNewsComponent),
      },
      {
        path: 'publish',
        data: { heading: 'AI News Studio' },
        loadComponent: () =>
          import('./features/admin/publish/admin-publish.component').then(
            (m) => m.AdminPublishComponent,
          ),
      },
      {
        path: 'team',
        data: { heading: 'Team & Roles' },
        loadComponent: () =>
          import('./features/admin/team/admin-team.component').then((m) => m.AdminTeamComponent),
      },
      {
        path: 'profile',
        data: { heading: 'My Profile' },
        loadComponent: () =>
          import('./features/admin/profile/admin-profile.component').then(
            (m) => m.AdminProfileComponent,
          ),
      },
      {
        path: 'providers',
        data: { heading: 'News Provider' },
        loadComponent: () =>
          import('./features/admin/providers/admin-providers.component').then(
            (m) => m.AdminProvidersComponent,
          ),
      },
      {
        path: 'review',
        data: { heading: 'Review Queue' },
        loadComponent: () =>
          import('./features/admin/review/admin-review.component').then(
            (m) => m.AdminReviewComponent,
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
          import('./features/reporter/reporter-dashboard.component').then(
            (m) => m.ReporterDashboardComponent,
          ),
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
          import('./features/reporter/reporter-alerts.component').then(
            (m) => m.ReporterAlertsComponent,
          ),
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/reporter/reporter-profile.component').then(
            (m) => m.ReporterProfileComponent,
          ),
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