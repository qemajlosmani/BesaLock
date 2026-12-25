import type { Locator, Page } from '@playwright/test';

/**
 * What the browser really shows for a field, after all rules have been weighed against each other.
 * The same function measured weos_frontend (field-look.json) and measures BesaLock.
 */
export type Look = Record<string, string>;
export type Looks = Record<'light' | 'dark', Record<string, Record<string, Look>>>;

export function lookOf(element: Locator): Promise<Look> {
  return element.evaluate(async (node) => {
    // Colours fade in. Only the end counts.
    await new Promise((done) => requestAnimationFrame(done));
    await Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => 0)));
    // Browsers write the same colour in different ways: rgb(…) with 0 to 255, or color(srgb …)
    // with 0 to 1.
    const colour = (text: string): string => {
      const [r = 0, g = 0, b = 0, a = 1] = (text.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
      const scale = text.startsWith('color') ? 255 : 1;
      if (a === 0) return 'transparent';
      const parts = [r, g, b].map((part) => String(Math.round(part * scale)));
      return `${parts.join(' ')} / ${a.toFixed(2)}`;
    };
    const COLOUR = /(?:rgba?|color|oklab|oklch|hsla?)\((?:[^()]|\([^()]*\))*\)/g;
    const css = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    const isBox = node.matches('[type=checkbox], [type=radio]');
    const look: Record<string, string> = {
      height: `${String(Math.round(box.height * 10) / 10)}px`,
      radius: css.borderTopLeftRadius,
      'border width': css.borderTopWidth,
      border: colour(css.borderTopColor),
      background: colour(css.backgroundColor),
      shadow: css.boxShadow
        // A colour that cannot be seen is the same as no shadow.
        .split(/,(?![^(]*\))/)
        .map((part) => part.trim().replace(COLOUR, colour))
        .filter((part) => !part.includes('transparent') && !/(?: |^)0px 0px 0px 0px/.test(part))
        .join(', '),
      outline:
        css.outlineStyle === 'none' || css.outlineWidth === '0px'
          ? 'none'
          : `${css.outlineWidth} ${colour(css.outlineColor)}`,
      opacity: css.opacity,
      transition: css.transitionProperty
        .split(', ')
        .map(
          (name, i) =>
            `${name} ${css.transitionDuration.split(', ').at(i) ?? css.transitionDuration.split(', ')[0] ?? ''}`,
        )
        .sort()
        .join(', '),
    };
    // The mark, the knob and the sign of an error are drawings of their own: only where they lie.
    if (isBox) {
      const label = node.nextElementSibling ?? node.parentElement ?? node;
      const words = getComputedStyle(label);
      const [rgb = '', alpha = ''] = colour(words.color).split(' / ');
      return {
        ...look,
        width: `${String(Math.round(box.width * 10) / 10)}px`,
        // Faint by its colour or as a whole: it looks the same.
        label: `${rgb} / ${(Number(alpha) * Number(words.opacity)).toFixed(2)}`,
      };
    }
    const sign = node.matches('input, textarea') && css.backgroundImage !== 'none';
    const placeholder = node.matches('[placeholder]')
      ? colour(getComputedStyle(node, '::placeholder').color)
      : undefined;
    return {
      ...look,
      padding: [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft].join(' '),
      text: colour(css.color),
      'text size': `${css.fontSize} / ${css.lineHeight}`,
      ...(placeholder === undefined ? {} : { placeholder }),
      ...(sign ? { sign: `${css.backgroundSize} at ${css.backgroundPosition}` } : {}),
    };
  });
}

/** Puts a field into each state the way a person does, and measures it there. */
export async function lookInStates(
  page: Page,
  root: Locator,
  kinds: readonly string[],
): Promise<Record<string, Record<string, Look>>> {
  const result: Record<string, Record<string, Look>> = {};
  for (const kind of kinds) {
    const at = (state: string) => root.locator(`[data-look="${kind} ${state}"]`);
    const states: Record<string, Look> = {};
    const away = async () => {
      await page.mouse.move(0, 0);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    };
    for (const state of [
      'normal',
      'filled',
      'disabled',
      'read-only',
      'error',
      'checked',
      'marked',
      'selected',
    ])
      if ((await at(state).count()) > 0) {
        await away();
        states[state] = await lookOf(at(state));
      }
    const normal = at('normal');
    await away();
    if (kind === 'list' || kind === 'option') {
      result[kind] = states;
      continue;
    }
    await normal.hover();
    states['hover'] = await lookOf(normal);
    const target = (state: string) =>
      at(state).locator('xpath=self::input|self::textarea|.//input');
    if (kind === 'dropdown') {
      // Its focus is a class, which the library sets.
      states['focus'] = await lookOf(at('focus'));
    } else {
      await away();
      await normal.click();
      await page.mouse.move(0, 0);
      // The click also switched it on.
      await normal.evaluate((node: HTMLInputElement) => {
        node.checked = false;
      });
      states['focus'] = await lookOf(normal);
      if (await normal.evaluate((node) => node.matches('[type=checkbox], [type=radio]'))) {
        await away();
        await page.keyboard.press('Tab');
        await target('normal').focus();
        states['focus by key'] = await lookOf(normal);
      }
      if ((await at('error').count()) > 0) {
        await target('error').focus();
        states['error and focus'] = await lookOf(at('error'));
      }
    }
    await away();
    result[kind] = states;
  }
  return result;
}

export const KINDS = [
  'text',
  'large text',
  'password',
  'search',
  'multi-line',
  'dropdown',
  'list',
  'option',
  'checkbox',
  'radio',
  'switch',
] as const;
