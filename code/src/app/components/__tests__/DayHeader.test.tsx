import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DayHeader } from '../DayHeader';

/** The strings of every node under the header, in order. */
const strings = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : ((node as { children?: unknown[] | null }).children ?? []).flatMap(strings);

it('without a total it renders the label only', async () => {
  await render(
    <ThemeProvider>
      <DayHeader label="Today" />
    </ThemeProvider>,
  );
  expect(screen.getByRole('header', { name: 'Today' })).toBeOnTheScreen();
  const tree = screen.toJSON() as unknown as { children: unknown[] };
  expect(tree.children).toHaveLength(1);
  expect(strings(tree)).toEqual(['Today']);
});
