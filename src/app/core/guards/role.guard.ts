import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * Reporter pages open only for a live session that the database says belongs to an approved
 * reporter. This is user experience only: the database enforces the same rule on every request.
 */
export const reporterGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return (await auth.isReporterVerified()) ? true : router.createUrlTree(['/login']);
};

/** The shared login page. Someone who is already signed in goes straight to their own area. */
export const loginGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (await auth.isAdminVerified()) return router.createUrlTree(['/admin']);
  if (await auth.isReporterVerified()) return router.createUrlTree(['/reporter']);
  return true;
};
