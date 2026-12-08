import { interpretarComando } from './ia-comandos';
import { leerNumero } from './ia-acciones.service';

describe('leerNumero (formato colombiano)', () => {
  it.each([
    ['3.500', 3500],
    ['$ 12.000', 12000],
    ['2,5', 2.5],
    ['1.250,75', 1250.75],
    ['1,000', 1000],
    ['10', 10],
    ['-3', -3],
    ['0.5', 0.5],
  ])('%s → %d', (texto, esperado) => {
    expect(leerNumero(texto)).toBe(esperado);
  });

  it('rechaza texto sin dígitos', () => {
    expect(leerNumero('mucho')).toBeUndefined();
  });
});

describe('interpretarComando', () => {
  it('crea un producto con precio, costo y punto de reorden', () => {
    expect(
      interpretarComando(
        'Crea el producto Arroz 500 g con precio 3.500 y costo 2.800 y stock mínimo 10',
      ),
    ).toEqual({
      tipo: 'crear_producto',
      args: { nombre: 'Arroz 500 g', precioVenta: '3.500', costo: '2.800', stockMinimo: '10' },
    });
  });

  it('crea un producto solo con nombre', () => {
    expect(interpretarComando('agrega un nuevo producto llamado "Jabón Rey"')).toEqual({
      tipo: 'crear_producto',
      args: { nombre: 'Jabón Rey' },
    });
  });

  it('crea una bodega y una categoría', () => {
    expect(interpretarComando('crea la bodega Norte')).toEqual({
      tipo: 'crear_bodega',
      args: { nombre: 'Norte' },
    });
    expect(interpretarComando('Crea una bodega de vendedor llamada Ruta 5')?.args).toMatchObject({
      tipo: 'VENDEDOR',
    });
    expect(interpretarComando('crear categoría Aseo')).toEqual({
      tipo: 'crear_categoria',
      args: { nombre: 'Aseo' },
    });
  });

  it('registra una entrada con bodega y costo', () => {
    expect(
      interpretarComando('Registra una entrada de 20 Arroz 500 g en Principal a 2.800'),
    ).toEqual({
      tipo: 'crear_documento',
      args: {
        tipo: 'ENTRADA',
        bodega: 'Principal',
        lineas: [{ producto: 'Arroz 500 g', cantidad: '20', costoUnitario: '2.800' }],
        confirmar: false,
      },
    });
  });

  it('registra una salida y la confirma', () => {
    const comando = interpretarComando(
      'haz una salida de 3 unidades de Aceite en la bodega Principal y confírmala',
    );
    expect(comando?.tipo).toBe('crear_documento');
    expect(comando?.args).toMatchObject({
      tipo: 'SALIDA',
      bodega: 'Principal',
      lineas: [{ producto: 'Aceite', cantidad: '3' }],
      confirmar: true,
    });
  });

  it('traslada entre bodegas', () => {
    expect(interpretarComando('Traslada 5 Arroz 500 g de Principal a Norte')).toEqual({
      tipo: 'crear_documento',
      args: {
        tipo: 'TRANSFERENCIA',
        bodega: 'Principal',
        bodegaDestino: 'Norte',
        lineas: [{ producto: 'Arroz 500 g', cantidad: '5' }],
        confirmar: false,
      },
    });
  });

  it('ajusta a una cantidad final', () => {
    expect(interpretarComando('Ajusta el stock de Arroz en Principal a 12')).toEqual({
      tipo: 'crear_documento',
      args: {
        tipo: 'AJUSTE',
        modoAjuste: 'fijar',
        bodega: 'Principal',
        lineas: [{ producto: 'Arroz', cantidad: '12' }],
        confirmar: false,
      },
    });
  });

  it('cambia el precio de un producto', () => {
    expect(interpretarComando('cambia el precio de Arroz 500 g a 3.900')).toEqual({
      tipo: 'actualizar_producto',
      args: { producto: 'Arroz 500 g', precioVenta: '3.900' },
    });
    expect(interpretarComando('sube el punto de reorden del producto Aceite a 15')).toEqual({
      tipo: 'actualizar_producto',
      args: { producto: 'Aceite', stockMinimo: '15' },
    });
  });

  it('desactiva un producto', () => {
    expect(interpretarComando('desactiva el producto Galletas')).toEqual({
      tipo: 'actualizar_producto',
      args: { producto: 'Galletas', activo: false },
    });
  });

  it('confirma un documento y completa los ceros', () => {
    expect(interpretarComando('confirma el documento ent-3')).toEqual({
      tipo: 'confirmar_documento',
      args: { consecutivo: 'ENT-000003' },
    });
  });

  it('reporta una incidencia urgente', () => {
    expect(
      interpretarComando('Reporta una incidencia urgente: la nevera no enfría')?.args,
    ).toMatchObject({
      prioridad: 'ALTA',
    });
    expect(interpretarComando('reporta una incidencia: la nevera no enfría')).toEqual({
      tipo: 'crear_incidencia',
      args: {
        titulo: 'la nevera no enfría',
        descripcion: 'la nevera no enfría',
        prioridad: 'MEDIA',
      },
    });
  });

  it('marca notificaciones como leídas', () => {
    expect(interpretarComando('marca todas las notificaciones como leídas')?.tipo).toBe(
      'marcar_notificaciones_leidas',
    );
  });

  it('no confunde preguntas con órdenes', () => {
    expect(interpretarComando('¿Cómo registro una entrada?')).toBeNull();
    expect(interpretarComando('¿Qué debo reponer?')).toBeNull();
    expect(interpretarComando('¿Cuánto vendí este mes?')).toBeNull();
    expect(interpretarComando('existencias por bodega')).toBeNull();
  });
});

describe('completarPendiente', () => {
  const { completarPendiente } =
    jest.requireActual<typeof import('./ia-comandos')>('./ia-comandos');
  const entrada = {
    tipo: 'crear_documento' as const,
    args: { tipo: 'ENTRADA', lineas: [{ producto: 'Arroz', cantidad: '20' }], confirmar: true },
    campo: 'bodega',
  };

  it('completa la bodega con la opción elegida', () => {
    expect(completarPendiente(entrada, 'Bodega principal')?.args).toEqual({
      ...entrada.args,
      bodega: 'Bodega principal',
    });
  });

  it('usa el código cuando la opción lo trae', () => {
    const r = completarPendiente(
      { ...entrada, campo: 'lineas.0.producto' },
      'Arroz premium 1 kg (PRD-000003)',
    );
    expect((r?.args.lineas as { producto: string }[])[0].producto).toBe('PRD-000003');
  });

  it('entiende el tipo de documento', () => {
    expect(completarPendiente({ ...entrada, campo: 'tipo' }, 'Traslado')?.args.tipo).toBe(
      'TRANSFERENCIA',
    );
  });

  it('ignora preguntas nuevas', () => {
    expect(completarPendiente(entrada, '¿Qué debo reponer?')).toBeNull();
  });

  it('crea la bodega sin nombre y luego lo pide', () => {
    expect(interpretarComando('crea la bodega')).toEqual({
      tipo: 'crear_bodega',
      args: { nombre: undefined },
    });
  });
});
