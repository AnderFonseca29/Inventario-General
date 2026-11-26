/**
 * Node 26 no expone `localStorage` en el entorno de pruebas de Vitest, mientras
 * que Node 24 (CI) sí lo hace. Las pruebas de sesión y consentimiento limpian
 * ese almacenamiento en `beforeEach`; este polyfill en memoria las mantiene
 * ejecutables en ambos runtimes sin cambiar el comportamiento de la app.
 */
type Almacenamiento = {
  readonly length: number;
  clear(): void;
  getItem(clave: string): string | null;
  key(indice: number): string | null;
  removeItem(clave: string): void;
  setItem(clave: string, valor: string): void;
};

if (typeof globalThis.localStorage === 'undefined') {
  const datos = new Map<string, string>();
  const memoria: Almacenamiento = {
    get length() {
      return datos.size;
    },
    clear() {
      datos.clear();
    },
    getItem(clave) {
      return datos.has(clave) ? (datos.get(clave) as string) : null;
    },
    key(indice) {
      return [...datos.keys()][indice] ?? null;
    },
    removeItem(clave) {
      datos.delete(clave);
    },
    setItem(clave, valor) {
      datos.set(clave, String(valor));
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: memoria,
    configurable: true,
  });
}
