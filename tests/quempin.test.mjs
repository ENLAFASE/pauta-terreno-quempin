// La conexión con el sistema Quempin: qué se acepta, qué manda y quién lo ve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS_FICHA, CAMPOS_INFORME } from '../servicio/src/quempin.js';
import { CAMPOS_FICHA as CAMPOS_WEB, CAMPOS_INFORME as INFORME_WEB, datosDeFicha } from '../app/oficina/informe.js';
import { montar } from './apoyo.mjs';

const R = { numero: 300, titulo: 'Obra', ubicacion: 'Lugar', tipoInforme: 'Informe general', numeroDocumento: 'D-1',
  cliente: 'Cliente Ejemplo', rutCliente: '99999999-9', contactoCliente: 'Persona', valorAdjudicado: 5 };
const FICHA = '/api/pautas/req%3A300/ficha';
// «archivos» es lo publicado en el Intercambio: { requerimientos: {...}, contrapartes: {...} }. Lo que falta responde 404.
function conQuempin(m, archivos) {
  Object.assign(m.env, { INTERCAMBIO_DRIVE: 'd', INTERCAMBIO_CARPETA: 'c' });
  const antes = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    const x = /\/drives\/d\/items\/c:\/publicado\/(.+)\.json:\/content$/.exec(String(u));
    if (!x) return antes(u, o);
    if (archivos.caido) throw new TypeError('red');
    return archivos[x[1]] ? Response.json({ esquema: 'quempin.intercambio/1', datos: archivos[x[1]] }) : new Response('', { status: 404 });
  };
}
const planilla = (...requerimientos) => ({ requerimientos: { requerimientos } });

test('la web y el servicio usan los mismos campos', () => {
  assert.deepEqual(CAMPOS_WEB.map(([c]) => c).sort(), Object.keys(CAMPOS_FICHA).sort());
  assert.deepEqual(INFORME_WEB.map(([c]) => c).sort(), Object.keys(CAMPOS_INFORME).filter((c) => c !== 'estados').sort()); // «estados» tiene su propia tabla
});

test('los datos se cruzan entre lo que publica Quempin, sin montos ni campos desconocidos', async () => {
  const m = await montar();
  const doc = (req, razon_social, rut = '') => ({ tipo: '60', proyecto: { req }, contraparte: { razon_social, rut }, total: 123456 });
  conQuempin(m, {
    ...planilla(R, { numero: 1, titulo: 'x', ubicacion: null, referencia: '1234-56-LE26', cliente: null }, { numero: 2, titulo: 'y', referencia: '-', cliente: '-' },
      { numero: 3, titulo: 'z', cliente: 'municipalidad de ñandú' }, { numero: 4, titulo: 'w', cliente: null }, { numero: 5, titulo: 'v', cliente: 'Repetida' }),
    'documentos-comerciales': { documentos: [doc('2', 'Cotizada SpA', '11111111-1'), doc(null, 'Otra'), doc('4', 'Uno'), doc('4', 'Dos')] },
    licitaciones: { licitaciones: [{ req: 1, comprador: 'HOSPITAL EJEMPLO' }] },
    contrapartes: { clientes: [{ razon_social: 'Hospital Ejemplo', rut: '22222222-2' }, { razon_social: 'Municipalidad de Ñandú.', rut: '33333333-3' }, { razon_social: 'Repetida', rut: '1-1' }, { razon_social: 'REPETIDA', rut: '2-2' }] },
  });
  const datos = async (n) => (await m.pedir('ip', 'GET', `/api/requerimientos/${n}`)).requerimiento.datos;
  assert.deepEqual((await m.pedir('ip', 'GET', '/api/requerimientos/300')).requerimiento, { req: '300', titulo: 'Obra', lugar: 'Lugar',
    datos: { tipo: 'Informe general', numero: 'D-1', cliente: 'Cliente Ejemplo', rut: '99999999-9', contacto: 'Persona' } });
  assert.deepEqual(await datos(1), { licitacion: '1234-56-LE26', cliente: 'HOSPITAL EJEMPLO', rut: '22222222-2' });
  assert.deepEqual(await datos(2), { cliente: 'Cotizada SpA', rut: '11111111-1' });
  assert.deepEqual(await datos(3), { cliente: 'municipalidad de ñandú', rut: '33333333-3' });
  assert.deepEqual(await datos(4), {}); // dos clientes cotizados: no se adivina
  assert.deepEqual(await datos(5), { cliente: 'Repetida' }); // dos RUT con el mismo nombre
});

