export interface ReporteResumen {
  productosActivos: number;
  productosAgotados: number;
  productosPorReponer: number;
  ordenesEnProceso: number;
  documentosBorrador: number;
  carguesBorrador: number;
  valorInventario: number;
  unidadesInventario: number;
}

export interface ReporteInventarioProducto {
  productoId: string;
  sku: string;
  nombre: string;
  cantidad: number;
  valor: number;
}

export interface ReporteInventarioBodega {
  bodegaId: string;
  nombre: string;
  cantidad: number;
  valor: number;
}

export interface ReporteInventario {
  porProducto: ReporteInventarioProducto[];
  porBodega: ReporteInventarioBodega[];
  totalValor: number;
}

export interface ReporteMovimiento {
  tipo: string;
  movimientos: number;
  cantidad: number;
}

export interface ReporteOrdenEstado {
  estado: string;
  ordenes: number;
  cantidadPlanificada: number;
  cantidadProducida: number;
}

export interface ReporteProduccion {
  ordenes: ReporteOrdenEstado[];
}

export interface RangoFechas {
  desde?: string;
  hasta?: string;
}
