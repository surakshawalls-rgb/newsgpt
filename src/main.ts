import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { NewsApp } from './app/app';

bootstrapApplication(NewsApp, appConfig)
  .catch((err) => console.error(err));
