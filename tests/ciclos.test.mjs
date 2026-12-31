// Las dos modalidades: trabajo único con varias jornadas y técnicos, y contrato por ciclos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './apoyo.mjs';
import { tareasQueTocan, etapaDe, resumir, avanceTarea, buscar } from '../app/pauta.js';
import { armarInforme, fechasDe, datosDeFicha, crearDocx, leerEquipos, escribirEquipos, resumenEstados, historialHasta } from '../app/oficina/informe.js';

const uuid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const ruta = (clave) => `/api/pautas/${encodeURIComponent(clave)}`;
const PROGRAMA = { grupos: [
  { id: 'calderaa', nombre: 'Caldera', cada: 3, tareas: [{ id: 'quemador', nombre: 'Quemador' }, { id: 'pruebahh', nombre: 'Prueba hidráulica', cada: 12 }] },
  { id: 'salaaaaa', nombre: 'Sala', tareas: [{ id: 'limpieza', nombre: 'Limpieza' }] }] };

async function conContrato() {
  const m = await montar();
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Contrato Ejemplo', lugar: 'X', req: '700', contrato: true, contenido: PROGRAMA });
  const ciclo = (nombre, mes, tareas) => m.pedir('ip', 'POST', `${ruta(pauta.clave)}/ciclos`, { nombre, mes, tareas });
  const accion = async (clave, que) => { const { pauta: p } = await m.pedir('ip', 'GET', ruta(clave)); return m.pedir('ip', 'POST', `${ruta(clave)}/${que}`, { version: p.version }); };
  let n = 100;
  const evento = (u, clave, e) => m.pedir(u, 'PUT', `/api/eventos/${uuid(++n)}`, { clave, t: new Date().toISOString(), ...e });
  return { ...m, contrato: pauta, ciclo, accion, evento };
}

test('cada ciclo es una pauta propia: el avance de uno no aparece en otro', async () => {
  const m = await conContrato();
  assert.equal(m.contrato.esContrato, true);
  const a = (await m.ciclo('Marzo 2027', '2027-03', ['quemador', 'limpieza'])).pauta;
  const b = (await m.ciclo('Junio 2027', '2027-06', ['quemador'])).pauta;
  assert.match(a.clave, /^pau:700-2027-03-/);
  assert.deepEqual(a.contenido.grupos.map((g) => [g.nombre, g.cada, g.tareas.map((t) => t.id)]), [['Caldera', undefined, ['quemador']], ['Sala', undefined, ['limpieza']]]);
  await m.accion(a.clave, 'publicar');
  await m.accion(b.clave, 'publicar');
  await m.foto('tp', uuid(1), a.clave, 'quemador');
  await m.evento('tp', a.clave, { tipo: 'avance', tarea: 'quemador', estado: 'realizada' });
  const { proyectos } = await m.pedir('tp', 'GET', '/api/proyectos');
  assert.deepEqual(proyectos.map((p) => [p.titulo, p.ciclo, p.req, p.avance.tareas.quemador?.fotos || 0]), [['Contrato Ejemplo', 'Marzo 2027', '700', 1], ['Contrato Ejemplo', 'Junio 2027', '700', 0]]);
  assert.equal(buscar(proyectos, '700 junio').length, 1);
});

test('un ciclo repetido, sin mes o en algo que no es contrato no se crea', async () => {
  const m = await conContrato();
  const [x, y] = await Promise.all([m.ciclo('Marzo', '2027-03', []), m.ciclo('Marzo', '2027-03', [])]);
  assert.deepEqual([x.estado, y.estado].sort(), [200, 409]);
  assert.equal((await m.ciclo('', '2027-13', [])).estado, 400);
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Único' });
  assert.equal((await m.pedir('ip', 'POST', `${ruta(pauta.clave)}/ciclos`, { nombre: 'x', mes: '2027-01', tareas: [] })).error, 'no-es-contrato');
  assert.equal((await m.pedir('tp', 'POST', `${ruta(m.contrato.clave)}/ciclos`, {})).estado, 403);
});

