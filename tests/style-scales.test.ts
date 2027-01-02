/**
 * The stylesheets take their numbers from the scales in web/tokens.css (docs/STYLE.md 「数值」): spacing, type, corners,
 * stacking and transition times. A value off its scale is listed in EXCEPTIONS with its stylesheet.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const tokens = readFileSync('packages/cortico-world-coopanion/web/tokens.css', 'utf8');
const scale = (name: string): Set<number> => {
  const list = new RegExp(`\\b${name} ([\\d ]+)`).exec(tokens.replace(/\s*\n\s*/g, ' '));
  return new Set(list![1]!.trim().split(/\s+/).map(Number));
};
/** 0 and a hairline of 1 belong to every spacing. */
const spacing = new Set([0, 1, ...scale('spacing')]), type = scale('type');

const pixels = (value: string): number[] => [...value.matchAll(/(-?\d*\.?\d+)px/gi)].map((m) => Math.abs(Number(m[1])));
/** A size that follows the text it stands in, and so is on no scale. */
const relative = (value: string): boolean => /(?<![\w.])-?\d*\.?\d+r?em\b/i.test(value);
const RULES: Array<{ property: RegExp; off(value: string): boolean }> = [
  { property: /^(padding|margin|gap|row-gap|column-gap)(-.+)?$/, off: (v) => relative(v) || pixels(v).some((n) => !spacing.has(n)) },
  { property: /^font(-size)?$/, off: (v) => relative(v) || pixels(v).some((n) => !type.has(n)) },
  { property: /^border(-[a-z]+)*-radius$/, off: (v) => relative(v) || pixels(v).length > 0 },
  { property: /^z-index$/, off: (v) => (v.match(/\d+/g) ?? []).some((n) => Number(n) >= 20) },
  { property: /^(transition(-duration|-delay)?|animation-duration)$/, off: (v) => /(^|[\s,(])(?!0m?s)\d*\.?\d+m?s\b/.test(v) },
  // a loop keeps its own pace, also where the low level starts it again; what plays once takes a --motion-* time
  { property: /^animation$/, off: (v) => v.split(/,(?![^(]*\))/).some((one) => !/\binfinite\b/.test(one) && /(^|[\s,(])(?!0m?s)\d*\.?\d+m?s\b/.test(one)) },
];

/** `property:value` declarations off their scale, by stylesheet: pictures, icons that act once, bubbles' corners, room left for a fixed control, marks inside a line of text sized by it. */
const EXCEPTIONS: Record<string, string[]> = {
  'console/advanced/features/extensions/storefront/storefront.css': [
    'animation:sf-note-flash 1200ms var(--motion-out)',
    'font-size:.72em',
    'font:.9em/1 ui-monospace,SFMono-Regular,Consolas,monospace',
    'font:700 56px/1 Georgia,serif',
    'gap:52px',
    'margin-bottom:-28px',
    'margin-left:-1.4em',
    'margin-left:max(0px,calc((100cqw - 880px) / 2 - var(--sf-back-room)))',
    'margin-top:-17px',
    'margin-top:-30px',
    'margin:1.75px 0',
    'margin:8px 0 0 calc(var(--nav-clear) + var(--tab-end,0px) - var(--tab-gap,28px))',
    'padding-left:1.4em',
    'padding:.1em .35em',
    'padding:0 .12em 0 .04em',
    'padding:16px 0 0 1.6em',
    'padding:24px calc(var(--world-inset) - 10px) 72px var(--world-inset)',
  ],
  'console/advanced/features/prompts/prompts.css': [
    'font-size:10px',
    'font-size:9px',
    'padding-right:74px',
  ],
  'console/companion.css': [
    'margin-left:.5px',
    'padding-left:1.3em',
    'padding-left:72px',
  ],
  'console/features/chat/chat.css': [
    'border-radius:14px 4px 14px 14px',
    'border-radius:4px 14px 14px 14px',
    'padding:24px var(--page-gutter) calc(var(--composer-height, 86px) + 40px)',
  ],
  'console/features/cost/cost.css': ['border-radius:min(3px, 25%)'],
  'console/features/dress/dress.css': ['margin-inline:-28px', 'padding-bottom:56px'],
  'console/features/home/home.css': ['border-radius:calc(18px * var(--bubble-size, 1))'],
  'console/styles.css': [
    'animation-duration:var(--toast-duration, 2000ms) !important',
    'animation:toast var(--toast-duration, 2000ms) var(--motion-out) forwards',
    'border-radius:14px 4px 14px 14px',
    'border-radius:4px 14px 14px 14px',
    'border-radius:calc(var(--radius-md) - 2px)',
    'column-gap:var(--tab-gap, 28px)',
    'font:10px var(--mono)',
    'font:700 10px/1 var(--mono)',
    'margin-bottom:-4.5px',
    'margin-right:-28px',
    'margin-top:-18px',
    'margin-top:-7px',
    'margin:0 .2em',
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
  'packages/cortico-world-coopanion/src/webui/style.css': [
    'margin:12px -28px 0',
    'transition:width .08s linear',
  ],
  'packages/cortico-world-coopanion/web/dress.css': [
    'margin-right:-5px',
    'padding:0 28px',
    'padding:1.25px',
  ],
  'packages/cortico-world-coopanion/web/pet.css': [
    'animation-duration:var(--hold, .5s) !important',
    'animation:dress-wiggle .5s ease-in-out',
    'animation:hold-ring var(--hold, .5s) linear forwards',
    'animation:ic-beat .9s var(--motion-out)',
    'animation:ic-drift 1200ms ease-in-out',
    'animation:ic-float 900ms ease-in-out',
    'animation:ic-knock 900ms var(--motion-in)',
    'animation:ic-look 1200ms ease-in-out',
    'animation:ic-spout 900ms var(--motion-out)',
    'animation:ic-tip .9s ease-in-out',
    'border-radius:0 8px 8px 0',
    'border-radius:8px 0 0 8px',
    'border-radius:calc(18px * var(--bubble-size, 1))',
    'font:700 8.5px/1.5 ui-monospace,Consolas,monospace',
    'font:700 calc(11px * var(--bubble-font, 1))/calc(15px * var(--bubble-font, 1)) system-ui,sans-serif',
    'margin-left:-1.5px',
    'margin-left:-11px',
  ],
};

/** The tokens' values. */
const values = new Map([...tokens.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].reverse().map((m) => [m[1]!, m[2]!.trim()]));

function offScale(file: string): string[] {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const found: string[] = [];
  // a loop keeps its own pace here as well
  const timed = css.replace(/animation-duration:[^;{}]*;(?=[^{}]*animation-iteration-count:\s*infinite)/g, '');
  for (const [, property, value] of timed.matchAll(/(?<=[{;\s])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    // what a variable comes to is not a literal of this stylesheet; what stands in for one that is not set is, apart from a token's (below)
    const literal = value!.replace(/!important/, '').replace(/var\((--[\w-]+)(?:,((?:[^()]|\([^()]*\))*))?\)/g, (_, name: string, instead = '') => (values.has(name) ? '' : instead)).trim();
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

it('finds a value off its scale inside calc(), in place of an unset variable and in em', () => {
  const off = (property: string, value: string) => RULES.some((rule) => rule.property.test(property) && rule.off(value));
  expect([['padding', 'calc(100% - 13px)'], ['margin', '1.1em'], ['font-size', 'clamp(9px, 1vw, 15px)'], ['border-radius', '.6em'], ['z-index', 'calc(50)']].filter(([p, v]) => !off(p!, v!))).toEqual([]);
  expect([['padding', 'calc(100% - 12px)'], ['font-size', '13px'], ['z-index', '3']].filter(([p, v]) => off(p!, v!))).toEqual([]);
});

it('what stands in for a token is the token\'s own value', () => {
  const bare = (value: string) => value.replace(/\s+/g, '').replace(/\b0\./g, '.');
  const wrong = sheets.flatMap((file) => [...readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/var\((--[\w-]+),((?:[^()]|\([^()]*\))*)\)/g)]
    .filter(([, name, instead]) => values.has(name!) && /^--(radius|z|motion|space)/.test(name!) && bare(values.get(name!)!) !== bare(instead!)).map(([all]) => `${file}: ${all}`));
  expect(wrong).toEqual([]);
});

it('the settings window imports every stylesheet of shared/ui, whose own imports it does not load', () => {
  const entry = readFileSync('console/styles.css', 'utf8');
  expect(sheets.filter((file) => file.startsWith('shared/ui/') && !entry.includes(`@import "../${file}";`))).toEqual([]);
});

it('the settings window calls each colour by one name, not by the ones Cortico\'s WebUI has for it', () => {
  const other = /var\(--(background|surface-hover|foreground|muted-foreground|border|border-strong)[,)]/;
  expect(sheets.filter((file) => /^(console|shared)\//.test(file) && other.test(readFileSync(file, 'utf8')))).toEqual([]);
});

it('a page changes its layout only at the shared widths, a dialog and the window\'s frame at theirs', () => {
  // the room a page has, and the window; `min-width` is the other side of a `max-width`
  const WIDTHS = { container: ['max 960', 'max 760', 'max 720', 'max 560'], media: ['max 900', 'min 901', 'max 720', 'min 721', 'max 640'] };
  const own = sheets.filter((file) => /^(console|shared)\//.test(file));
  const off = own.flatMap((file) => [...readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/@(media|container)([^{]*width[^{]*)\{/g)]
    .filter(([, kind, condition]) => {
      const named = [...condition!.matchAll(/\((max|min)-width:\s*(\d+)px\)/g)].map(([, side, px]) => `${side} ${px}`);
      return !named.length || named.some((width) => !WIDTHS[kind as keyof typeof WIDTHS].includes(width));
    }).map(([, kind, condition]) => `${file}: @${kind}${condition}`));
  expect(off).toEqual([]);
});
