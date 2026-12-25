/**
 * The stylesheets take their numbers from the scales in web/tokens.css (docs/STYLE.md 「数值」): spacing, type, corners,
 * stacking and transition times. A value off its scale is listed in EXCEPTIONS with its stylesheet.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const tokens = readFileSync('packages/cortico-world-desktop-pet/web/tokens.css', 'utf8');
const scale = (name: string): Set<number> => {
  const list = new RegExp(`\\b${name} ([\\d ]+)`).exec(tokens.replace(/\s*\n\s*/g, ' '));
  return new Set(list![1]!.trim().split(/\s+/).map(Number));
};
/** 0 and a hairline of 1 belong to every spacing. */
const spacing = new Set([0, 1, ...scale('spacing')]), type = scale('type');

const pixels = (value: string): number[] => [...value.matchAll(/(-?\d*\.?\d+)px/gi)].map((m) => Math.abs(Number(m[1])));
const RULES: Array<{ property: RegExp; off(value: string): boolean }> = [
  { property: /^(padding|margin|gap|row-gap|column-gap)(-.+)?$/, off: (v) => pixels(v).some((n) => !spacing.has(n)) },
  { property: /^font(-size)?$/, off: (v) => pixels(v).some((n) => !type.has(n)) },
  { property: /^border(-[a-z]+)*-radius$/, off: (v) => pixels(v).length > 0 },
  { property: /^z-index$/, off: (v) => Number(v) >= 20 },
  { property: /^(transition(-duration|-delay)?|animation-duration)$/, off: (v) => /(^|[\s,(])(?!0m?s)\d*\.?\d+m?s\b/.test(v) },
  // a loop keeps its own pace, also where the low level starts it again; what plays once takes a --motion-* time
  { property: /^animation$/, off: (v) => v.split(/,(?![^(]*\))/).some((one) => !/\binfinite\b/.test(one) && /(^|[\s,(])(?!0m?s)\d*\.?\d+m?s\b/.test(one)) },
];

/** `property:value` declarations off their scale, by stylesheet: pictures, icons that act once, bubbles' corners, room left for a fixed control. */
const EXCEPTIONS: Record<string, string[]> = {
  'console/advanced/features/extensions/storefront/storefront.css': [
    'animation:sf-note-flash 1200ms var(--motion-out)',
    'font:700 56px/1 Georgia,serif',
    'gap:52px',
    'margin-bottom:-28px',
    'margin-top:-17px',
    'margin-top:-30px',
    'margin:1.75px 0',
    'padding:24px calc(var(--world-inset) - 10px) 72px var(--world-inset)',
  ],
  'console/advanced/features/prompts/prompts.css': [
    'font-size:10px',
    'font-size:9px',
    'padding-right:74px',
  ],
  'console/companion.css': [
    'margin-left:.5px',
    'padding-left:72px',
  ],
  'console/features/chat/chat.css': [
    'border-radius:14px 4px 14px 14px',
    'border-radius:4px 14px 14px 14px',
    'padding:24px var(--page-gutter) 230px',
  ],
  'console/features/cost/cost.css': ['border-radius:min(3px, 25%)'],
  'console/features/dress/dress.css': ['margin-inline:-28px'],
  'console/styles.css': [
    'border-radius:14px 4px 14px 14px',
    'border-radius:4px 14px 14px 14px',
    'font:10px var(--mono)',
    'font:700 10px/1 var(--mono)',
    'margin-bottom:-4.5px',
    'margin-right:-28px',
    'margin-top:-18px',
    'margin-top:-7px',
    'padding-bottom:154px',
    'padding-right:36px',
    'padding-right:64px',
    'padding:0 var(--page-gutter) 56px',
    'padding:16px 64px 16px 64px',
    'padding:16px 76px',
    'padding:32px var(--page-gutter) 56px',
    'padding:3px 10px',
    'padding:56px 84px 24px',
  ],
  'packages/cortico-world-desktop-pet/src/webui/style.css': [
    'margin:12px -28px 0',
    'transition:width .08s linear',
  ],
  'packages/cortico-world-desktop-pet/web/dress.css': [
    'margin-right:-5px',
    'padding-right:36px',
    'padding:0 28px',
    'padding:1.25px',
  ],
  'packages/cortico-world-desktop-pet/web/pet.css': [
    'animation:dress-wiggle .5s ease-in-out',
    'animation:ic-beat .9s var(--motion-out)',
    'animation:ic-drift 1200ms ease-in-out',
    'animation:ic-float 900ms ease-in-out',
    'animation:ic-knock 900ms var(--motion-in)',
    'animation:ic-look 1200ms ease-in-out',
    'animation:ic-spout 900ms var(--motion-out)',
    'animation:ic-tip .9s ease-in-out',
    'border-radius:0 8px 8px 0',
    'border-radius:8px 0 0 8px',
    'font:700 8.5px/1.5 ui-monospace,Consolas,monospace',
    'margin-left:-1.5px',
    'margin-left:-11px',
  ],
};

function offScale(file: string): string[] {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const found: string[] = [];
  // a loop keeps its own pace here as well
  const timed = css.replace(/animation-duration:[^;{}]*;(?=[^{}]*animation-iteration-count:\s*infinite)/g, '');
  for (const [, property, value] of timed.matchAll(/(?<=[{;\s])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    // what a variable comes to is not a literal of this stylesheet, nor is a size counted from other sizes
    const literal = value!.replace(/!important/, '').replace(/var\([^()]*\)/g, '').replace(/\b(calc|clamp)\((?:[^()]|\([^()]*\))*\)/g, '').trim();
    if (/^\.001ms$/.test(literal)) continue;
    if (RULES.some((rule) => rule.property.test(property!) && rule.off(literal))) found.push(`${property}:${value!.trim().replace(/\s+/g, ' ')}`);
  }
  return found;
}

const sheets = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'console/*.css', 'shared/*.css', 'packages/*.css'], { encoding: 'utf8' })
  .split('\n').filter((file) => file && !file.includes('/dist/') && !file.endsWith('/math.css'));

it('every stylesheet keeps to the scales, apart from the listed exceptions', () => {
  expect(sheets.length).toBeGreaterThan(0);
  const off = Object.fromEntries(sheets.map((file) => [file, [...new Set(offScale(file))].sort()]).filter(([, list]) => list!.length));
  expect(off).toEqual(EXCEPTIONS);
});

it('the settings window imports every stylesheet of shared/ui, whose own imports it does not load', () => {
  const entry = readFileSync('console/styles.css', 'utf8');
  expect(sheets.filter((file) => file.startsWith('shared/ui/') && !entry.includes(`@import "../${file}";`))).toEqual([]);
});

it('the settings window calls each colour by one name, not by the ones Cortico\'s WebUI has for it', () => {
  const other = /var\(--(background|surface-hover|foreground|muted-foreground|border|border-strong)[,)]/;
  expect(sheets.filter((file) => /^(console|shared)\//.test(file) && other.test(readFileSync(file, 'utf8')))).toEqual([]);
});