test('el programa no se publica y no se cierra con ciclos en terreno', async () => {
  const m = await conContrato();
  assert.equal((await m.accion(m.contrato.clave, 'publicar')).error, 'es-contrato');
  const { pauta } = await m.ciclo('Marzo', '2027-03', ['limpieza']);
  await m.accion(pauta.clave, 'publicar');
  assert.equal((await m.accion(m.contrato.clave, 'cerrar')).error, 'ciclos-abiertos');
  await m.accion(pauta.clave, 'cerrar');
  assert.equal((await m.accion(m.contrato.clave, 'cerrar')).pauta.estado, 'cerrada');
  assert.equal((await m.ciclo('Abril', '2027-04', [])).error, 'contrato-cerrado');
  assert.equal((await m.accion(m.contrato.clave, 'reabrir')).pauta.estado, 'borrador');
});

test('la modalidad se corrige solo antes de usar el proyecto', async () => {
  const m = await conContrato();
  const cambia = (clave, contrato) => m.pedir('ip', 'POST', `${ruta(clave)}/modalidad`, { contrato });
  assert.equal((await cambia(m.contrato.clave, false)).pauta.esContrato, false);
  assert.equal((await cambia(m.contrato.clave, true)).pauta.esContrato, true);
  const { pauta } = await m.ciclo('Marzo', '2027-03', []);
  assert.equal((await cambia(m.contrato.clave, false)).error, 'en-uso');
  assert.equal((await cambia(pauta.clave, true)).error, 'en-uso');
});

test('el ciclo hereda los datos del contrato, pero no el N° Doc. ni la factura', async () => {
  const m = await conContrato();
  const pon = (clave, propios) => m.pedir('ip', 'PUT', `${ruta(clave)}/ficha`, { propios });
  await pon(m.contrato.clave, { cliente: 'Ejemplo', alcance: 'Línea 1\nLínea 2', numero: 'C-0', factura: 'F-0' });
  const { pauta } = await m.ciclo('Marzo', '2027-03', ['limpieza']);
  await pon(pauta.clave, { numero: 'C-1' });
  let d = datosDeFicha((await m.pedir('ip', 'GET', ruta(pauta.clave))).pauta.ficha);
  assert.deepEqual([d.cliente, d.alcance, d.numero, d.factura], ['Ejemplo', 'Línea 1\nLínea 2', 'C-1', '']);
  await pon(m.contrato.clave, { cliente: 'Otro nombre' });
  d = datosDeFicha((await m.pedir('ip', 'GET', ruta(pauta.clave))).pauta.ficha);
  assert.equal(d.cliente, 'Otro nombre');
  assert.equal((await m.pedir('ip', 'GET', ruta(m.contrato.clave))).pauta.ciclos[0].informe.numero, 'C-1');
});

test('entregar cierra la pauta y congela la revisión; reabrir la devuelve a terreno', async () => {
  const m = await conContrato();
  const { pauta: { clave } } = await m.ciclo('Marzo', '2027-03', ['limpieza']);
  await m.accion(clave, 'publicar');
  await m.foto('tp', uuid(1), clave, 'limpieza');
  const { pauta } = await m.accion(clave, 'entregar');
  assert.deepEqual([pauta.estado, pauta.avance.entrega.por], ['cerrada', 'IP']);
  assert.equal((await m.evento('ip', clave, { tipo: 'revision', tarea: 'limpieza', estado: 'rechazada', comentario: 'x' })).error, 'entregada');
  assert.equal((await m.evento('tp', clave, { tipo: 'borrar', foto: uuid(1) })).error, 'reportada');
  assert.equal((await m.accion(clave, 'publicar')).error, 'entregada');
  assert.equal((await m.foto('tp', uuid(2), clave, 'limpieza')).estado < 300, true); // lo que venía sin señal igual llega
  const r = (p) => etapaDe(p, resumir(p.contenido.grupos, (id) => avanceTarea(p.avance, id)));
  assert.equal(r(pauta), 'entregada');
  await m.pedir('ip', 'PUT', `${ruta(clave)}/ficha`, { propios: { factura: '123' } });
  assert.equal(r((await m.pedir('ip', 'GET', ruta(clave))).pauta), 'facturada');
  const otra = (await m.accion(clave, 'reabrir')).pauta;
  assert.deepEqual([otra.estado, otra.avance.entrega, r(otra)], ['publicada', null, 'terreno']);
});

