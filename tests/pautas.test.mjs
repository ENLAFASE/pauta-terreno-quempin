// Las rutas de verdad (servicio/src/index.js) sobre una base SQLite en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validarEvento, normalizarContenido } from '../servicio/src/pautas.js';
import { avanceTarea, resumir, revisionDe, leerLista, copiarGrupos, buscar } from '../app/pauta.js';
import { montar } from './apoyo.mjs';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const contenido = () => ({ grupos: [{ id: 'grupoa1', nombre: 'Sala', tareas: [
  { id: 'tareaa1', nombre: 'Quemador', fotosMin: 2 }, { id: 'tareaa2', nombre: 'Bomba' }] }] });

async function publicada(m, req = '256') {
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Obra', lugar: 'X', req, contenido: contenido() });
  return (await m.pedir('ip', 'POST', `/api/pautas/${encodeURIComponent(pauta.clave)}/publicar`, { version: 1 })).pauta;
}

test('un técnico no puede crear, editar, publicar ni descargar el respaldo', async () => {
  const m = await montar();
  const p = await publicada(m);
  const ruta = `/api/pautas/${encodeURIComponent(p.clave)}`;
  for (const [metodo, r, c] of [['GET', '/api/pautas'], ['POST', '/api/pautas', { titulo: 'x' }], ['GET', ruta], ['PUT', ruta, {}],
    ['POST', `${ruta}/publicar`, { version: 2 }], ['POST', `${ruta}/cerrar`, { version: 2 }], ['GET', '/api/respaldo']]) {
    assert.equal((await m.pedir('tp', metodo, r, c)).estado, 403, `${metodo} ${r}`);
  }
  assert.equal((await m.pedir('nadie', 'GET', '/api/proyectos')).estado, 401);
});

test('cualquier técnico ve lo publicado, y solo lo publicado', async () => {
  const m = await montar();
  const p = await publicada(m);
  await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Borrador' });
  const c = p.contenido;
  c.grupos[0].tareas[0].nombre = 'Cambio sin publicar';
  assert.equal((await m.pedir('ip', 'PUT', '/api/pautas/req%3A256', { version: p.version, titulo: 'Obra', req: '256', contenido: c })).pauta.sinPublicar, true);
  for (const u of ['tp', 'op']) {
    const { proyectos } = await m.pedir(u, 'GET', '/api/proyectos');
    assert.deepEqual(proyectos.map((x) => x.titulo), ['Obra']);
    assert.equal(proyectos[0].grupos[0].tareas[0].nombre, 'Quemador');
  }
  await m.pedir('ip', 'POST', '/api/pautas/req%3A256/cerrar', { version: 3 });
  assert.equal((await m.pedir('tp', 'GET', '/api/proyectos')).proyectos.length, 0);
});

test('dos personas reportan el mismo ítem: se suman las fotos y vale la última marca', async () => {
  const m = await montar();
  const { clave } = await publicada(m);
  assert.equal((await m.foto('tp', uuid(1), clave, 'tareaa1')).archivo, 'nuevo');
  assert.equal((await m.foto('op', uuid(2), clave, 'tareaa1')).archivo, 'nuevo');
  assert.equal((await m.foto('tp', uuid(1), clave, 'tareaa1')).archivo, 'existia');
  assert.equal(m.subidas.length, 2, 'el reintento no vuelve a SharePoint');
  assert.match(m.subidas[0], /Prueba\/req-256\/2026-12-28\/20261228-100000_TP_/);
  const marca = (u, n, estado, t, motivo) => m.pedir(u, 'PUT', `/api/eventos/${uuid(n)}`, { tipo: 'avance', clave, tarea: 'tareaa1', estado, motivo, t });
  await marca('op', 11, 'realizada', '2026-12-28T15:00:00Z');
  // Llega tarde, pero se hizo antes: no gana.
  await marca('tp', 12, 'no-aplica', '2026-12-28T14:00:00Z', 'no hay');
  assert.equal((await marca('op', 11, 'realizada', '2026-12-28T15:00:00Z')).estado, 'existia');
  const a = (await m.pedir('tp', 'GET', '/api/proyectos')).proyectos[0].avance;
  assert.equal(a.tareas.tareaa1.fotos, 2);
  assert.equal(a.tareas.tareaa1.estado, 'realizada');
  assert.equal(a.tareas.tareaa1.por, 'OP');
  const r = await m.pedir('op', 'GET', `/api/proyectos/${encodeURIComponent(clave)}/registro`);
  assert.deepEqual(r.fotos.map((f) => f.autor).sort(), ['OP', 'TP']);
  assert.equal(r.eventos.length, 2);
});

