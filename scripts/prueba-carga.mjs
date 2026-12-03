/**
 * Prueba de velocidad y saturación acotada, sin dependencias externas.
 *
 * Uso:
 *   node scripts/prueba-carga.mjs --url https://ejemplo.com/ --peticiones 200 --concurrencia 20
 *   node scripts/prueba-carga.mjs --url http://localhost:3001/api/health --peticiones 500 \
 *     --concurrencia 25 --ip-aleatoria
 *
 * Opciones:
 *   --url             URL a probar (obligatoria).
 *   --peticiones      Total de peticiones (por defecto 100).
 *   --concurrencia    Peticiones simultáneas (por defecto 10).
 *   --metodo          GET | POST | PUT | PATCH | DELETE (por defecto GET).
 *   --cabecera        "Nombre: valor"; se puede repetir.
 *   --cuerpo          Cuerpo de la petición (texto).
 *   --cuerpo-archivo  Archivo con el cuerpo. En PowerShell evita que se
 *                     eliminen las comillas del JSON al pasarlo como argumento.
 *   --sufijo-aleatorio Reemplaza {{aleatorio}} en el cuerpo por un valor único
 *                     por petición (para no chocar con bloqueos por correo).
 *   --timeout         Milisegundos por petición (por defecto 20000).
 *   --calentamiento   Peticiones previas no medidas (por defecto 5).
 *   --ip-aleatoria    Envía X-Forwarded-For distinto en cada petición. Sirve
 *                     para medir capacidad local sin chocar con el límite de
 *                     120 peticiones/minuto por IP. NO usar contra producción.
 *   --permitir       Códigos HTTP que no cuentan como error (p. ej. 429).
 *   --depurar        Imprime el cuerpo de la primera respuesta 4xx/5xx.
 *
 * Salida: p50, p90, p95, p99, mínimo, máximo, media, RPS, distribución de
 * estados y tasa de error. Código de salida 1 si hay errores de red.
 */
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

function leerArgumentos(argv) {
  const opciones = {
    url: null,
    peticiones: 100,
    concurrencia: 10,
    metodo: 'GET',
    cabeceras: {},
    cuerpo: undefined,
    cuerpoArchivo: undefined,
    sufijoAleatorio: false,
    timeout: 20000,
    calentamiento: 5,
    ipAleatoria: false,
    permitir: new Set(),
    depurar: false,
  };

  const argumentos = argv.slice(2);
  for (let i = 0; i < argumentos.length; i += 1) {
    const clave = argumentos[i];
    const valor = argumentos[i + 1];
    switch (clave) {
      case '--url':
        opciones.url = valor;
        i += 1;
        break;
      case '--peticiones':
        opciones.peticiones = Number(valor);
        i += 1;
        break;
      case '--concurrencia':
        opciones.concurrencia = Number(valor);
        i += 1;
        break;
      case '--metodo':
        opciones.metodo = String(valor).toUpperCase();
        i += 1;
        break;
      case '--cabecera': {
        const separador = String(valor).indexOf(':');
        if (separador <= 0) throw new Error(`Cabecera inválida: ${valor}`);
        opciones.cabeceras[String(valor).slice(0, separador).trim()] = String(
          valor,
        )
          .slice(separador + 1)
          .trim();
        i += 1;
        break;
      }
      case '--cuerpo':
        opciones.cuerpo = valor;
        i += 1;
        break;
      case '--cuerpo-archivo':
        opciones.cuerpoArchivo = valor;
        i += 1;
        break;
      case '--sufijo-aleatorio':
        opciones.sufijoAleatorio = true;
        break;
      case '--timeout':
        opciones.timeout = Number(valor);
        i += 1;
        break;
      case '--calentamiento':
        opciones.calentamiento = Number(valor);
        i += 1;
        break;
      case '--ip-aleatoria':
        opciones.ipAleatoria = true;
        break;
      case '--permitir':
        opciones.permitir.add(Number(valor));
        i += 1;
        break;
      case '--depurar':
        opciones.depurar = true;
        break;
      default:
        throw new Error(`Opción desconocida: ${clave}`);
    }
  }

  if (opciones.cuerpoArchivo) {
    opciones.cuerpo = readFileSync(opciones.cuerpoArchivo, 'utf8');
  }

  if (!opciones.url) throw new Error('Falta --url');
  if (!Number.isInteger(opciones.peticiones) || opciones.peticiones < 1) {
    throw new Error('--peticiones debe ser un entero positivo');
  }
  if (!Number.isInteger(opciones.concurrencia) || opciones.concurrencia < 1) {
    throw new Error('--concurrencia debe ser un entero positivo');
  }
  return opciones;
}

function ipAleatoria() {
  const octeto = () => Math.floor(Math.random() * 254) + 1;
  return `10.${octeto()}.${octeto()}.${octeto()}`;
}

function percentil(ordenados, p) {
  if (ordenados.length === 0) return 0;
  const indice = Math.min(
    ordenados.length - 1,
    Math.max(0, Math.ceil((p / 100) * ordenados.length) - 1),
  );
  return ordenados[indice];
}

const opciones = leerArgumentos(process.argv);

