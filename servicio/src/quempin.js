// El único punto donde entran datos del sistema Quempin: los de un requerimiento, para el informe.
// Se leen de lo que Quempin ya publica en la carpeta de Intercambio (SharePoint, solo lectura):
//   requerimientos.json          la Planilla de Ingreso
//   proyectos.json               el nombre corto con que el Portal muestra cada proyecto
//   documentos-comerciales.json  el cliente de la cotización emitida (de ahí se usa solo la contraparte)
//   licitaciones.json            el organismo que licitó
//   contrapartes.json            el RUT del cliente
// Si en 2027 cambian los nombres o la forma de pedirlos, se cambia solo este archivo.
import { leerPublicado } from './graph.js';

// Datos del requerimiento, con su largo máximo. Los ciclos de un contrato los heredan.
export const CAMPOS_FICHA = {
  tipo: 120, alcance: 4000, licitacion: 60, referencia: 300, cliente: 200, rut: 20, direccion: 300, contacto: 300,
  equipos: 4000, // uno por línea: «M1 = Marmita 1». El código identifica al equipo en todos los ciclos
};
// Datos de cada informe: nunca se heredan. «factura» es control interno y no va en el Word.
export const CAMPOS_INFORME = { numero: 60, rev: 10, fecha: 10, autor: 40, observaciones: 8000, factura: 60, mantenimiento: 60, estados: null };
const CON_PARRAFOS = ['alcance', 'observaciones', 'equipos'];
const ESTADOS_EQUIPO = ['', 'operativo', 'inconveniente', 'no-incluido'];

// { M1: { estado, obs } }: llegan solo los equipos y datos que cambiaron.
function estadosDe(v) {
  const r = {};
  for (const [codigo, e] of Object.entries(v && typeof v === 'object' ? v : {}).slice(0, 60)) {
    if (!/^[A-Za-z0-9]{1,6}$/.test(codigo) || !e || typeof e !== 'object') continue;
    r[codigo] = {};
    if (ESTADOS_EQUIPO.includes(e.estado)) r[codigo].estado = e.estado;
    if (typeof e.obs === 'string') r[codigo].obs = texto(e.obs, 500);
  }
  return Object.keys(r).length ? r : null;
}

export const texto = (v, maximo) => (typeof v === 'string' || typeof v === 'number'
  ? String(v).trim().replace(/\s+/g, ' ').slice(0, maximo) : '');

export const valorDe = (campo, v) => {
  if (campo === 'estados') return estadosDe(v);
  const maximo = { ...CAMPOS_FICHA, ...CAMPOS_INFORME }[campo];
  return CON_PARRAFOS.includes(campo) ? (typeof v === 'string' ? v.trim().slice(0, maximo) : '') : texto(v, maximo);
};

export class ErrorQuempin extends Error {}

export const conectado = (env) => Boolean(env.INTERCAMBIO_DRIVE && env.INTERCAMBIO_CARPETA && env.TENANT_ID && env.CLIENT_ID);

async function publicado(env, archivo) {
  let j = null;
  try { j = await leerPublicado(env, archivo); } catch (x) { console.error(archivo, x.message); }
  if (!j || !j.datos) throw new ErrorQuempin(`No se pudo leer ${archivo}`);
  return j.datos;
}
// Los archivos que solo complementan: sin ellos quedan menos datos, pero el requerimiento sirve igual.
const complemento = (env, archivo) => publicado(env, archivo).catch(() => ({}));

const lista = (v) => (Array.isArray(v) ? v : []);
const dato = (v) => { const t = texto(v, 300); return t === '-' ? '' : t; };
const igual = (v) => texto(v, 300).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

