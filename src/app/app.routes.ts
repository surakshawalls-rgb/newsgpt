import { Routes } from '@angular/router';
import { adminGuard, adminLoginGuard } from './core/guards/admin.guard';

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
      import('./features/saved/saved.component').then((m) => m.SavedComponent),
  },
  {
    path: 'admin/login',
    canActivate: [adminLoginGuard],
    loadComponent: () =>
      import('./features/admin/login/admin-login.component').then((m) => m.AdminLoginComponent),
  },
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
          import('./features/admin/coming-soon.component').then((m) => m.ComingSoonComponent),
      },
      {
        path: 'providers',
        data: { heading: 'News Provider' },
        loadComponent: () =>
          import('./features/admin/coming-soon.component').then((m) => m.ComingSoonComponent),
      },
      { path: '**', redirectTo: '' },
    ],
  },
  { path: '**', redirectTo: '' },
];