test('el reporte de un técnico no cierra las fotos de otro del mismo día', async () => {
  const m = await conContrato();
  const { pauta: { clave } } = await m.ciclo('Marzo', '2027-03', ['limpieza']);
  await m.accion(clave, 'publicar');
  await m.foto('tp', uuid(1), clave, 'limpieza');
  await m.foto('op', uuid(2), clave, 'limpieza');
  await m.evento('op', clave, { tipo: 'reporte', visita: '2026-12-28', nota: 'Listo' });
  const reg = await m.pedir('ip', 'GET', `/api/proyectos/${encodeURIComponent(clave)}/registro`);
  assert.deepEqual(reg.fotos.map((f) => [f.autor, f.enviada]).sort(), [['OP', true], ['TP', false]]);
  assert.equal(reg.personas.OP, 'op');
  assert.equal((await m.pedir('tp', 'GET', `/api/proyectos/${encodeURIComponent(clave)}/registro`)).personas, undefined);
  assert.equal((await m.evento('op', clave, { tipo: 'borrar', foto: uuid(2) })).error, 'reportada');
  assert.equal((await m.evento('tp', clave, { tipo: 'borrar', foto: uuid(1) })).estado, 'nuevo');
});

test('qué toca en cada ciclo según la periodicidad', () => {
  const c = (mes, ids, hecha = true, estado = 'cerrada') => ({ mes, estado, contenido: { grupos: [{ tareas: ids.map((id) => ({ id })) }] },
    avance: { tareas: Object.fromEntries(ids.map((id) => [id, { fotos: 1, estado: hecha ? 'realizada' : 'pendiente' }])) } });
  const toca = (ciclos, mes) => [...tareasQueTocan(PROGRAMA.grupos, ciclos, mes)].filter(([, x]) => x.toca).map(([id]) => id);
  assert.deepEqual(toca([], '2027-01'), ['quemador', 'pruebahh', 'limpieza']);
  const enero = c('2027-01', ['quemador', 'pruebahh', 'limpieza']);
  assert.deepEqual(toca([enero], '2027-03'), ['limpieza']);
  assert.deepEqual(toca([enero], '2027-04'), ['quemador', 'limpieza']);
  assert.deepEqual(toca([enero, c('2027-10', ['quemador'])], '2028-01'), ['quemador', 'pruebahh', 'limpieza']);
  assert.deepEqual(toca([enero, c('2027-04', ['quemador'], false)], '2027-05'), ['quemador', 'limpieza']); // quedó sin hacer
  assert.deepEqual(toca([enero, c('2027-04', ['quemador'], false, 'publicada')], '2027-05'), ['limpieza']); // sigue en curso
});

test('el informe reúne varias jornadas y técnicos', () => {
  const g = [{ nombre: 'Sala', tareas: [{ id: 'a', nombre: 'A' }, { id: 'b', nombre: 'B' }] }];
  const av = { tareas: Object.fromEntries(['a', 'b'].map((id) => [id, { fotos: 1, estado: 'realizada', revision: { id: 'r', estado: 'aprobada' } }])) };
  const f = (id, tarea, visita, autor) => ({ id, tarea, visita, autor, momento: '', comentario: '', rechazo: null });
  const i = armarInforme(g, av, [f('1', 'a', '2027-03-03', 'EV'), f('2', 'a', '2027-03-04', 'EV'), f('3', 'b', '2027-03-04', 'RL')],
    [{ tipo: 'reporte', visita: '2027-03-03', por: 'EV', nota: 'Faltó repuesto' }, { tipo: 'reporte', visita: '2027-03-05', por: 'SV', nota: '' }]);
  assert.deepEqual(i.jornadas.map((j) => [j.visita, j.quienes.join(), j.partidas.join()]), [['2027-03-03', 'EV', '1.1'], ['2027-03-04', 'EV,RL', '1.1,1.2'], ['2027-03-05', 'SV', '']]);
  assert.deepEqual(i.sinReporte, [{ visita: '2027-03-04', por: 'EV' }, { visita: '2027-03-04', por: 'RL' }]);
  assert.equal(fechasDe(i.jornadas), 'Del 03-03-2027 al 05-03-2027 (3 jornadas)');
  const t = new TextDecoder().decode(crearDocx(i, { tipo: 'Informe', fecha: '2027-03-06', ciclo: 'Marzo 2027', alcance: 'Según bases', factura: 'F-99', personas: { EV: 'Eric' } }, 'Obra', new Map(), { bytes: new Uint8Array(1), ancho: 1, alto: 1 }));
  assert.match(t, /Eric, RL/);
  assert.match(t, /Según bases/);
  assert.doesNotMatch(t, /F-99|Faltó repuesto/); // control interno
});

