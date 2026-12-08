import { IaService } from './ia.service';

/**
 * El asistente local reconoce preguntas de uso escritas como se escriben en
 * español, con signos de apertura y tildes.
 */
describe('IaService · guía de uso', () => {
  const tools = {
    ejecutar: jest.fn().mockResolvedValue({ ok: true, datos: {} }),
  };
  const acciones = { preparar: jest.fn() };
  const servicio = new IaService(
    {} as never,
    tools as never,
    acciones as never,
    {} as never,
    {} as never,
  );
  const responder = (mensaje: string) =>
    (
      servicio as unknown as {
        responderLocal: (ctx: unknown, m: string) => Promise<{ respuesta: string }>;
      }
    ).responderLocal({}, mensaje);

  beforeEach(() => tools.ejecutar.mockClear());

  it.each(['¿Cómo hago un cargue?', 'como hago un cargue', '  ¿CÓMO   hago un cargue?  '])(
    'explica los cargues ante «%s» sin consultar datos',
    async (mensaje) => {
      const { respuesta } = await responder(mensaje);
      expect(respuesta).toContain('Qué es un cargue');
      expect(tools.ejecutar).not.toHaveBeenCalled();
    },
  );

  it('responde la ayuda ante un saludo con signos', async () => {
    const { respuesta } = await responder('¡Hola!');
    expect(respuesta).toContain('Soy el asistente de Gestock');
  });
});
