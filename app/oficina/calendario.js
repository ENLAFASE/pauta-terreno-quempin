// Calendario de los contratos: propone en qué semana toca cada tarea, según desde cuándo corre el programa, cada
// cuánto se hace y los ciclos que ya existen (pedido de Cristóbal, 2026-12-31). La propuesta no se guarda: se calcula
// cada vez. Se guarda solo lo que la oficina decide, en el contenido del contrato:
//   plan = { inicio: 'AAAA-MM-DD', cambios: [{ t: tarea, de: lunes propuesto, a: lunes elegido o null, sigue }] }
// «a: null» es «esta vez no se hace»; «sigue», que las siguientes se cuentan desde la semana elegida.
// Un ciclo guarda su semana en contenido.semana. Sin pantalla; pruebas en tests/calendario.test.mjs.

import { avanceTarea, idsEnCiclo } from '../pauta.js';

const DIA = 86400000;
const FECHA = /^20\d{2}-\d{2}-\d{2}$/;
const aDia = (iso) => Date.parse(`${iso}T00:00:00Z`) / DIA;
const aIso = (dia) => new Date(dia * DIA).toISOString().slice(0, 10);

export const esFecha = (x) => typeof x === 'string' && FECHA.test(x) && !Number.isNaN(aDia(x)) && aIso(aDia(x)) === x;
export const sumarDias = (iso, n) => aIso(aDia(iso) + n);
export const lunesDe = (iso) => sumarDias(iso, -((aDia(iso) + 3) % 7)); // el 1-1-1970 fue jueves
// Una semana es del mes en que cae su jueves: así ninguna queda en dos meses.
export const mesDeSemana = (lunes) => sumarDias(lunes, 3).slice(0, 7);
export function semanasDelMes(mes) {
  const r = [];
  for (let s = lunesDe(`${mes}-04`); mesDeSemana(s) === mes; s = sumarDias(s, 7)) r.push(s); // el día 4 siempre es de la primera
  return r;
}

// «cada» son meses, o semanas si es 's1' o 's2'. El 31 pasa al último día del mes que no lo tiene.
function sumarCada(iso, cada, veces) {
  if (typeof cada === 'string') return sumarDias(iso, 7 * Number(cada.slice(1)) * veces);
  const [a, m, d] = iso.split('-').map(Number);
  const total = a * 12 + m - 1 + cada * veces;
  const [anio, mes] = [Math.floor(total / 12), total % 12];
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return aIso(Date.UTC(anio, mes, Math.min(d, ultimo)) / DIA);
}

// La semana de un ciclo. Los creados antes del calendario solo tienen su mes.
export const semanaDeCiclo = (c) => c.contenido.semana || lunesDe(`${c.mes}-04`);
const porSemana = (a, b) => semanaDeCiclo(a).localeCompare(semanaDeCiclo(b));

// Desde cuándo se cuenta: lo que dice el programa; si no, el primer ciclo; si no, el día en que se creó el contrato.
export function inicioDe(contrato, ciclos) {
  const { plan } = contrato.contenido;
  if (plan && plan.inicio) return plan.inicio;
  const primero = [...ciclos].sort(porSemana)[0];
  return primero ? semanaDeCiclo(primero) : contrato.creado.slice(0, 10);
}

// El ciclo cuenta para la tarea si la incluye, salvo que se haya cerrado sin hacerla.
const cuenta = (c, id) => {
  const ids = idsEnCiclo(c, id);
  return ids.length > 0 && (c.estado !== 'cerrada' || ids.every((x) => avanceTarea(c.avance, x).estado !== 'pendiente'));
};

function propuestasDe(id, cada, inicio, cambiosPlan, ciclos, hoy, hasta) {
  const cambios = new Map(cambiosPlan.filter((c) => c.t === id).map((c) => [c.de, c]));
  const ultimoCambio = [...cambios.keys()].sort().at(-1) || '';
  let e = { ancla: inicio, k: 0, usados: new Set() };
  const ver = (x) => {
    const base = lunesDe(sumarCada(x.ancla, cada, x.k));
    const c = x.usados.has(base) ? null : cambios.get(base); // cada cambio vale una vez: adelantar no puede dar vueltas
    return { id, base, semana: c && c.a ? c.a : base, movida: Boolean(c && c.a), omitida: Boolean(c && !c.a), sigue: Boolean(c && c.a && c.sigue) };
  };
  const pasar = (x, o) => ({ ancla: o.sigue ? o.semana : x.ancla, k: o.sigue ? 1 : x.k + 1, usados: new Set([...x.usados, o.base]) });
  const tope = (s) => (s > ultimoCambio ? s : ultimoCambio);

  // Un ciclo en la semana propuesta no mueve nada. Si se hizo en otra, las siguientes se cuentan desde ella.
  for (const c of ciclos.filter((x) => cuenta(x, id)).sort(porSemana)) {
    const semana = semanaDeCiclo(c);
    let calza = null;
    let x = e;
    for (let o = ver(x); o.base <= tope(sumarDias(semana, 35)); o = ver(x)) {
      const es = c.contenido.semana ? o.semana === semana : mesDeSemana(o.semana) === c.mes;
      x = pasar(x, o);
      if (es && !o.omitida) calza = x;
    }
    e = calza || { ancla: semana, k: 1, usados: e.usados };
  }
  const r = [];
  for (let o = ver(e); o.base <= tope(hasta); o = ver(e)) { r.push(o); e = pasar(e, o); }
  // De lo que ya pasó queda solo lo último: lo que no se hizo tres veces se hace una.
  const esta = lunesDe(hoy);
  r.sort((a, b) => a.semana.localeCompare(b.semana));
  const ultima = r.filter((o) => o.semana <= esta).at(-1);
  return r.filter((o) => o.semana <= hasta && (o.semana > esta || o === ultima) && !(o.omitida && o.semana < esta))
    .map((o) => ({ ...o, cada, atrasada: o.semana < esta }));
}