test('el momento y el comentario se cambian foto por foto, aunque los cambios lleguen desordenados', async () => {
  const m = await montar();
  const { clave } = await publicada(m);
  await m.foto('tp', uuid(1), clave, 'tareaa1');
  const cambio = (u, n, t, datos) => m.pedir(u, 'PUT', `/api/eventos/${uuid(n)}`, { tipo: 'foto', clave, foto: uuid(1), t, ...datos });
  const ver = async () => { const f = (await m.pedir('op', 'GET', `/api/proyectos/${encodeURIComponent(clave)}/registro`)).fotos[0]; return [f.momento, f.comentario]; };
  await cambio('tp', 11, '2026-12-28T13:05:00.000Z', { momento: 'despues' });
  await cambio('tp', 12, '2026-12-28T13:06:00.000Z', { comentario: 'Con hollín' });
  await cambio('tp', 13, '2026-12-28T13:04:00.000Z', { momento: 'durante' });
  assert.deepEqual(await ver(), ['despues', 'Con hollín']);
  await cambio('tp', 14, '2026-12-28T13:07:00.000Z', { momento: '' });
  assert.deepEqual(await ver(), ['', 'Con hollín']);
  assert.equal((await cambio('op', 15, '2026-12-28T13:08:00.000Z', { momento: 'antes' })).estado, 403);
  assert.equal((await cambio('tp', 16, '2026-12-28T13:08:00.000Z', { momento: 'luego' })).estado, 400);
  assert.equal((await m.pedir('tp', 'PUT', `/api/eventos/${uuid(17)}`, { tipo: 'foto', clave, foto: uuid(9), t: '2026-12-28T13:08:00.000Z', momento: 'antes' })).estado, 404);
});

const evento = (m, u, n, clave, datos) => m.pedir(u, 'PUT', `/api/eventos/${uuid(n)}`, { clave, t: new Date().toISOString(), ...datos });
const verRegistro = (m, clave) => m.pedir('op', 'GET', `/api/proyectos/${encodeURIComponent(clave)}/registro`);
const verTarea = async (m, id) => avanceTarea((await m.pedir('tp', 'GET', '/api/proyectos')).proyectos[0].avance, id);
const pausa = () => new Promise((r) => { setTimeout(r, 5); });

test('una foto se elimina hasta que llega el reporte; después, solo la rechaza la oficina', async () => {
  const m = await montar();
  const { clave } = await publicada(m);
  for (const n of [1, 2]) await m.foto('tp', uuid(n), clave, 'tareaa1');
  assert.equal((await evento(m, 'op', 21, clave, { tipo: 'borrar', foto: uuid(1) })).estado, 403);
  assert.equal((await evento(m, 'tp', 22, clave, { tipo: 'borrar', foto: uuid(1) })).estado, 'nuevo');
  assert.equal(m.subidas.at(-1), 'borrar a1');
  assert.equal((await evento(m, 'tp', 22, clave, { tipo: 'borrar', foto: uuid(1) })).estado, 'existia');
  assert.equal((await m.foto('tp', uuid(1), clave, 'tareaa1')).archivo, 'eliminada'); // un reintento no la revive
  await evento(m, 'tp', 23, clave, { tipo: 'borrar', foto: uuid(5) }); // eliminada antes de llegar
  assert.equal((await m.foto('tp', uuid(5), clave, 'tareaa1')).archivo, 'eliminada');
  assert.equal((await verTarea(m, 'tareaa1')).fotos, 1);

  await pausa();
  await evento(m, 'tp', 24, clave, { tipo: 'reporte', visita: '2026-12-28' });
  assert.deepEqual([(await evento(m, 'tp', 25, clave, { tipo: 'borrar', foto: uuid(2) })).error, (await verRegistro(m, clave)).fotos[0].enviada], ['reportada', true]);
  await pausa();
  await m.foto('tp', uuid(3), clave, 'tareaa1'); // llegó después del reporte: todavía se puede
  assert.equal((await evento(m, 'tp', 26, clave, { tipo: 'borrar', foto: uuid(3) })).estado, 'nuevo');

  assert.equal((await evento(m, 'tp', 27, clave, { tipo: 'revision-foto', foto: uuid(2), estado: 'rechazada' })).estado, 403);
  await evento(m, 'ip', 28, clave, { tipo: 'revision-foto', foto: uuid(2), estado: 'rechazada', motivo: 'Borrosa' });
  assert.deepEqual((await verRegistro(m, clave)).fotos[0].rechazo, { por: 'IP', motivo: 'Borrosa' });
  assert.deepEqual([(await verTarea(m, 'tareaa1')).fotos, (await verTarea(m, 'tareaa1')).rechazadas], [0, 1]);
  await pausa();
  await evento(m, 'ip', 29, clave, { tipo: 'revision-foto', foto: uuid(2), estado: 'aceptada' });
  assert.equal((await verTarea(m, 'tareaa1')).fotos, 1);
});

