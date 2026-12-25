import type { BrowserContext } from '@playwright/test';
import { LEAK_SERVICE } from '@besalock/core';
import { LeakService } from '../leak-service.ts';

/** In every test browser: a request nobody answers for the test fails instead of going out. */
export const NO_LEAK_SERVICE = `--host-resolver-rules=MAP ${new URL(LEAK_SERVICE).host} ~NOTFOUND`;

/** Answers for Have I Been Pwned, for pages, workers and the extension's background. */
export async function answerLeaks(browser: BrowserContext, counts: Record<string, number>) {
  const service = new LeakService(counts);
  await browser.route(`${LEAK_SERVICE}/**`, async (route) => {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'add-padding',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const answer = service.fetch(request.url(), { headers: await request.allHeaders() });
    return route.fulfill({ status: answer.status, headers, body: await answer.text() });
  });
  return service;
}
