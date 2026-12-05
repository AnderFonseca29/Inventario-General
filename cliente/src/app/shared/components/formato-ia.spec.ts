import { interpretarRespuesta, segmentar } from './formato-ia';

describe('interpretarRespuesta', () => {
  it('convierte títulos, viñetas y pasos sin dejar asteriscos ni guiones', () => {
    const bloques = interpretarRespuesta(
      [
        '**Qué es un cargue**',
        'Es la mercancía que entregas a un vendedor.',
        '',
        '**Cómo crearlo**',
        '1. Ve a **Cargues** → **Nuevo cargue**.',
        '2. Elige el vendedor.',
        '---',
        '- Productos activos: 2',
        '- Agotados: 0',
        '',
        '_Respuesta generada con el motor local._',
      ].join('\n'),
    );

    expect(bloques.map((b) => b.tipo)).toEqual([
      'titulo',
      'parrafo',
      'titulo',
      'pasos',
      'lista',
      'nota',
    ]);
    expect(bloques[0]).toEqual({ tipo: 'titulo', texto: 'Qué es un cargue' });
    const pasos = bloques[3];
    expect(pasos.tipo === 'pasos' && pasos.items.length).toBe(2);
    expect(pasos.tipo === 'pasos' && pasos.items[0]).toEqual([
      { texto: 'Ve a ', fuerte: false },
      { texto: 'Cargues', fuerte: true },
      { texto: ' → ', fuerte: false },
      { texto: 'Nuevo cargue', fuerte: true },
      { texto: '.', fuerte: false },
    ]);

    const visible = JSON.stringify(bloques);
    expect(visible).not.toContain('**');
    expect(visible).not.toContain('---');
  });

  it('elimina restos de formato sueltos', () => {
    expect(segmentar('Stock *bajo* en `bodega`')).toEqual([
      { texto: 'Stock bajo en bodega', fuerte: false },
    ]);
  });
});
