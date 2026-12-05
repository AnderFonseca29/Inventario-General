import { plainToInstance, Type } from 'class-transformer';
import {
  IsEmail,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MinLength,
  ValidateNested,
  validate,
} from 'class-validator';
import { etiquetaCampo, excepcionValidacion, mensajesValidacion } from './mensajes-validacion';

class Linea {
  @IsUUID()
  productoId!: string;

  @IsNumber()
  @IsPositive()
  cantidad!: number;
}

class Documento {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsUUID()
  bodegaDestinoId?: string;

  @IsString()
  @MinLength(3, { message: 'Escribe al menos tres letras' })
  apodo!: string;

  @ValidateNested({ each: true })
  @Type(() => Linea)
  detalles!: Linea[];
}

async function mensajes(datos: Record<string, unknown>) {
  const errores = await validate(plainToInstance(Documento, datos), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return mensajesValidacion(errores);
}

const valido = {
  nombre: 'Bodega',
  email: 'a@b.co',
  apodo: 'abc',
  detalles: [{ productoId: '6f1e1b1e-1111-4a1a-9a1a-111111111111', cantidad: 2 }],
};

describe('mensajes de validación', () => {
  it('traduce longitudes y correos al español', async () => {
    const lista = await mensajes({ ...valido, nombre: 'B', email: 'no-es-correo' });
    expect(lista).toContain('El nombre debe tener al menos 2 caracteres');
    expect(lista).toContain('Escribe un correo válido, por ejemplo nombre@empresa.com');
  });

  it('nunca muestra el nombre técnico de un id', async () => {
    const lista = await mensajes({ ...valido, bodegaDestinoId: 'x' });
    expect(lista).toEqual(['Elige la bodega de destino de la lista']);
  });

  it('respeta los mensajes que ya están en español', async () => {
    const lista = await mensajes({ ...valido, apodo: 'a' });
    expect(lista).toEqual(['Escribe al menos tres letras']);
  });

  it('nombra la línea de los errores anidados', async () => {
    const lista = await mensajes({
      ...valido,
      detalles: [valido.detalles[0], { productoId: 'x', cantidad: -1 }],
    });
    expect(lista).toContain('Línea 2: Elige el producto de la lista');
    expect(lista).toContain('Línea 2: La cantidad debe ser mayor que cero');
  });

  it('explica los campos no permitidos sin jerga', async () => {
    const lista = await mensajes({ ...valido, esPropietario: true });
    expect(lista).toEqual([
      'La solicitud incluye un dato que no se puede modificar (esPropietario)',
    ]);
  });

  it('la excepción lleva un texto cuando hay un solo error', async () => {
    const errores = await validate(plainToInstance(Documento, { ...valido, nombre: 'B' }));
    const respuesta = excepcionValidacion(errores).getResponse() as { message: unknown };
    expect(respuesta.message).toBe('El nombre debe tener al menos 2 caracteres');
  });

  it('humaniza campos que no están en el diccionario', () => {
    expect(etiquetaCampo('zonaEntregaId')).toBe('el campo zona entrega');
  });
});
