import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/** Admin pages open only after password + MFA, confirmed by the database. */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return (await auth.isAdminVerified()) ? true : router.createUrlTree(['/login']);
};

/** Kept for the old /admin/login address, which now redirects to /login. */
export const adminLoginGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return (await auth.isAdminVerified()) ? router.createUrlTree(['/admin']) : true;
};