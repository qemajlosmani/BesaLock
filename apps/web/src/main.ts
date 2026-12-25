import { provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  PreloadAllModules,
  provideRouter,
  withComponentInputBinding,
  withPreloading,
} from '@angular/router';
import { connectClient } from '@besalock/client';
import { App } from './app.ts';
import { routes } from './app.routes.ts';
import { watchForInstall } from './install.ts';
import { guardRelease } from './release-guard.ts';
import { VAULT_CLIENT } from './store.ts';

watchForInstall();
const worker = new Worker(new URL('./client.worker', import.meta.url), { type: 'module' });
const client = await connectClient({
  post: (message) => {
    worker.postMessage(message);
  },
  listen: (receive) => {
    worker.onmessage = ({ data }) => {
      receive(data);
    };
  },
});

guardRelease();
await bootstrapApplication(App, {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Loaded at once, so that every page, the help above all, opens without a connection too.
    provideRouter(routes, withComponentInputBinding(), withPreloading(PreloadAllModules)),
    { provide: VAULT_CLIENT, useValue: client },
  ],
});