async function peticion() {
  const cabeceras = { ...opciones.cabeceras };
  if (opciones.ipAleatoria) cabeceras['X-Forwarded-For'] = ipAleatoria();
  if (opciones.cuerpo !== undefined && !cabeceras['Content-Type']) {
    cabeceras['Content-Type'] = 'application/json';
  }
  const cuerpo =
    opciones.sufijoAleatorio && opciones.cuerpo !== undefined
      ? opciones.cuerpo.replace(
          /\{\{aleatorio\}\}/g,
          `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        )
      : opciones.cuerpo;

  const inicio = performance.now();
  try {
    const respuesta = await fetch(opciones.url, {
      method: opciones.metodo,
      headers: cabeceras,
      body: cuerpo,
      redirect: 'manual',
      signal: AbortSignal.timeout(opciones.timeout),
    });
    // Consumir el cuerpo mide el tiempo real de transferencia, no solo TTFB.
    const textoRespuesta = await respuesta.text();
    if (opciones.depurar && respuesta.status >= 400) {
      console.log(
        `\n[depurar] ${respuesta.status} ${textoRespuesta.slice(0, 500)}`,
      );
      opciones.depurar = false;
    }
    return {
      ms: performance.now() - inicio,
      estado: respuesta.status,
      error: null,
    };
  } catch (error) {
    if (opciones.depurar) {
      console.error('\n[depurar] error de red:', error);
      opciones.depurar = false;
    }
    return {
      ms: performance.now() - inicio,
      estado: 0,
      error: error instanceof Error ? error.name : String(error),
    };
  }
}

async function tanda(total, concurrencia, registrar) {
  let siguiente = 0;
  async function trabajador() {
    while (true) {
      const indice = siguiente;
      siguiente += 1;
      if (indice >= total) return;
      const resultado = await peticion();
      registrar(resultado, indice);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrencia, total) }, () => trabajador()),
  );
}

function resumen(nombre, latencias, estados, errores, duracionMs) {
  const ordenados = [...latencias].sort((a, b) => a - b);
  const suma = ordenados.reduce((total, valor) => total + valor, 0);
  const erroresHttp = [...estados.entries()]
    .filter(([estado]) => estado === 0 || (estado >= 400 && !opciones.permitir.has(estado)))
    .reduce((total, [, veces]) => total + veces, 0);
  const total = ordenados.length;
  const rps = total / (duracionMs / 1000);

  console.log(`\n=== ${nombre} ===`);
  console.log(`Peticiones:     ${total}`);
  console.log(`Duración:       ${duracionMs.toFixed(0)} ms`);
  console.log(`RPS:            ${rps.toFixed(1)}`);
  console.log(`Latencia media: ${(suma / Math.max(1, total)).toFixed(1)} ms`);
  console.log(`p50:            ${percentil(ordenados, 50).toFixed(1)} ms`);
  console.log(`p90:            ${percentil(ordenados, 90).toFixed(1)} ms`);
  console.log(`p95:            ${percentil(ordenados, 95).toFixed(1)} ms`);
  console.log(`p99:            ${percentil(ordenados, 99).toFixed(1)} ms`);
  console.log(`Mín / Máx:      ${percentil(ordenados, 0).toFixed(1)} / ${percentil(ordenados, 100).toFixed(1)} ms`);
  console.log(
    `Estados:        ${
      [...estados.entries()]
        .sort(([a], [b]) => a - b)
        .map(([estado, veces]) => `${estado || 'red'}=${veces}`)
        .join(' ') || 'sin datos'
    }`,
  );
  console.log(
    `Tasa de error:  ${((erroresHttp / Math.max(1, total)) * 100).toFixed(1)} %`,
  );
  if (errores.size > 0) {
    console.log(
      `Errores de red: ${[...errores.entries()]
        .map(([tipo, veces]) => `${tipo}=${veces}`)
        .join(' ')}`,
    );
  }

  return { total, erroresHttp, erroresRed: errores.size };
}

const estados = new Map();
const errores = new Map();
const latencias = [];
const erroresRed = new Set();

console.log(`Probando ${opciones.metodo} ${opciones.url}`);
console.log(
  `Peticiones=${opciones.peticiones} concurrencia=${opciones.concurrencia} calentamiento=${opciones.calentamiento}`,
);

if (opciones.calentamiento > 0) {
  await tanda(opciones.calentamiento, Math.min(opciones.concurrencia, opciones.calentamiento), () => {});
}

const inicio = performance.now();
await tanda(opciones.peticiones, opciones.concurrencia, (resultado) => {
  latencias.push(resultado.ms);
  estados.set(resultado.estado, (estados.get(resultado.estado) ?? 0) + 1);
  if (resultado.error) {
    errores.set(resultado.error, (errores.get(resultado.error) ?? 0) + 1);
    erroresRed.add(resultado.error);
  }
});
const duracion = performance.now() - inicio;

const resumenFinal = resumen(
  `${opciones.metodo} ${opciones.url}`,
  latencias,
  estados,
  errores,
  duracion,
);

process.exitCode = resumenFinal.erroresRed > 0 ? 1 : 0;
