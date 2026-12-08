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
