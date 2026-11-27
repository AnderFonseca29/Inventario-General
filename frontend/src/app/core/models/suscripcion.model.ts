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
