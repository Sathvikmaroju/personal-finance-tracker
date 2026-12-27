import { render, screen } from '@testing-library/react-native';
import { ICON_KEYS } from '../../../domain/icons';
// The glyph is hidden from the accessibility tree on purpose, so queries must include hidden elements.
const glyph = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });

import { DRAWN_GLYPHS, Icon, resolveGlyph } from '../Icon';

describe('Icon', () => {
  it.each(ICON_KEYS.filter((k) => k !== 'tag'))('draws its own glyph for the %s key', async (key) => {
    await render(<Icon name={key} size={20} color="#000000" />);
    expect(glyph(`icon-${key}`)).toBeOnTheScreen();
  });

  it('draws the other glyph for tag, as doc 03 says', async () => {
    await render(<Icon name="tag" size={20} color="#000000" />);
    expect(glyph('icon-other')).toBeOnTheScreen();
  });

  it('draws the other glyph for an unknown name', async () => {
    await render(<Icon name="no_such_icon" size={20} color="#000000" />);
    expect(glyph('icon-other')).toBeOnTheScreen();
    expect(resolveGlyph('constructor')).toBe('other');
  });

  it.each(['tab_home', 'tab_transactions', 'tab_reports', 'tab_settings', 'all', 'chevron_back', 'chevron_right', 'plus', 'close', 'check'])('draws the %s glyph', async (name) => {
    await render(<Icon name={name} size={21} color="#000000" strokeWidth={1.7} />);
    expect(glyph(`icon-${name}`)).toBeOnTheScreen();
  });

  it('covers every ICON_KEYS key except tag', () => {
    for (const key of ICON_KEYS) expect(key === 'tag' || DRAWN_GLYPHS.includes(key)).toBe(true);
  });

  it('hides the glyph from the accessibility tree', async () => {
    await render(<Icon name="food" size={20} color="#000000" />);
    expect(glyph('icon-food').props.accessibilityElementsHidden).toBe(true);
  });
});
