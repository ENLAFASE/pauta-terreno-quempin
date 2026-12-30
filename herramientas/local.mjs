// Todo en este PC, sin tocar la nube: el servicio de verdad (wrangler dev) con una base local,
// un SharePoint falso que guarda las fotos en .simulador/sharepoint/ y las páginas.
//
//   npm run local               conserva lo que hiciste la vez anterior
//   npm run local -- --limpio   borra .simulador/ y parte con los proyectos de ejemplo
//
// Oficina: http://localhost:5173/app/oficina/   oficina / oficina12345
// App:     http://localhost:5173/app/           prueba / prueba12345 · otra / otra12345
// SharePoint caído: POST http://localhost:8788/modo con {"modo":"caido"} (o "normal").

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashClave, nuevaSal, ITERACIONES } from '../servicio/src/cuentas.js';
import { PLANTILLAS } from '../app/oficina/plantillas.js';
import { copiarGrupos, leerLista } from '../app/pauta.js';
import { texto } from './cuentas.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SIM = join(RAIZ, '.simulador');
const FOTOS = join(SIM, 'sharepoint');
const WRANGLER = join(RAIZ, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const CONFIG = ['--config', join(RAIZ, 'servicio', 'wrangler.toml'), '--persist-to', join(SIM, 'base')];

if (process.argv.includes('--limpio')) rmSync(SIM, { recursive: true, force: true });
const nueva = !existsSync(join(SIM, 'base'));
mkdirSync(FOTOS, { recursive: true });

function aplicar(archivo) {
  const r = spawnSync(process.execPath, [WRANGLER, 'd1', 'execute', 'terreno-quempin', '--local', ...CONFIG, '--file', archivo, '-y'], { cwd: RAIZ, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`No se pudo preparar la base local:\n${r.stdout}${r.stderr}`);
}

async function semilla() {
  const ahora = new Date().toISOString();
  const sql = [];
  for (const [usuario, nombre, iniciales, rol] of [
    ['oficina', 'Ingeniera de prueba', 'IP', 'ingeniero'], ['jefa', 'Administradora de prueba', 'AP', 'administrador'],
    ['prueba', 'Técnico de prueba', 'TP', 'tecnico'], ['otra', 'Otra persona', 'OP', 'tecnico'],
  ]) {
    const sal = nuevaSal();
    sql.push(`INSERT INTO usuarios (usuario, nombre, iniciales, rol, hash, sal, iteraciones, vence_clave, cambiar_clave, creado) VALUES (${[
      usuario, nombre, iniciales, rol, await hashClave(`${usuario}12345`, sal), sal].map(texto).join(', ')}, ${ITERACIONES}, '2099-01-01T00:00:00.000Z', 0, '${ahora}');`);
  }
  const sala = leerLista(`1 Sala de calderas
1.1 Desmontar y limpiar el quemador
1.2 Reemplazar electrodos de encendido
1.3 Medir gases de combustión
2 Red de agua caliente
2.1 Cambiar la bomba de recirculación
2.2 Purgar radiadores del segundo piso`);
  sala[0].tareas[0].fotosMin = 2;
  sala[0].tareas[0].indicaciones = 'Cerrar el gas antes de abrir. Foto del cabezal antes y después.';
  sala[1].tareas[0].cantidad = '1 un.';
  for (const [clave, req, titulo, lugar, estado, grupos] of [
    ['req:9001', '9001', 'Mantención de marmitas, Casino Ejemplo', 'Comuna Inventada', 'publicada', copiarGrupos(PLANTILLAS[0].grupos)],
    ['req:9002', '9002', 'Sala de calderas, Escuela Ejemplo', 'Ciudad Inventada', 'publicada', sala],
    ['pau:ejemplo001', null, 'Proyecto en preparación', '', 'borrador', leerLista('1 Visita\n1.1 Levantamiento en terreno')],
  ]) {
    const c = texto(JSON.stringify({ grupos }));
    const publica = estado === 'publicada';
    sql.push(`INSERT INTO pautas VALUES (${[clave, req, titulo, lugar, estado].map(texto).join(', ')}, 1, ${c}, ${publica ? `${c}, '${ahora}'` : 'NULL, NULL'}, '${ahora}', 'IP', '${ahora}', 'IP');`);
  }
  const archivo = join(SIM, 'semilla.sql');
  writeFileSync(archivo, sql.join('\n'));
  return archivo;
}

// ---------- SharePoint falso: lo justo de Graph que usa servicio/src/graph.js ----------

let modo = 'normal';
const indice = join(SIM, 'archivos.json');
const archivos = existsSync(indice) ? JSON.parse(readFileSync(indice, 'utf8')) : {};

const cuerpo = async (req) => { const p = []; for await (const c of req) p.push(c); return Buffer.concat(p); };

const sharepoint = createServer(async (req, res) => {
  const json = (estado, x) => { res.writeHead(estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
  const bytes = await cuerpo(req);
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/modo') { modo = JSON.parse(bytes).modo; console.log(`SharePoint falso: ${modo}`); return json(200, { modo }); }
  if (modo === 'caido') return json(503, { error: 'caído a propósito' });
  if (url.pathname.endsWith('/token')) return json(200, { access_token: 'falso', expires_in: 3600 });
  const publicado = /^\/drives\/falso\/items\/falso:\/publicado\/([^/]+):\/content$/.exec(url.pathname);
  if (publicado) return INTERCAMBIO[publicado[1]] ? json(200, { esquema: 'quempin.intercambio/1', datos: INTERCAMBIO[publicado[1]] }) : json(404, {});
  const borrar = req.method === 'DELETE' && /\/items\/([^/]+)$/.exec(url.pathname);
  if (borrar) {
    const ruta = archivos[borrar[1]];
    if (!ruta) return json(404, {});
    rmSync(join(FOTOS, ruta), { force: true });
    delete archivos[borrar[1]];
    writeFileSync(indice, JSON.stringify(archivos));
    console.log(`Foto eliminada: ${ruta}`);
    res.writeHead(204);
    return res.end();
  }
  const item = /\/items\/([^/]+)\/(thumbnails\/0\/medium\/)?content$/.exec(url.pathname);
  if (item) {
    const ruta = archivos[item[1]];
    if (!ruta) return json(404, {});
    res.writeHead(200, { 'content-type': 'image/jpeg' });
    return res.end(readFileSync(join(FOTOS, ruta)));
  }
  const m = /\/drive\/root:\/(.+?)(:\/content)?$/.exec(url.pathname);
  if (!m) return json(404, {});
  const ruta = decodeURIComponent(m[1]);
  const destino = resolve(FOTOS, ruta);
  if (!destino.startsWith(FOTOS + sep)) return json(400, {});
  const id = createHash('sha1').update(ruta).digest('hex').slice(0, 20);
  if (req.method === 'GET') return existsSync(destino) ? json(200, { id, webUrl: null }) : json(404, {});
  if (existsSync(destino)) return json(409, { error: { code: 'nameAlreadyExists' } });
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, bytes);
  archivos[id] = ruta;
  writeFileSync(indice, JSON.stringify(archivos));
  console.log(`Foto en SharePoint falso: ${ruta}`);
  return json(201, { id, webUrl: null });
});

// ---------- Intercambio falso: los archivos que publica Quempin, con datos inventados ----------

const EXPORT_TOKEN = 'token-local-de-prueba-para-el-procesador'; // solo existe en este PC
const INTERCAMBIO = {
  'requerimientos.json': { requerimientos: [
    { numero: 9003, titulo: 'Reparación de caldera, Liceo Ejemplo', ubicacion: 'Comuna Inventada', referencia: 'Reparación de caldera de calefacción', cliente: 'Liceo Ejemplo',
      estado: 'Adjudicado', tipoInforme: 'Informe técnico de mantenimiento correctivo', direccionCliente: 'Calle Inventada 123', contactoCliente: 'Encargada de prueba, +56 9 0000 0000' },
    { numero: 9004, titulo: 'Requerimiento con la forma de 2026', ubicacion: 'Ciudad Inventada', referencia: '1234-57-LE26', cliente: null, estado: 'Adjudicado' },
  ] },
  'proyectos.json': { proyectos: [{ req: '9003', apodo: 'Caldera Liceo' }] },
  'documentos-comerciales.json': { documentos: [] },
  'licitaciones.json': { licitaciones: [{ req: 9004, comprador: 'MUNICIPALIDAD INVENTADA' }] },
  'contrapartes.json': { clientes: [{ razon_social: 'Liceo Ejemplo', rut: '99999999-9' }, { razon_social: 'Municipalidad Inventada', rut: '88888888-8' }] },
};

// ---------- Páginas ----------

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const paginas = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  let ruta = normalize(join(RAIZ, decodeURIComponent(pathname)));
  // Solo app/: en la raíz del repo hay cuentas y secretos locales.
  if (!ruta.startsWith(join(RAIZ, 'app'))) { res.writeHead(302, { location: '/app/' }); return res.end(); }
  if (existsSync(ruta) && statSync(ruta).isDirectory()) {
    if (!pathname.endsWith('/')) { res.writeHead(302, { location: `${pathname}/` }); return res.end(); }
    ruta = join(ruta, 'index.html');
  }
  if (!existsSync(ruta)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': `${TIPOS[extname(ruta)] || 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store' });
  return res.end(readFileSync(ruta));
});