test('equipos: el código los identifica y no cambia al guardar de nuevo', () => {
  const e = leerEquipos('m1 = Marmita 1\nE1: Caldera\nBomba de recirculación\nM1 = Repetida\n\nM2 - Marmita 2');
  assert.deepEqual(e.map((x) => x.codigo), ['M1', 'E1', 'E2', 'E3', 'M2']);
  assert.deepEqual(leerEquipos(escribirEquipos(e)), e);
});

test('historial: estado de cada equipo por ciclo, hasta el informe que se está haciendo', async () => {
  const m = await conContrato();
  const pon = (clave, propios) => m.pedir('ip', 'PUT', `${ruta(clave)}/ficha`, { propios });
  await pon(m.contrato.clave, { equipos: 'M1 = Marmita 1\nM2 = Marmita 2' });
  const claves = [];
  for (const [i, mes] of ['2027-01', '2027-04', '2027-07'].entries()) {
    const { pauta } = await m.ciclo(`Ciclo ${i + 1}`, mes, ['limpieza']);
    claves.push(pauta.clave);
  }
  await pon(claves[0], { numero: 'D-1', mantenimiento: 'P', estados: { M1: { estado: 'operativo' }, M2: { estado: 'inconveniente' } } });
  await pon(claves[0], { estados: { M2: { obs: 'Falla eléctrica' }, 'mal codigo': { estado: 'operativo' } } });
  await pon(claves[1], { numero: 'D-2', mantenimiento: 'C', estados: { M1: { estado: 'operativo' }, M2: { estado: 'inventado' } } });
  await pon(claves[2], { numero: 'D-3', estados: { M1: { estado: 'operativo' } } });
  const { pauta } = await m.pedir('ip', 'GET', ruta(claves[1]));
  assert.deepEqual(pauta.historial[0].estados, { M1: { estado: 'operativo' }, M2: { estado: 'inconveniente', obs: 'Falla eléctrica' } });
  const d = datosDeFicha(pauta.ficha, { estados: { M2: { estado: 'operativo' } } }); // aún sin guardar
  const h = historialHasta(pauta.historial, claves[1], d, '2027-04-10', 'Ciclo 2');
  assert.deepEqual(h.map((x) => [x.numero, x.estados.M2.estado]), [['D-1', 'inconveniente'], ['D-2', 'operativo']]);
  const equipos = leerEquipos(d.equipos);
  assert.deepEqual(h.map((x) => resumenEstados(equipos, x.estados)), ['M2: Falla eléctrica', 'Todos los equipos operativos.']);
  const t = new TextDecoder().decode(crearDocx(armarInforme([], { tareas: {} }, []), { ...d, tipo: 'I', fecha: '2027-04-11', ciclo: 'Ciclo 2', historial: h }, 'Obra', new Map(), { bytes: new Uint8Array(1), ancho: 1, alto: 1 }));
  assert.match(t, /HISTORIAL DE MANTENIMIENTO/);
  assert.doesNotMatch(t, /D-3/);
});

test('lo entregado no cambia, salvo la factura', async () => {
  const m = await conContrato();
  const { pauta: { clave } } = await m.ciclo('Marzo', '2027-03', ['limpieza']);
  await m.accion(clave, 'publicar');
  await m.accion(clave, 'entregar');
  const pon = (propios) => m.pedir('ip', 'PUT', `${ruta(clave)}/ficha`, { propios });
  assert.equal((await pon({ estados: { M1: { estado: 'operativo' } } })).error, 'entregada');
  assert.equal((await pon({ factura: '1' })).ficha.propios.factura, '1');
});

test('el técnico ve en preparación lo creado y sin publicar, solo con su nombre', async () => {
  const m = await conContrato();
  const ve = async () => { const r = await m.pedir('tp', 'GET', '/api/proyectos'); return [r.proyectos.length, r.enPreparacion]; };
  const { clave } = m.contrato;
  assert.deepEqual(await ve(), [0, [{ clave, req: '700', titulo: 'Contrato Ejemplo', lugar: 'X' }]]);
  const { pauta } = await m.ciclo('Marzo', '2027-03', ['limpieza']);
  assert.equal((await ve())[1].length, 1); // el ciclo en borrador no sale aparte
  await m.accion(pauta.clave, 'publicar');
  assert.deepEqual(await ve(), [1, []]);
  await m.accion(pauta.clave, 'entregar');
  assert.deepEqual(await ve(), [0, []]); // ya trabajado: no vuelve a estar en preparación
});
