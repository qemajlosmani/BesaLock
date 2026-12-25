import { InjectionToken } from '@angular/core';
import type { Result } from '@besalock/client';
import type { Offer, SaveChoice } from '../../src/offer-rules.ts';

/** Icons in login fields: anywhere at all, and on the website in the front tab. */
export interface IconChoice {
  on: boolean;
  here: boolean;
  /** Hosts where nobody wants to be asked about saving a login. */
  never: string[];
}

/** The website in the front tab. The popup may ask to fill it; it never sees the page itself. */
export interface CurrentPage {
  /** Exact host taken from the browser, or null where nothing can be filled. */
  host(): Promise<string | null>;
  /** Fills one login. The background script checks the host again. */
  fill(entryId: string): Promise<Result>;
  /** What was typed into the login form of the page. */
  typedLogin(): Promise<{ username: string; password: string } | null>;
  icons(change?: { on?: boolean; here?: boolean; askAgain?: string }): Promise<IconChoice>;
  /** A login that was typed on the website in front and could be saved. */
  offer(): Promise<Offer | null>;
  offeredPassword(id: string): Promise<string>;
  saveOffer(choice: SaveChoice): Promise<Result>;
  /** Not now, or never again for this website. */
  refuseOffer(id: string, how: 'later' | 'never'): Promise<void>;
  /** The browser asks the person, and may close the popup while it does. */
  allowIcons(): Promise<boolean>;
  /** Behind the current tab, because another one in front would close the popup. */
  openWebsite(address: string): Promise<void>;
  openWebApp(server: string): Promise<void>;
  /** Setting up happens in a tab, because a permission question closes the popup. */
  openSetup(): Promise<void>;
  isTab(): boolean;
  /** Asks the person to let the extension reach this server, and only this one. */
  allowServer(server: string): Promise<boolean>;
}
export const CURRENT_PAGE = new InjectionToken<CurrentPage>('CurrentPage');
