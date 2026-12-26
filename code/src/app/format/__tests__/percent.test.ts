import { formatPercent } from '../percent';

test.each([
  [0, '0%'],
  [34, '34%'],
  [100, '100%'],
  [137, '137%'],
  [-20, '−20%'],
  [-0, '0%'],
])('%p reads %p', (p, text) => {
  expect(formatPercent(p)).toBe(text);
});

test('a non-zero share that rounds to 0 reads "under 1%" (NC4-6)', () => {
  expect(formatPercent(0, { nonZero: true })).toBe('under 1%');
});

test('nonZero changes nothing when the whole percent is not 0', () => {
  expect(formatPercent(34, { nonZero: true })).toBe('34%');
  expect(formatPercent(-20, { nonZero: true })).toBe('−20%');
});

test.each([33.5, NaN, Infinity])('throws on %p: the domain rounds', (p) => {
  expect(() => formatPercent(p)).toThrow();
});