test('la oficina rechaza, el técnico corrige y la oficina aprueba', async () => {
  const m = await montar();
  const { clave } = await publicada(m);
  const ver = async () => { const a = await verTarea(m, 'tareaa1'); return [a.estado, revisionDe(a)]; };
  await m.foto('tp', uuid(1), clave, 'tareaa1');
  await evento(m, 'tp', 31, clave, { tipo: 'avance', tarea: 'tareaa1', estado: 'realizada' });
  assert.deepEqual(await ver(), ['realizada', 'por-revisar']);
  assert.equal((await evento(m, 'tp', 32, clave, { tipo: 'revision', tarea: 'tareaa1', estado: 'aprobada', visto: { fotos: 1, marca: uuid(31) } })).estado, 403);
  assert.equal((await evento(m, 'ip', 33, clave, { tipo: 'revision', tarea: 'tareaa1', estado: 'rechazada' })).estado, 400); // sin decir por qué
  await evento(m, 'ip', 34, clave, { tipo: 'revision', tarea: 'tareaa1', estado: 'rechazada', comentario: 'Falta el después' });
  assert.deepEqual(await ver(), ['pendiente', 'rechazada']);
  // Una marca hecha sin señal, sin haber visto el rechazo, no lo tapa.
  await evento(m, 'op', 35, clave, { tipo: 'avance', tarea: 'tareaa1', estado: 'realizada' });
  assert.deepEqual(await ver(), ['pendiente', 'rechazada']);
  // Con el rechazo a la vista, la marca vuelve a la oficina.
  await pausa();
  await evento(m, 'tp', 36, clave, { tipo: 'avance', tarea: 'tareaa1', estado: 'realizada', vio: uuid(34) });
  assert.deepEqual(await ver(), ['realizada', 'por-revisar']);
  // Aprobar exige haber visto lo último.
  await m.foto('tp', uuid(2), clave, 'tareaa1');
  assert.equal((await evento(m, 'ip', 37, clave, { tipo: 'revision', tarea: 'tareaa1', estado: 'aprobada', visto: { fotos: 1, marca: uuid(36) } })).error, 'cambio');
  await evento(m, 'ip', 38, clave, { tipo: 'revision', tarea: 'tareaa1', estado: 'aprobada', visto: { fotos: 2, marca: uuid(36) } });
  assert.deepEqual(await ver(), ['realizada', 'aprobada']);
  await pausa();
  await evento(m, 'ip', 39, clave, { tipo: 'revision', tarea: 'tareaa1', estado: 'pendiente' });
  assert.deepEqual(await ver(), ['realizada', 'por-revisar']);
});

test('una foto nunca se pierde por un cambio de pauta, pero sí se rechaza un proyecto que no existe', async () => {
  const m = await montar();
  const { clave } = await publicada(m);
  assert.equal((await m.foto('tp', uuid(1), clave, 'yanoexiste')).estado, 200);
  assert.equal((await m.foto('tp', uuid(2), clave)).estado, 200);
  assert.equal((await m.foto('tp', uuid(3), 'prueba:fase0')).estado, 200, 'cola de la fase 0');
  assert.equal((await m.foto('tp', uuid(4), 'req:777')).estado, 404);
});

test('no se quita un ítem que ya tiene evidencia', async () => {
  const m = await montar();
  const p = await publicada(m);
  await m.foto('tp', uuid(1), p.clave, 'tareaa1');
  const guardar = (tareas) => m.pedir('ip', 'PUT', '/api/pautas/req%3A256', { version: p.version, titulo: 'Obra', req: '256',
    contenido: { grupos: [{ id: 'grupoa1', nombre: 'Sala', tareas }] } });
  const mal = await guardar([p.contenido.grupos[0].tareas[1]]);
  assert.equal(mal.error, 'con-evidencia');
  assert.deepEqual(mal.tareas, ['Quemador']);
  assert.equal((await guardar([p.contenido.grupos[0].tareas[0]])).estado, 200, 'el que no tiene evidencia sí');
});

