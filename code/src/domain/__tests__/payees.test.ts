import { normalizePayeeName, validatePayeeName } from '../payees';

test('FX-44: case, edge spaces and inner spaces fold to one key', () => {
  const key = normalizePayeeName('fresh mart');
  expect(normalizePayeeName('  Fresh   Mart ')).toBe(key);
  expect(normalizePayeeName('FRESH MART')).toBe(key);
  expect(key).toBe('fresh mart');
});

test('punctuation is stripped (doc 03)', () => {
  expect(normalizePayeeName('Swiggy!')).toBe('swiggy');
  expect(normalizePayeeName('D-Mart')).toBe('dmart');
  expect(normalizePayeeName('  Big   Bazaar ')).toBe('big bazaar');
  expect(normalizePayeeName('Joe’s')).toBe('joes');
});

test('accents are not folded', () => {
  expect(normalizePayeeName('Café')).toBe('café');
});

test('a name of only punctuation falls back to the lowercased, collapsed name', () => {
  expect(normalizePayeeName('  !!!  ')).toBe('!!!');
  expect(normalizePayeeName('? ?')).toBe('? ?');
});

test('a name in another script is kept, not emptied', () => {
  expect(normalizePayeeName('  किराना  ')).toBe('किराना');
});

test('validatePayeeName: 1 to 60 characters', () => {
  expect(validatePayeeName('a')).toBeNull();
  expect(validatePayeeName('a'.repeat(60))).toBeNull();
  expect(validatePayeeName('a'.repeat(61))).toMatchObject({ rule: 'payee_name_length', field: 'payeeName' });
  expect(validatePayeeName('   ')).toMatchObject({ rule: 'payee_name_length' });
});

test('length counts code points and ignores edge spaces', () => {
  expect(validatePayeeName(`  ${'😀'.repeat(60)}  `)).toBeNull();
});
