import { provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { connectClient } from '@besalock/client';
import { App, VAULT_CLIENT } from './app.ts';
import { chromePage, connectToBackground } from './chrome-page.ts';
import { CURRENT_PAGE } from './page.ts';

// Only the frame with the icon may sit inside a website. The manifest does not offer this page.
if (window.top !== window) throw new Error('Not inside another page');

const client = await connectClient(connectToBackground());
await bootstrapApplication(App, {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: VAULT_CLIENT, useValue: client },
    { provide: CURRENT_PAGE, useValue: chromePage },
  ],
});
