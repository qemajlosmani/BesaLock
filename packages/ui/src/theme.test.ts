import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync(new URL('theme.css', import.meta.url), 'utf8');
const colour = (name: string): [string, string] => {
  const found = new RegExp(`--bl-${name}: (?:light-dark\\((#\\w+), (#\\w+)\\)|(#\\w+));`).exec(css);
  const [, light, dark, both] = found ?? [];
  return [light ?? both ?? '', dark ?? both ?? ''];
};
const luminance = (hex: string): number => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (one: string, other: string): number => {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};

test('every text colour can be read on every surface, light and dark (WCAG 2.1 AA)', () => {
  const surfaces = ['page', 'surface', 'raised', 'selected'].map(colour);
  for (const [names, least] of [
    [['ink', 'muted', 'accent', 'danger', 'success', 'warning'], 4.5],
  ] as const)
    for (const name of names)
      for (const surface of surfaces)
        for (const mode of [0, 1] as const)
          expect(contrast(colour(name)[mode], surface[mode]), name).toBeGreaterThanOrEqual(least);
  for (const mode of [0, 1] as const) {
    expect(contrast(colour('on-primary')[mode], colour('primary')[mode])).toBeGreaterThan(4.5);
    expect(contrast('#ffffff', colour('danger-solid')[mode])).toBeGreaterThan(4.5);
    expect(contrast(colour('tip-text')[mode], colour('tip')[mode])).toBeGreaterThan(4.5);
    for (const tone of ['danger', 'warning', 'success', 'info', 'neutral'])
      expect(
        contrast(colour(`${tone}-text`)[mode], colour(`${tone}-bg`)[mode]),
        tone,
      ).toBeGreaterThan(4.5);
  }
});