// El cliente según la Planilla; si no lo dice, el de su cotización, y si no hay, el organismo que licitó.
export async function clienteDe(env, r) {
  const numero = texto(r.numero, 20);
  let cliente = dato(r.cliente);
  let rut = dato(r.rutCliente);
  if (!cliente) {
    const { documentos } = await complemento(env, 'documentos-comerciales.json');
    const suyas = lista(documentos).filter((d) => d && d.tipo === '60' && d.contraparte && d.proyecto && texto(d.proyecto.req, 20) === numero);
    // Con cotizaciones a clientes distintos no se adivina.
    if (new Set(suyas.map((d) => igual(d.contraparte.razon_social))).size === 1) {
      cliente = dato(suyas[0].contraparte.razon_social);
      rut ||= dato(suyas[0].contraparte.rut);
    }
  }
  if (!cliente) {
    const { licitaciones } = await complemento(env, 'licitaciones.json');
    cliente = dato((lista(licitaciones).find((l) => l && texto(l.req, 20) === numero && l.comprador) || {}).comprador);
  }
  if (cliente && !rut) {
    const { clientes } = await complemento(env, 'contrapartes.json');
    const suyos = new Set(lista(clientes).filter((c) => c && dato(c.rut) && igual(c.razon_social) === igual(cliente)).map((c) => dato(c.rut)));
    if (suyos.size === 1) [rut] = suyos;
  }
  return { cliente, rut };
}

// Los campos que la Planilla 2026 todavía no trae (tipoInforme, direccionCliente…) entran solos cuando aparezcan.
export function traducir(r, { cliente, rut }) {
  const referencia = dato(r.referencia);
  const esLicitacion = /^\d+-\d+-[A-Z]+\d+$/.test(referencia);
  const crudo = {
    tipo: r.tipoInforme,
    numero: r.numeroDocumento, // solo sirve en un trabajo único: cada ciclo lleva el suyo
    alcance: r.alcance,
    licitacion: esLicitacion ? referencia : '',
    referencia: esLicitacion ? '' : referencia,
    cliente,
    rut,
    direccion: r.direccionCliente,
    contacto: r.contactoCliente,
  };
  const datos = {};
  for (const campo of Object.keys(crudo)) {
    const v = valorDe(campo, crudo[campo]);
    if (v) datos[campo] = v;
  }
  return { req: texto(r.numero, 20), titulo: texto(r.titulo, 200), lugar: dato(r.ubicacion).slice(0, 200), datos };
}

// Los proyectos que se están trabajando, para elegir uno al crear la pauta (2026-12-30, pedido de CM): los
// adjudicados de la Planilla, los mismos de «Proyectos en ejecución» del Portal. El título es el completo, porque sale
// en la portada del informe (Enzo, 2026-12-30); «corto» es el nombre del Portal, solo para reconocerlo en la lista.
export async function listarProyectos(env) {
  const [{ requerimientos }, { proyectos }] = await Promise.all([
    publicado(env, 'requerimientos.json'), complemento(env, 'proyectos.json')]);
  if (!Array.isArray(requerimientos)) throw new ErrorQuempin('requerimientos.json cambió de forma');
  const apodos = new Map(lista(proyectos).filter((p) => p && p.req).map((p) => [texto(p.req, 20), dato(p.apodo)]));
  return requerimientos.filter((r) => r && r.estado === 'Adjudicado' && texto(r.numero, 20)).map((r) => {
    const req = texto(r.numero, 20);
    const titulo = texto(r.titulo, 200);
    const corto = (apodos.get(req) || '').slice(0, 200);
    return { req, titulo, lugar: dato(r.ubicacion).slice(0, 200), corto: corto === titulo ? '' : corto };
  }).sort((a, b) => b.req.localeCompare(a.req, 'es', { numeric: true }));
}

// null si el N° no está en la Planilla. Lanza ErrorQuempin si no se pudo leer.
export async function buscarRequerimiento(env, numero) {
  const { requerimientos } = await publicado(env, 'requerimientos.json');
  if (!Array.isArray(requerimientos)) throw new ErrorQuempin('requerimientos.json cambió de forma');
  const r = requerimientos.find((x) => x && texto(x.numero, 20) === numero);
  return r ? traducir(r, await clienteDe(env, r)) : null;
}
