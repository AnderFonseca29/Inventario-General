-- El seed historico fallaba y podia dejar el catalogo de permisos vacio;
-- entonces el rol Administrador se creaba sin permisos y el dueno de una
-- empresa entraba sin acceso real. Este migration lo repara y crea el rol
-- Propietario con acceso completo dentro de su propia empresa (nunca
-- esSuperAdmin: eso daria acceso a otras empresas).
INSERT INTO "permisos" ("id", "codigo", "nombre", "modulo", "createdAt")
VALUES
  (gen_random_uuid(), 'usuarios.ver', 'Ver usuarios', 'usuarios', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'usuarios.crear', 'Crear usuarios', 'usuarios', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'usuarios.editar', 'Editar usuarios', 'usuarios', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'usuarios.desactivar', 'Desactivar usuarios', 'usuarios', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'roles.ver', 'Ver roles', 'roles', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'roles.administrar', 'Administrar roles', 'roles', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'modulos.ver', 'Ver módulos', 'modulos', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'modulos.administrar', 'Administrar módulos de la empresa', 'modulos', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'empresa.configurar', 'Configurar empresa', 'empresa', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'catalogos.ver', 'Ver catálogos', 'catalogos', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'catalogos.administrar', 'Administrar catálogos', 'catalogos', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'inventario.ver', 'Ver inventario', 'inventario', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'inventario.operar', 'Registrar operaciones de inventario', 'inventario', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'inventario.confirmar', 'Confirmar documentos de inventario', 'inventario', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'inventario.anular', 'Anular documentos de inventario', 'inventario', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'inventario.ajustar', 'Registrar ajustes de inventario', 'inventario', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cargues.ver.propios', 'Ver cargues propios', 'cargues', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cargues.ver.todos', 'Ver todos los cargues', 'cargues', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cargues.crear', 'Crear cargues', 'cargues', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cargues.confirmar', 'Confirmar cargues', 'cargues', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cargues.anular', 'Anular cargues', 'cargues', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'botellones.registrar', 'Registrar movimientos de botellón', 'botellones', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'botellones.ver.propios', 'Ver botellones propios', 'botellones', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'botellones.ver.todos', 'Ver todos los botellones', 'botellones', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'botellones.conciliar', 'Conciliar botellones', 'botellones', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'botellones.resolver', 'Resolver diferencias de botellones', 'botellones', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'produccion.ver', 'Ver producción', 'produccion', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'produccion.operar', 'Operar producción', 'produccion', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'produccion.confirmar', 'Confirmar producción', 'produccion', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'mermas.registrar', 'Registrar mermas', 'mermas', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'mermas.aprobar', 'Aprobar mermas', 'mermas', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'membresia.ver', 'Ver clientes y membresías', 'membresia', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'membresia.administrar', 'Administrar clientes y planes de membresía', 'membresia', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'membresia.afiliar', 'Afiliar y renovar membresías', 'membresia', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'reportes.ver', 'Ver reportes', 'reportes', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'reportes.exportar', 'Exportar reportes', 'reportes', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'auditoria.ver', 'Ver auditoría', 'auditoria', CURRENT_TIMESTAMP)
ON CONFLICT ("codigo") DO UPDATE SET
  "nombre" = EXCLUDED."nombre",
  "modulo" = EXCLUDED."modulo";

-- Rol Propietario para cada empresa que ya exista (las nuevas lo crea el
-- servicio de aprovisionamiento).
INSERT INTO "roles" ("id", "empresaId", "nombre", "descripcion", "esSistema", "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  e."id",
  'Propietario',
  'Dueno de la empresa: acceso completo dentro de su empresa.',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "empresas" e
WHERE NOT EXISTS (
  SELECT 1 FROM "roles" r
  WHERE r."empresaId" = e."id" AND r."nombre" = 'Propietario'
);

-- Todos los permisos del catalogo para Propietario y Administrador.
INSERT INTO "rol_permisos" ("rolId", "permisoId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permisos" p
WHERE r."nombre" IN ('Propietario', 'Administrador')
ON CONFLICT DO NOTHING;

-- El creador de la empresa pasa a tener el rol mas alto disponible en ella.
INSERT INTO "usuario_roles" ("usuarioId", "rolId")
SELECT u."id", r."id"
FROM "usuarios" u
JOIN "roles" r
  ON r."empresaId" = u."empresaId" AND r."nombre" = 'Propietario'
WHERE u."esPropietario" = true
ON CONFLICT DO NOTHING;
