import {
  paise,
  addMoney,
  subtractMoney,
  negateMoney,
  absMoney,
  sumMoney,
  compareMoney,
  isNegative,
  isZero,
  ZERO_MONEY,
  MoneyIntegrityError,
} from '../money';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test.each([NaN, 1.5, 0.1 + 0.2, Infinity, 1e21, Number.MAX_SAFE_INTEGER + 1])(
  'paise(%p) throws INV-15',
  (n) => {
    expect(() => paise(n)).toThrow(MoneyIntegrityError);
  },
);

test('the error names INV-15 and never the value', () => {
  try {
    paise(1.5);
    throw new Error('expected a throw');
  } catch (e) {
    expect(e).toBeInstanceOf(MoneyIntegrityError);
    expect((e as MoneyIntegrityError).rule).toBe('INV-15');
    expect((e as Error).message).toBe(
      'INV-15: paise produced a value that is not a safe whole number of paise',
    );
  }
  try {
    addMoney(paise(Number.MAX_SAFE_INTEGER), paise(1));
    throw new Error('expected a throw');
  } catch (e) {
    expect((e as Error).message).not.toMatch(/\d{3,}/); // no amount leaks into the message
  }
});

test('paise(-0) is 0, never -0', () => {
  expect(Object.is(paise(-0), 0)).toBe(true);
});

test('operations', () => {
  expect(addMoney(paise(10000000), paise(-300000))).toBe(9700000); // T-02: Bank ₹1,00,000 − ₹3,000
  expect(subtractMoney(paise(0), paise(1840000))).toBe(-1840000); // T-15 owed card
  expect(negateMoney(paise(5))).toBe(-5);
  expect(Object.is(negateMoney(paise(0)), 0)).toBe(true);
  expect(absMoney(paise(-1840000))).toBe(1840000);
  expect(sumMoney([])).toBe(ZERO_MONEY);
  expect(compareMoney(paise(1), paise(2))).toBe(-1);
  expect(compareMoney(paise(2), paise(2))).toBe(0);
  expect(compareMoney(paise(3), paise(2))).toBe(1);
  expect(isNegative(paise(-1))).toBe(true);
  expect(isZero(ZERO_MONEY)).toBe(true);
});

test('overflow past MAX_SAFE_INTEGER throws', () => {
  expect(() => addMoney(paise(Number.MAX_SAFE_INTEGER), paise(1))).toThrow(MoneyIntegrityError);
  expect(() => subtractMoney(paise(-Number.MAX_SAFE_INTEGER), paise(1))).toThrow(MoneyIntegrityError);
  expect(() => sumMoney([paise(Number.MAX_SAFE_INTEGER), paise(1)])).toThrow(MoneyIntegrityError);
});

test('operands are checked, not only results', () => {
  // 0.5 + 0.5 = 1 is a safe integer, so only an operand check can catch it.
  expect(() => addMoney(0.5 as never, 0.5 as never)).toThrow(MoneyIntegrityError);
  expect(() => compareMoney(0.5 as never, paise(1))).toThrow(MoneyIntegrityError);
  expect(() => isNegative(0.5 as never)).toThrow(MoneyIntegrityError);
  expect(() => isZero(NaN as never)).toThrow(MoneyIntegrityError);
});

test('T-94: sum of 10,000 random amounts equals the exact integer total', () => {
  const rnd = mulberry32(0x51664a58);
  const amounts = Array.from({ length: 10_000 }, () => paise(1 + Math.floor(rnd() * 10_000_000)));
  const exact = amounts.reduce((t, a) => t + BigInt(a), BigInt(0));
  expect(BigInt(sumMoney(amounts))).toBe(exact);
});
