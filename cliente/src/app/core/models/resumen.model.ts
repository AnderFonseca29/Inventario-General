export interface ResumenConteo {
  estado: string;
  cantidad: number;
}

export interface ResumenCargue {
  id: string;
  consecutivo: string;
  estado: string;
  totalCosto: number;
  items: number;
  creadoEn: string;
  confirmadoEn: string | null;
}

export interface ResumenMembresia {
  id: string;
  cliente: string;
  plan: string;
  estado: string;
  fechaFin: string;
  creadoEn: string;
}

export interface MiResumen {
  cargues: {
    total: number;
    porEstado: ResumenConteo[];
    recientes: ResumenCargue[];
  };
  membresias: {
    total: number;
    activas: number;
    porEstado: ResumenConteo[];
    recientes: ResumenMembresia[];
  };
}
