-- Base D1 del servicio de terreno: cuentas, sesiones, pautas, registro de fotos y avances.
-- Se aplica con:
--   npx wrangler d1 execute terreno-quempin --remote --config servicio/wrangler.toml --file servicio/esquema.sql

CREATE TABLE IF NOT EXISTS usuarios (
  usuario         TEXT PRIMARY KEY,   -- en minúsculas: «ev», «emerson»
  nombre          TEXT NOT NULL,      -- «Eric Vergara»
  iniciales       TEXT NOT NULL,      -- las de la Planificación: «EV» o «x-emerson»
  rol             TEXT NOT NULL CHECK (rol IN ('tecnico', 'ingeniero', 'administrador')),
  hash            TEXT NOT NULL,      -- PBKDF2-SHA256, base64url
  sal             TEXT NOT NULL,
  iteraciones     INTEGER NOT NULL,
  activo          INTEGER NOT NULL DEFAULT 1,
  vence_cuenta    TEXT,               -- contratistas: desde ese momento la cuenta no sirve
  vence_clave     TEXT NOT NULL,      -- 60 días desde el último cambio
  cambiar_clave   INTEGER NOT NULL DEFAULT 1,  -- 1 después de un alta o un reseteo
  intentos        INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta TEXT,
  creado          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sesiones (
  id          TEXT PRIMARY KEY,       -- sha256 del token: el token mismo no se guarda
  usuario     TEXT NOT NULL REFERENCES usuarios (usuario),
  dispositivo TEXT,
  creada      TEXT NOT NULL,
  vence       TEXT NOT NULL,
  revocada    TEXT
);

CREATE INDEX IF NOT EXISTS sesiones_usuario ON sesiones (usuario);

-- (2026-12-30) Quién es, en esta app, cada cuenta Microsoft 365 del Portal (docs/ingreso-portal.md).
CREATE TABLE IF NOT EXISTS cuentas_portal (
  correo  TEXT PRIMARY KEY,           -- en minúsculas
  usuario TEXT NOT NULL UNIQUE REFERENCES usuarios (usuario)
);

-- (2026-12-28) Las pautas, el registro de cada foto y los avances también viven aquí.
-- En SharePoint quedan solo las imágenes. Este archivo se puede aplicar de nuevo sin perder datos.

CREATE TABLE IF NOT EXISTS pautas (
  clave          TEXT PRIMARY KEY,    -- «req:256» o «pau:<id>». No cambia nunca
  req            TEXT UNIQUE,         -- N° de requerimiento, que puede llegar después
  titulo         TEXT NOT NULL,
  lugar          TEXT NOT NULL DEFAULT '',
  estado         TEXT NOT NULL CHECK (estado IN ('borrador', 'publicada', 'cerrada')),
  version        INTEGER NOT NULL,    -- sube en cada cambio: dos personas no se pisan
  contenido      TEXT NOT NULL,       -- JSON que edita el ingeniero
  publicado      TEXT,                -- JSON que ven los celulares
  publicada      TEXT,
  creado         TEXT NOT NULL,
  creado_por     TEXT NOT NULL,
  modificado     TEXT NOT NULL,
  modificado_por TEXT NOT NULL
);

-- Modalidad: si la clave está aquí, la pauta es el programa de un contrato y se trabaja por ciclos.
CREATE TABLE IF NOT EXISTS contratos (
  clave    TEXT PRIMARY KEY
);

-- Cada ciclo es una pauta propia (título = nombre del ciclo), con su informe y su factura.
CREATE TABLE IF NOT EXISTS ciclos (
  clave    TEXT PRIMARY KEY,          -- la de la pauta del ciclo
  contrato TEXT NOT NULL,             -- la del programa
  mes      TEXT NOT NULL              -- AAAA-MM: de aquí sale qué toca según la periodicidad
);

CREATE INDEX IF NOT EXISTS ciclos_contrato ON ciclos (contrato);

-- (2026-12-30) Proyectos eliminados en la oficina. La pauta, sus fotos y sus avances siguen en la base: se pueden
-- recuperar, y lo que un celular tenga por subir igual llega. Mientras está aquí, la pauta suelta su N°.
CREATE TABLE IF NOT EXISTS eliminadas (
  clave TEXT PRIMARY KEY,
  req   TEXT,                         -- el N° que tenía, para devolvérselo
  con   TEXT,                         -- en un ciclo, el contrato con el que se eliminó
  por   TEXT NOT NULL,
  t     TEXT NOT NULL
);

-- Datos del requerimiento para el informe (cliente, RUT, N° Doc.…). Aparte de «pautas» a propósito:
-- lo que ven los celulares nunca lee esta tabla.
CREATE TABLE IF NOT EXISTS fichas (
  clave          TEXT PRIMARY KEY,    -- la de la pauta
  req            TEXT,                -- de qué N° se trajo «quempin»
  quempin        TEXT,                -- JSON tal como lo entregó Quempin la última vez
  traida         TEXT,
  propios        TEXT NOT NULL DEFAULT '{}',  -- JSON con lo que escribió un ingeniero: manda sobre lo anterior
  modificado     TEXT,
  modificado_por TEXT
);

CREATE TABLE IF NOT EXISTS fotos (
  id          TEXT PRIMARY KEY,       -- el UUID que crea el celular
  clave       TEXT NOT NULL,
  tarea       TEXT,                   -- NULL: sin ítem
  visita      TEXT NOT NULL,          -- AAAA-MM-DD, hora local del celular
  momento     TEXT NOT NULL,          -- antes, durante, despues, otro o vacío
  autor       TEXT NOT NULL,
  dispositivo TEXT,
  tomada      TEXT NOT NULL,          -- UTC
  origen      TEXT NOT NULL,
  comentario  TEXT NOT NULL DEFAULT '',
  archivo     TEXT NOT NULL,          -- id del archivo en SharePoint
  url         TEXT,
  recibida    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS fotos_clave ON fotos (clave, tarea);

CREATE TABLE IF NOT EXISTS eventos (
  id       TEXT PRIMARY KEY,          -- el UUID que crea el celular
  tipo     TEXT NOT NULL,             -- avance, foto (cambia momento o comentario), borrar, reporte, unidad (su identificador), revision, revision-foto, entrega
  clave    TEXT NOT NULL,
  tarea    TEXT,
  visita   TEXT,
  datos    TEXT NOT NULL,             -- JSON
  por      TEXT NOT NULL,
  t        TEXT NOT NULL,             -- cuándo se hizo en el celular (UTC)
  recibido TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS eventos_clave ON eventos (clave, tipo, tarea);
