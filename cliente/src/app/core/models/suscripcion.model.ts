export interface PlanPlataforma {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  precioMensual: number;
  moneda: string;
  periodo: string;
  etiqueta: string;
  destacado: boolean;
  incluye: string[];
}

export interface CheckoutCreado {
  checkoutUrl: string;
  referencia: string;
  suscripcionId: string;
  pagoId: string;
  montoCentavos: number;
}

export interface ResultadoPago {
  estado: 'aprobado' | 'pendiente' | 'fallido';
  mensaje: string;
  referencia: string;
  plan: string;
  monto: number;
  moneda: string;
}

/** Estado del plan de la empresa (prueba, pagado, cortesía o vencido). */
export interface EstadoAcceso {
  tipo: 'prueba' | 'pagado' | 'cortesia' | 'sin_plan';
  plan: { codigo: string; nombre: string } | null;
  venceEl: string | null;
  bloqueaEl: string | null;
  diasRestantes: number | null;
  enGracia: boolean;
  bloqueado: boolean;
}

/** Compra del plan desde la página pública (antes de crear la empresa). */
export interface CompraPublica {
  estado: 'aprobado' | 'pendiente' | 'fallido';
  referencia: string;
  email: string;
  usada: boolean;
  plan: { codigo: string; nombre: string; precioMensual: number };
}

/** Cobro automático mensual con tarjeta guardada en Wompi. */
export interface EstadoRenovacion {
  activo: boolean;
  tarjeta: { marca: string; ultimos4: string; expMes: string; expAnio: string; titular: string } | null;
  plan: { codigo: string; nombre: string; precioMensual: number } | null;
  proximoCobro: string | null;
  fallosSeguidos: number;
  ultimoError: string | null;
}

export interface FormularioRenovacion {
  llavePublica: string;
  apiBase: string;
  enlaceReglamento: string;
  enlaceDatosPersonales: string;
}

export interface ResultadoCobro {
  estado: 'aprobado' | 'pendiente' | 'rechazado';
  mensaje: string;
  referencia: string;
}

export interface ActivarRenovacion {
  tokenTarjeta: string;
  marca: string;
  ultimos4: string;
  expMes: string;
  expAnio: string;
  titular: string;
  planCodigo: string;
  autorizaCobro: boolean;
  aceptaWompi: boolean;
}
