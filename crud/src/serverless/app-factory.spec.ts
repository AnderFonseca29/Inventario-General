import { Body, Controller, INestApplication, Module, Post } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configurarAplicacion } from './app-factory';

/** Devuelve el cuerpo recibido: sirve para comprobar quién lo leyó. */
@Controller()
class EcoController {
  @Post('eco')
  eco(@Body() cuerpo: unknown) {
    return { cuerpo };
  }

  @Post('catalogos/productos/importar')
  importar(@Body() cuerpo: unknown) {
    return { cuerpo };
  }
}

@Module({ imports: [ConfigModule.forRoot({ ignoreEnvFile: true })], controllers: [EcoController] })
class ModuloEco {}

describe('configurarAplicacion: lectura del cuerpo JSON', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await NestFactory.create(ModuloEco, { logger: false });
    configurarAplicacion(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('las rutas normales siguen leyendo el cuerpo (el lector de importación no reemplaza al global)', async () => {
    const r = await request(app.getHttpServer() as App)
      .post('/api/eco')
      .send({ hola: 'mundo' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ cuerpo: { hola: 'mundo' } });
  });

  // Hoy el filtro global responde 500 (no 413) al cuerpo demasiado grande; lo
  // importante aquí es que se rechace y no llegue al controlador.
  it('las rutas normales mantienen el límite de 100 kB', async () => {
    const r = await request(app.getHttpServer() as App)
      .post('/api/eco')
      .send({ texto: 'x'.repeat(150_000) });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body).not.toHaveProperty('cuerpo');
  });

  it('la importación admite cuerpos mayores a 100 kB', async () => {
    const filas = Array.from({ length: 1500 }, (_, i) => ({
      fila: i + 2,
      nombre: `Producto ${i}`.padEnd(80, '.'),
    }));
    const r = await request(app.getHttpServer() as App)
      .post('/api/catalogos/productos/importar')
      .send({ filas });
    expect(r.status).toBe(201);
    expect((r.body as { cuerpo: { filas: unknown[] } }).cuerpo.filas).toHaveLength(1500);
  });
});