test('dos ingenieros no se pisan, y el N° no se repite', async () => {
  const m = await montar();
  const p = await publicada(m);
  const cuerpo = { version: p.version, titulo: 'A', req: '256', contenido: p.contenido };
  assert.equal((await m.pedir('ip', 'PUT', '/api/pautas/req%3A256', cuerpo)).estado, 200);
  assert.equal((await m.pedir('ip', 'PUT', '/api/pautas/req%3A256', cuerpo)).error, 'version');
  assert.equal((await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'B', req: '256' })).error, 'req-ocupado');
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Sin número' });
  assert.match(pauta.clave, /^pau:[0-9a-f]{10}$/);
  const ruta = `/api/pautas/${encodeURIComponent(pauta.clave)}`;
  assert.equal((await m.pedir('ip', 'POST', `${ruta}/publicar`, { version: 1 })).error, 'sin-tareas');
  const luego = await m.pedir('ip', 'PUT', ruta, { version: 1, titulo: 'Sin número', req: '300', contenido: contenido() });
  assert.equal(luego.pauta.clave, pauta.clave, 'el N° llega después sin cambiar la clave');
  assert.equal(luego.pauta.req, '300');
});

test('validarEvento: motivo obligatorio y reloj adelantado', () => {
  const ahora = new Date('2026-12-28T12:00:00Z');
  const e = { tipo: 'avance', clave: 'req:1', tarea: 'tareaa1', estado: 'no-aplica', t: '2030-01-01T00:00:00Z' };
  assert.deepEqual(validarEvento(e, ahora).errores, ['motivo']);
  assert.equal(validarEvento({ ...e, motivo: 'no hay' }, ahora).evento.t, ahora.toISOString());
  assert.deepEqual(validarEvento({ tipo: 'reporte', clave: 'req:1', visita: 'hoy', t: ahora.toISOString() }, ahora).errores, ['visita']);
  assert.deepEqual(validarEvento(null).errores, ['evento']);
});

test('normalizarContenido: ids únicos, nombres obligatorios y campos conocidos', () => {
  const c = contenido();
  c.grupos[0].tareas[0].precio = 100;
  assert.equal('precio' in normalizarContenido(c).contenido.grupos[0].tareas[0], false);
  c.grupos[0].tareas[1].id = 'tareaa1';
  c.grupos[0].tareas[1].nombre = ' ';
  assert.deepEqual(normalizarContenido(c).errores, ['id', 'nombre']);
});

test('leerLista: numerada, con guiones y sin marcas', () => {
  const forma = (s) => leerLista(s).map((g) => [g.nombre, g.tareas.map((t) => t.nombre)]);
  assert.deepEqual(forma('1 Sala\n1.1 Quemador\n1.2. Bomba\n\n2) Radiadores\n- Purga'), [['Sala', ['Quemador', 'Bomba']], ['Radiadores', ['Purga']]]);
  assert.deepEqual(forma('Quemador\nBomba'), [['Trabajos', ['Quemador', 'Bomba']]]);
  assert.deepEqual(forma('1.1\tQuemador'), [['Trabajos', ['Quemador']]]);
  assert.deepEqual(forma('  '), []);
  assert.deepEqual(normalizarContenido({ grupos: leerLista('1 A\n1.1 B') }).errores, []);
});

test('el avance suma lo que falta subir y no cuenta lo que no aplica', () => {
  const g = contenido().grupos;
  g[0].tareas[1].fotosMin = 0;
  const servidor = { tareas: { tareaa1: { fotos: 1, estado: 'pendiente' } } };
  const fotos = [{ registro: { tarea: 'tareaa1' } }];
  const eventos = [{ evento: { tipo: 'avance', tarea: 'tareaa1', estado: 'realizada' } }, { evento: { tipo: 'avance', tarea: 'tareaa2', estado: 'no-aplica', motivo: 'x' } }];
  const r = resumir(g, (id) => avanceTarea(servidor, id, fotos, eventos));
  assert.deepEqual([r.total, r.realizadas, r.noAplica, r.fotos, r.faltanFotos, r.porcentaje], [1, 1, 1, 2, 0, 100]);
  assert.notEqual(copiarGrupos(g)[0].tareas[0].id, 'tareaa1');
  assert.equal(buscar([{ titulo: 'Mantención Ñuble', lugar: '', req: '9' }], 'mantencion nuble').length, 1);
});
