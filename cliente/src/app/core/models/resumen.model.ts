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

export interface MiResumen {
  cargues: {
    total: number;
    porEstado: ResumenConteo[];
    recientes: ResumenCargue[];
  };
}