// Todas las propuestas del contrato, tarea por tarea. Las que van «en todos los ciclos» no tienen fecha propia.
export function proponer(contrato, ciclos, hoy, hasta) {
  if (contrato.estado === 'cerrada') return [];
  const { grupos, plan } = contrato.contenido;
  const inicio = inicioDe(contrato, ciclos);
  return grupos.flatMap((g, i) => g.tareas.flatMap((t, k) => {
    const cada = (t.cada === undefined ? g.cada : t.cada) || 0;
    return cada ? propuestasDe(t.id, cada, inicio, (plan && plan.cambios) || [], ciclos, hoy, hasta)
      .map((o) => ({ ...o, numero: `${i + 1}.${k + 1}`, nombre: t.nombre })) : [];
  }));
}

// Una visita por semana, con todo lo que toca en ella.
export function visitasDe(contrato, ciclos, hoy, hasta) {
  const r = new Map();
  for (const o of proponer(contrato, ciclos, hoy, hasta)) {
    const llave = `${o.semana} ${o.omitida}`;
    if (!r.has(llave)) r.set(llave, { contrato, semana: o.semana, omitida: o.omitida, atrasada: o.atrasada, tareas: [] });
    r.get(llave).tareas.push(o);
  }
  return [...r.values()].sort((a, b) => a.semana.localeCompare(b.semana));
}

// Lo que entra en un ciclo de esa semana: lo que toca en ella y lo que viene atrasado.
export function tocanEnSemana(contrato, ciclos, semana) {
  const toca = new Set(proponer(contrato, ciclos.filter((c) => semanaDeCiclo(c) <= semana), semana, semana).filter((o) => !o.omitida).map((o) => o.id));
  for (const g of contrato.contenido.grupos) for (const t of g.tareas) if (!((t.cada === undefined ? g.cada : t.cada) || 0)) toca.add(t.id);
  return toca;
}

// Pasa esas propuestas a otra semana; «a: null» las omite y devolverlas a la propuesta borra el cambio.
export function mover(contenido, propuestas, a, sigue = false) {
  const { inicio, cambios = [] } = contenido.plan || {};
  const ids = new Set(contenido.grupos.flatMap((g) => g.tareas.map((t) => t.id)));
  const bases = new Map(propuestas.map((o) => [o.id, o.base]));
  const quedan = cambios.filter((c) => ids.has(c.t) && !(bases.has(c.t) && (c.de === bases.get(c.t) || (sigue && c.de > bases.get(c.t)))));
  const nuevos = propuestas.filter((o) => a !== o.base).map((o) => ({ t: o.id, de: o.base, a, ...(sigue && a ? { sigue: true } : {}) }));
  return { ...contenido, plan: { ...(inicio ? { inicio } : {}), cambios: [...quedan, ...nuevos] } };
}

// Lo que el servicio acepta guardar; null si no viene o no sirve.
const MAX_CAMBIOS = 2000;
export function normalizarPlan(p) {
  if (!p || typeof p !== 'object') return null;
  const cambios = (Array.isArray(p.cambios) ? p.cambios : [])
    .filter((c) => c && typeof c.t === 'string' && /^[a-z0-9]{6,12}$/.test(c.t) && esFecha(c.de) && (c.a === null || esFecha(c.a)))
    .slice(-MAX_CAMBIOS).map((c) => ({ t: c.t, de: lunesDe(c.de), a: c.a && lunesDe(c.a), ...(c.sigue === true && c.a ? { sigue: true } : {}) }));
  if (!esFecha(p.inicio) && !cambios.length) return null;
  return { ...(esFecha(p.inicio) ? { inicio: p.inicio } : {}), ...(cambios.length ? { cambios } : {}) };
}
