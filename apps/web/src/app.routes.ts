import type { CanDeactivateFn, Routes } from '@angular/router';
import { Entries } from './pages/entries.ts';

const askBeforeLosingChanges: CanDeactivateFn<Entries> = (page) => page.mayLeave();

export const routes: Routes = [
  {
    path: '',
    component: Entries,
    canDeactivate: [askBeforeLosingChanges],
    // Another vault, list or entry is only another query, and leaves the form as well.
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
  },
  { path: 'security', loadComponent: async () => (await import('./pages/security.ts')).Security },
  {
    path: 'generator',
    loadComponent: async () => (await import('./pages/generator.ts')).GeneratorPage,
  },
  { path: 'people', loadComponent: async () => (await import('./pages/people.ts')).People },
  { path: 'devices', loadComponent: async () => (await import('./pages/devices.ts')).Devices },
  { path: 'transfer', loadComponent: async () => (await import('./pages/transfer.ts')).Transfer },
  {
    path: 'recovery-kit',
    loadComponent: async () => (await import('./pages/recovery-kit.ts')).RecoveryKitPage,
  },
  { path: 'help', loadComponent: async () => (await import('./pages/help.ts')).HelpPage },
  { path: 'about', loadComponent: async () => (await import('./pages/about.ts')).About },
  { path: 'settings', loadComponent: async () => (await import('./pages/settings.ts')).Settings },
  {
    path: 'notifications',
    loadComponent: async () => (await import('./pages/notifications.ts')).Notifications,
  },
  { path: '**', redirectTo: '' },
];
