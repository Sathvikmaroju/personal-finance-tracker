/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { colorTokens, PALETTES, radius, space, typeTokens, type ColorTokens } from '../tokens';
import { contrastRatio } from '../contrast';

const PROTOTYPE = path.resolve(
  __dirname,
  '../../../../../docs/design/prototype/Personal Finance App.dc.html',
);

type Mode = 'light' | 'dark';

function camel(prop: string): string {
  return prop.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
}

/** Reads the 16 `[data-palette=...][data-theme...]` blocks from the prototype. */
function parsePrototype(): Record<string, Record<Mode, Record<string, string>>> {
  const html = fs.readFileSync(PROTOTYPE, 'utf8');
  const out: Record<string, Record<Mode, Record<string, string>>> = {};
  const re = /\[data-palette="([a-z]+)"\]\[data-theme(?:="(dark)")?\]\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const [, palette, dark, body] = m;
    const props: Record<string, string> = {};
    for (const decl of body.split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      props[camel(decl.slice(2, i).trim())] = decl.slice(i + 1).trim();
    }
    (out[palette] ??= {} as Record<Mode, Record<string, string>>)[dark ? 'dark' : 'light'] = props;
  }
  return out;
}

const proto = parsePrototype();
const MODES: Mode[] = ['light', 'dark'];
const pairs = PALETTES.flatMap((p) => MODES.map((mode) => [p, mode] as const));

describe('colour tokens match the prototype (the oracle)', () => {
  it('the prototype holds 8 palettes in light and dark', () => {
    expect(Object.keys(proto).sort()).toEqual([...PALETTES].sort());
    for (const p of PALETTES) expect(Object.keys(proto[p]).sort()).toEqual(['dark', 'light']);
  });

  it.each(pairs)('%s %s equals the prototype property by property', (palette, mode) => {
    const { toastAction, ...fromCode } = colorTokens[palette][mode];
    expect(typeof toastAction).toBe('string');
    expect(fromCode).toEqual(proto[palette][mode]);
  });

  it('has no n300 token (FX-35) and has the doc 13 type, space and radius tokens', () => {
    for (const [p, mode] of pairs) expect(colorTokens[p][mode]).not.toHaveProperty('n300');
    expect(typeTokens.display.size).toBe(40);
    expect(typeTokens.hero.size).toBe(36);
    expect(typeTokens.stat.size).toBe(19);
    expect(space).toEqual(expect.objectContaining({ 4: 4, 16: 16, 48: 48 }));
    expect(radius).toEqual({ sm: 8, md: 12, lg: 20 });
  });
});

describe('contrastRatio (WCAG 2.x)', () => {
  it('is 21 for black on white and 1 for equal colours, in either order', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });
});

describe('doc 13 §8 audit over all 16 pairs (D-04)', () => {
  const rows: string[] = [];
  const check = (
    palette: string,
    mode: string,
    label: string,
    fg: string,
    bg: string,
    min: number,
  ): void => {
    const r = contrastRatio(fg, bg);
    rows.push(`${palette} ${mode} | ${label} | ${r.toFixed(2)} | min ${min} | ${r >= min ? 'ok' : 'FAIL'}`);
    expect({ palette, mode, label, pass: r >= min, ratio: Number(r.toFixed(2)) }).toEqual(
      expect.objectContaining({ pass: true }),
    );
  };

  it.each(pairs)('%s %s passes every audited pair', (palette, mode) => {
    const t: ColorTokens = colorTokens[palette][mode];
    for (const text of ['n900', 'n800', 'n600', 'n500'] as const) {
      for (const bg of ['bg', 'surface'] as const) {
        check(palette, mode, `${text} on ${bg}`, t[text], t[bg], 4.5);
      }
    }
    check(palette, mode, 'onAccent on acc600', t.onAccent, t.acc600, 4.5);
    check(palette, mode, 'onCrit on crit', t.onCrit, t.crit, 4.5);
    check(palette, mode, 'toastAction on n900', t.toastAction, t.n900, 4.5);
    check(palette, mode, 'n0 on n900', t.n0, t.n900, 4.5);
    check(palette, mode, 'acc600 on surface', t.acc600, t.surface, 4.5);
    for (const [fg, bgTok] of [
      ['pos', 'posBg'],
      ['att', 'attBg'],
      ['crit', 'critBg'],
    ] as const) {
      check(palette, mode, `${fg} on surface`, t[fg], t.surface, 4.5);
      check(palette, mode, `${fg} on ${bgTok}`, t[fg], t[bgTok], 4.5);
    }
    // Disabled date-day text (doc 13 §8): drawn in n500 on surface, floor 3.0.
    check(palette, mode, 'disabled day (n500) on surface', t.n500, t.surface, 3.0);
  });

  afterAll(() => {
    if (process.env.PRINT_AUDIT) console.log(rows.join('\n'));
  });
});
