// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { consoleFormat, currencyName, formatMoney } from '../console/base/ui/format.ts';
import { renderChart, fmtAxis, fmtMetric } from '../console/features/cost/chart.ts';

it.each([
  [null, '$0.00'], [0, '$0.00'], [0.004, '$0.00'], [0.1267, '$0.13'], [12.346, '$12.35'],
])('formats amount %s with two decimals across readouts and chart labels', (amount, expected) => {
  expect(consoleFormat.money(amount)).toBe(expected);
  expect(fmtMetric(amount ?? 0, 'cost')).toBe(expected);
  expect(fmtAxis(amount ?? 0, 'cost')).toBe(expected.slice(1));
});

it('writes each currency with its symbol and uses three decimals for average costs', () => {
  expect(consoleFormat.money(0.1267, 'EUR')).toBe('€0.13');
  expect(formatMoney(0.1267, 'EUR', 3)).toBe('€0.127');
  expect(formatMoney(1.46, 'CNY')).toBe('¥1.46');
  // Another dollar keeps its country, so it is not read as US dollars; an unknown code stays a code.
  expect(formatMoney(2, 'HKD')).toBe('HK$2.00');
  expect(formatMoney(2, 'XQZ')).toBe('XQZ 2.00');
  // Named in a list, a currency shows its code too: ¥ alone is also yen.
  expect(currencyName('CNY')).toBe('¥ CNY');
  expect(currencyName('XQZ')).toBe('XQZ');
  expect(formatMoney(12, 'USD', 3)).toBe('$12.000');
  expect(formatMoney(0, 'USD', 3)).toBe('$0.000');
});


it('gives small costs distinct cent-based axis labels without changing the displayed amount', () => {
  const life = new AbortController();
  const ui = createConsoleUi({doc: document, overlayHost: document.body, signal: life.signal, memo: {get: (_, f) => f, set() {}}});
  const box = document.createElement('div');
  let detail = '';
  const tip = {move() {}, hide() {}, show(html) {detail = html;}};
  renderChart({doc: document, ui, box, legend: document.createElement('div'), tip, color: () => '#008855'},
    {currency: 'USD', series: [{bucket: '2026-10-25', cost: 0.003, calls: 1}]}, {metric: 'cost', dims: {}});
  const labels = [...box.querySelectorAll('.vlabel')].map(el => el.textContent);
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels.every(label => /^\d+\.\d{2}$/.test(label))).toBe(true);
  // the strip under the bars finds the bucket by where the pointer is: the one column starts after the axis labels
  box.querySelector('.bhit').dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: 100}));
  expect(detail).toContain(consoleFormat.money(0.003));
  life.abort();
});

it('puts a negative amount\'s sign before its symbol and writes an amount that rounds to zero unsigned', () => {
  expect(formatMoney(-0.2, 'CNY')).toBe('-¥0.20');
  expect(formatMoney(-1.5)).toBe('-$1.50');
  expect(formatMoney(-0.001)).toBe('$0.00');
  expect(formatMoney(-0.0004, 'USD', 3)).toBe('$0.000');
  expect(formatMoney(-2, 'XQZ')).toBe('-XQZ 2.00');
});

it('writes counts from ten thousand up in k, M and B, choosing the unit after rounding', () => {
  const shown = [
    [null, '—'], [0, '0'], [9999, '9999'], [10_000, '10.0k'], [12_345, '12.3k'],
    [999_949, '999.9k'], [999_950, '1M'], [1_005_000, '1.01M'], [12_300_000, '12.3M'],
    [999_994_999, '999.99M'], [999_995_000, '1B'], [1_005_000_000, '1.01B'], [1_230_000_000, '1.23B'],
  ];
  for (const [count, text] of shown) expect(consoleFormat.count(count)).toBe(text);
  expect(fmtMetric(12_300_000, 'tokens')).toBe('12.3M tokens');
  expect(fmtAxis(12_300_000, 'calls')).toBe('12.3M');
});

it('drops the decimals of a cost axis from 100 up and shortens it like the other axes', () => {
  const axis = top => [0, top / 4, top].map(value => fmtAxis(value, 'cost', top));
  expect(axis(99)).toEqual(['0.00', '24.75', '99.00']);
  expect(axis(100)).toEqual(['0', '25', '100']);
  expect(axis(123_456.78)).toEqual(['0', '30.9k', '123.5k']);
});