for (const [servidor, puerto] of [[sharepoint, 8788], [paginas, 5173]]) {
  servidor.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `El puerto ${puerto} está ocupado: ¿ya está abierto en otra terminal?` : e);
    process.exit(1);
  });
  servidor.listen(puerto, '127.0.0.1');
}

console.log(nueva ? 'Preparando la base local con proyectos de ejemplo…' : 'Usando la base local que ya existía…');
aplicar(join(RAIZ, 'servicio', 'esquema.sql'));
if (nueva) aplicar(await semilla());

const servicio = spawn(process.execPath, [WRANGLER, 'dev', ...CONFIG, '--local', '--ip', '127.0.0.1', '--port', '8787',
  '--var', 'GRAPH_URL:http://127.0.0.1:8788', '--var', 'LOGIN_URL:http://127.0.0.1:8788', '--var', 'SITIO_ID:falso', '--var', 'TENANT_ID:falso', '--var', 'CLIENT_ID:falso',
  '--var', 'INTERCAMBIO_DRIVE:falso', '--var', 'INTERCAMBIO_CARPETA:falso', '--var', 'OFICINA_URL:http://localhost:5173/app/oficina/', '--var', `EXPORT_TOKEN:${EXPORT_TOKEN}`, '--show-interactive-dev-session=false'],
{ cwd: RAIZ, stdio: ['ignore', 'pipe', 'inherit'] });
servicio.stdout.on('data', (d) => {
  if (/Ready on/.test(d)) {
    console.log(`
Listo. Para terminar: Ctrl+C

  Oficina  http://localhost:5173/app/oficina/   oficina / oficina12345
  App      http://localhost:5173/app/           prueba / prueba12345
  Requerimientos de ejemplo para crear proyectos: 9003 y 9004
  Avances para el Portal: http://localhost:8787/api/export con «Authorization: Bearer ${EXPORT_TOKEN}»
`);
  } else if (/error/i.test(d)) process.stdout.write(d);
});
// En Windows, matar solo a wrangler deja vivo a workerd ocupando el puerto (pasó el 2026-11-10).
const terminar = () => {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(servicio.pid), '/T', '/F']);
  else servicio.kill();
  process.exit(0);
};
servicio.on('exit', (c) => { console.error(`El servicio se detuvo (${c}).`); process.exit(1); });
process.on('SIGINT', terminar);
process.on('SIGTERM', terminar);
