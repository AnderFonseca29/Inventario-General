import { formatoDinero } from './formato';

describe('formatoDinero', () => {
  it('muestra pesos con separador de miles y sin decimales innecesarios', () => {
    expect(formatoDinero(67200)).toBe('$ 67.200');
    expect(formatoDinero('1250.5')).toBe('$ 1.250,5');
    expect(formatoDinero(null)).toBe('—');
    expect(formatoDinero('abc')).toBe('—');
  });
});