test('al crear la pauta llegan los datos, y una corrección sobrevive a volver a traerlos', async () => {
  const m = await montar();
  const q = planilla(R);
  conQuempin(m, q);
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos/300')).requerimiento.titulo, 'Obra');
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Obra', req: '300' });
  assert.equal(pauta.ficha.base.rut, '99999999-9');
  await m.pedir('ip', 'PUT', FICHA, { propios: { contacto: 'Otra persona' } });
  await m.pedir('ip', 'PUT', FICHA, { propios: { direccion: 'Calle 1' } });
  Object.assign(q, planilla({ ...R, numeroDocumento: 'D-2', contactoCliente: 'Nueva' }));
  const { ficha } = await m.pedir('ip', 'POST', FICHA);
  const d = datosDeFicha(ficha);
  assert.deepEqual([d.numero, d.contacto, d.direccion], ['D-2', 'Otra persona', 'Calle 1']);
  const vuelta = await m.pedir('ip', 'PUT', FICHA, { propios: { contacto: '' } });
  assert.equal(datosDeFicha(vuelta.ficha).contacto, 'Nueva');
  assert.equal(datosDeFicha(ficha, { contacto: '' }).contacto, 'Nueva');
});

test('Quempin caído, sin el N° o sin configurar no impide crear la pauta', async () => {
  const m = await montar();
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos/300')).error, 'sin-conexion');
  const q = { caido: true };
  conQuempin(m, q);
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos/300')).error, 'quempin');
  const { estado, pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Obra', req: '300' });
  assert.equal(estado, 200);
  assert.deepEqual(pauta.ficha.base, {});
  assert.equal((await m.pedir('ip', 'POST', FICHA)).estado, 502);
  delete q.caido;
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos/300')).error, 'quempin'); // no está el archivo
  Object.assign(q, planilla(R)); // sin los complementos igual sirve
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos/301')).error, 'requerimiento');
  assert.equal((await m.pedir('ip', 'POST', FICHA)).ficha.base.cliente, 'Cliente Ejemplo');
});

test('el N° puede llegar después o cambiar: nunca quedan datos de otro requerimiento', async () => {
  const m = await montar();
  conQuempin(m, planilla(R));
  let { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Obra' });
  const ruta = `/api/pautas/${encodeURIComponent(pauta.clave)}`;
  assert.equal((await m.pedir('ip', 'POST', `${ruta}/ficha`)).error, 'sin-req');
  const guardar = async (req) => { ({ pauta } = await m.pedir('ip', 'PUT', ruta, { titulo: 'Obra', req, version: pauta.version, contenido: { grupos: [] } })); };
  await guardar('300');
  assert.equal(pauta.ficha.base.cliente, 'Cliente Ejemplo');
  await guardar('999');
  assert.deepEqual(pauta.ficha.base, {});
});

test('los técnicos no ven ni tocan la ficha', async () => {
  const m = await montar();
  conQuempin(m, planilla(R));
  await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Obra', req: '300', contenido: { grupos: [{ id: 'grupoa1', nombre: 'G', tareas: [{ id: 'tareaa1', nombre: 'T' }] }] } });
  await m.pedir('ip', 'POST', '/api/pautas/req%3A300/publicar', { version: 1 });
  for (const [metodo, r, c] of [['GET', '/api/requerimientos/300'], ['PUT', FICHA, { propios: { rut: 'x' } }], ['POST', FICHA]]) assert.equal((await m.pedir('tp', metodo, r, c)).estado, 403);
  const vista = JSON.stringify([await m.pedir('tp', 'GET', '/api/proyectos'), await m.pedir('tp', 'GET', '/api/proyectos/req%3A300/registro')]);
  assert.match(vista, /Obra/);
  assert.doesNotMatch(vista, /99999999|Cliente Ejemplo|Persona/);
  assert.equal((await m.pedir('ip', 'PUT', FICHA, { propios: { otro: 'x' } })).estado, 400);
});

test('la lista para elegir trae solo los proyectos en ejecución, con el nombre completo, el corto del Portal y sin montos', async () => {
  const m = await montar();
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos')).error, 'sin-conexion');
  const q = { ...planilla({ ...R, estado: 'Adjudicado' }, { numero: 27001, titulo: 'Nueva', ubicacion: '-', estado: 'Adjudicado' },
    { numero: 9, titulo: 'Perdida', estado: 'No adjudicado' }, { numero: 10, titulo: 'Terminada', estado: 'Cerrado' }, null),
  proyectos: { proyectos: [{ req: '300', apodo: 'Obra corta' }, { req: '27001' }] } };
  conQuempin(m, q);
  assert.deepEqual((await m.pedir('ip', 'GET', '/api/requerimientos')).proyectos, [
    { req: '27001', titulo: 'Nueva', lugar: '', corto: '' }, { req: '300', titulo: 'Obra', lugar: 'Lugar', corto: 'Obra corta' }]);
  delete q.proyectos; // sin proyectos.json la lista sirve igual
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos')).proyectos[1].corto, '');
  assert.equal((await m.pedir('tp', 'GET', '/api/requerimientos')).error, 'permiso');
  q.caido = true;
  assert.equal((await m.pedir('ip', 'GET', '/api/requerimientos')).estado, 502);
});
