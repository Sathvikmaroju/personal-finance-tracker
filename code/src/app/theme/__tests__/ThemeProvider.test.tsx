import { render } from '@testing-library/react-native';
import { colorTokens } from '../tokens';
import { ThemeProvider, useTheme, type Theme } from '../ThemeProvider';

type Sink = { theme?: Theme };

function Probe({ sink }: { sink: Sink }): null {
  sink.theme = useTheme();
  return null;
}

describe('ThemeProvider', () => {
  it('gives a child the sage light tokens by default', async () => {
    const sink: Sink = {};
    await render(
      <ThemeProvider>
        <Probe sink={sink} />
      </ThemeProvider>,
    );
    expect(sink.theme?.palette).toBe('sage');
    expect(sink.theme?.mode).toBe('light');
    expect(sink.theme?.colors).toEqual(colorTokens.sage.light);
  });

  it('gives the emerald dark tokens when asked', async () => {
    const sink: Sink = {};
    await render(
      <ThemeProvider palette="emerald" theme="dark">
        <Probe sink={sink} />
      </ThemeProvider>,
    );
    expect(sink.theme?.palette).toBe('emerald');
    expect(sink.theme?.mode).toBe('dark');
    expect(sink.theme?.colors).toEqual(colorTokens.emerald.dark);
  });
});
