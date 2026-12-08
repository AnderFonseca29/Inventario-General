export interface AuthenticatedUser {
  id: string;
  email: string;
  empresaId: string | null;
  esSuperAdmin: boolean;
  // Dueno de la empresa: unica cuenta que ve el modulo de membresias.
  esPropietario: boolean;
  permisos: string[];
  nombre?: string;
  rol?: string | null;
}

export interface SesionResponse {
  user: AuthenticatedUser;
}

/** El login con contraseña correcta pide un código enviado al correo. */
export interface DesafioSegundoFactor {
  requiereSegundoFactor: true;
  desafioId: string;
  destino: string;
  expiraEn: string;
}

export type ResultadoLogin =
  | { tipo: 'sesion'; user: AuthenticatedUser }
  | { tipo: 'segundo-factor'; desafio: DesafioSegundoFactor };

export interface CodigoEnviado {
  ok: true;
  destino: string;
  expiraEn: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Registro público de una empresa. El servidor decide rol, plan, propietario
 * y suscripción: aquí solo viajan los datos que captura el cliente.
 */
export interface RegistroRequest {
  razonSocial: string;
  nombre: string;
  nit?: string;
  matricula?: string;
  direccion: string;
  ciudad: string;
  departamento: string;
  representante: string;
  telefono?: string;
  correoDatos: string;
  sitioWeb?: string;
  nombreAdmin: string;
  email: string;
  password: string;
  codigoVerificacion: string;
  aceptaTerminos: boolean;
  versionLegal?: string;
  captchaToken?: string;
  /** Referencia de un plan pagado desde la página pública. */
  ordenPago?: string;
}
