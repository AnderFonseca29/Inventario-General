import { estadoStock, puntoReorden } from './stock';

describe('stock', () => {
  it('usa el punto de reorden propio cuando existe', () => {
    expect(puntoReorden(12, 5)).toBe(12);
    expect(puntoReorden('7.5', 5)).toBe(7.5);
  });

  it('cae al umbral general cuando el producto no define uno', () => {
    expect(puntoReorden(0, 5)).toBe(5);
    expect(puntoReorden(null, 5)).toBe(5);
    expect(puntoReorden(undefined, 8)).toBe(8);
    expect(puntoReorden('no-numero', 3)).toBe(3);
  });

  it('acepta un Decimal de Prisma (cualquier objeto con toString)', () => {
    expect(puntoReorden({ toString: () => '20' }, 5)).toBe(20);
  });

  it('clasifica el estado del stock', () => {
    expect(estadoStock(0, 5)).toBe('agotado');
    expect(estadoStock(-1, 5)).toBe('agotado');
    expect(estadoStock(5, 5)).toBe('bajo');
    expect(estadoStock(6, 5)).toBe('normal');
  });
});
