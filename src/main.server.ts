import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';
import { NewsApp } from './app/app';
import { config } from './app/app.config.server';

const bootstrap = (context: BootstrapContext) =>
    bootstrapApplication(NewsApp, config, context);

export default bootstrap;
