// La vista «Calendario» de Terreno: el año arriba, las semanas del mes elegido abajo y una tarjeta por visita. El cálculo
// está en calendario.js. Las propuestas se cambian arrastrando la tarjeta a otra semana o desde su ventana.

import { nombreMes } from '../pauta.js';
import { lunesDe, sumarDias, mesDeSemana, semanasDelMes, semanaDeCiclo, visitasDe, mover, esFecha } from './calendario.js';

const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const corta = (iso) => `${Number(iso.slice(8))} ${MES_CORTO[Number(iso.slice(5, 7)) - 1].toLowerCase()}`;
export const textoSemana = (s) => `${corta(s)} al ${corta(sumarDias(s, 6))}`;
const cuantas = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export function montarCalendario({ $, el, pedir, hoy, chapa, resumenDe, NOMBRE_CADA, explicar, alCrear, recargar }) {
  let pautas = [];
  let editable = false; // un servicio anterior al calendario no guarda cambios de semana: se ve, pero no se mueve
  let mes = null;
  let soloDe = '';
  let abierta = null; // la visita de la ventana
  let arrastrada = null;

  const contratos = () => pautas.filter((p) => p.esContrato);
  const ciclosDe = (k) => pautas.filter((p) => p.contrato && p.contrato.clave === k.clave);
  const nombre = (k) => (k.req ? `${k.req} · ${k.titulo}` : k.titulo);

  function visitas(hasta) {
    return contratos().filter((k) => !soloDe || k.clave === soloDe).flatMap((k) => {
      const ciclos = ciclosDe(k);
      return [...ciclos.map((c) => ({ contrato: k, ciclo: c, semana: semanaDeCiclo(c) })), ...visitasDe(k, ciclos, hoy(), hasta)];
    });
  }

  function pintar() {
    if (!mes) mes = mesDeSemana(lunesDe(hoy()));
    const anio = mes.slice(0, 4);
    const todas = visitas(sumarDias(semanasDelMes(`${anio}-12`).at(-1), 0));
    const atrasadas = todas.filter((v) => v.atrasada);
    const delAnio = todas.filter((v) => !v.atrasada);
    const elegido = $('cal-contrato');
    elegido.replaceChildren(el('option', { value: '' }, 'Todos los contratos'), ...contratos().map((k) => el('option', { value: k.clave }, nombre(k))));
    elegido.value = soloDe;
    $('cal-anio').textContent = anio;
    $('cal-meses').replaceChildren(...MES_CORTO.map((m, i) => {
      const este = `${anio}-${String(i + 1).padStart(2, '0')}`;
      const n = delAnio.filter((v) => !v.omitida && mesDeSemana(v.semana) === este).length;
      const b = el('button', { type: 'button', aria: `${nombreMes(este)}, ${cuantas(n, 'visita', 'visitas')}`, onclick: () => { mes = este; pintar(); $('cal-meses').children[i].focus(); } },
        el('b', {}, m), el('span', { className: n ? '' : 'nada' }, n ? String(n) : '·'));
      if (este === mes) b.setAttribute('aria-current', 'true');
      return b;
    }));
    $('cal-titulo').textContent = nombreMes(mes);
    $('cal-atrasadas').hidden = !atrasadas.length;
    $('cal-atrasadas').replaceChildren(el('h2', {}, 'Atrasadas'), el('div', { className: 'visitas' }, ...atrasadas.map(tarjeta)));
    const esta = lunesDe(hoy());
    $('cal-semanas').replaceChildren(...semanasDelMes(mes).map((s) => {
      const suyas = delAnio.filter((v) => v.semana === s);
      const fila = el('section', { className: `semana${s === esta ? ' esta' : ''}`, aria: `Semana del ${textoSemana(s)}` },
        el('div', { className: 'dias' }, el('b', {}, textoSemana(s)), s === esta ? el('small', {}, 'Esta semana') : null),
        el('div', { className: 'visitas' }, ...suyas.map(tarjeta)));
      fila.addEventListener('dragover', (e) => { if (arrastrada) { e.preventDefault(); fila.classList.add('destino'); } });
      fila.addEventListener('dragleave', (e) => { if (!fila.contains(e.relatedTarget)) fila.classList.remove('destino'); });
      fila.addEventListener('drop', (e) => {
        e.preventDefault();
        fila.classList.remove('destino');
        if (arrastrada && arrastrada.semana !== s) abrir(arrastrada, s);
      });
      return fila;
    }));
    const conFecha = contratos().some((k) => k.contenido.grupos.some((g) => g.tareas.some((t) => (t.cada === undefined ? g.cada : t.cada))));
    $('cal-vacio').hidden = conFecha || todas.length > 0;
    $('cal-ayuda').textContent = editable ? 'Las semanas propuestas salen de la fecha de inicio y de cada cuánto se hace cada tarea. Para cambiar una, ábrela o arrástrala.'
      : 'Las semanas propuestas salen de cada cuánto se hace cada tarea. Para cambiarlas falta actualizar el servicio de Terreno.';
  }

  const sePuedeMover = (v) => editable && v.contrato.estado !== 'cerrada' && !(v.ciclo && (v.ciclo.avance.entrega || v.ciclo.estado === 'cerrada'));

  function tarjeta(v) {
    const cadas = v.ciclo ? [] : [...new Set(v.tareas.map((o) => NOMBRE_CADA[o.cada]))];
    const n = v.ciclo ? v.ciclo.contenido.grupos.reduce((s, g) => s + g.tareas.length, 0) : v.tareas.length;
    const b = el('button', { type: 'button', className: `visita${v.ciclo ? ' con-ciclo' : ''}${v.omitida ? ' omitida' : ''}${v.atrasada ? ' atrasada' : ''}`, draggable: sePuedeMover(v) && !v.omitida, onclick: () => abrir(v) },
      el('b', {}, nombre(v.contrato)),
      el('span', { className: 'suave' }, [v.ciclo && v.ciclo.titulo, cuantas(n, 'tarea', 'tareas'), ...cadas, v.atrasada && `era para el ${corta(v.semana)}`].filter(Boolean).join(' · ')),
      v.ciclo ? chapa(v.ciclo, resumenDe(v.ciclo)) : el('span', { className: `chapa${v.atrasada ? ' rechazada' : ''}` }, v.omitida ? 'Omitida' : v.atrasada ? 'Atrasada' : v.tareas.some((o) => o.movida) ? 'Cambiada' : 'Propuesta'));
    b.addEventListener('dragstart', (e) => { arrastrada = v; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; });
    b.addEventListener('dragend', () => { arrastrada = null; });
    return b;
  }

  // ---------- La ventana de una visita ----------

  const marcadas = () => abierta.tareas.filter((o) => $('vi-tareas').querySelector(`[value="${o.id}"]`).checked);

  function abrir(v, a = v.semana) {
    abierta = v;
    const moverla = sePuedeMover(v);
    $('vi-titulo').textContent = nombre(v.contrato);
    $('vi-detalle').textContent = v.ciclo ? `Ciclo «${v.ciclo.titulo}», semana del ${textoSemana(v.semana)}.`
      : `${v.omitida ? 'Omitida' : v.atrasada ? 'Quedó pendiente' : 'Propuesta'} para la semana del ${textoSemana(v.semana)}.`;
    $('vi-caja-tareas').hidden = Boolean(v.ciclo);
    $('vi-tareas').replaceChildren(...(v.ciclo ? [] : v.tareas.map((o) => el('label', { className: 'casilla' },
      el('input', { type: 'checkbox', value: o.id, checked: true, disabled: !moverla, onchange: revisar }),
      el('span', {}, `${o.numero} ${o.nombre}`, el('small', { className: 'suave' }, ` ${NOMBRE_CADA[o.cada]}${o.movida ? ` · se proponía el ${corta(o.base)}` : ''}`))))));
    $('vi-mover').hidden = !moverla || Boolean(v.omitida);
    $('vi-semana').value = a;
    $('vi-siguientes').hidden = Boolean(v.ciclo);
    $('vi-una').checked = true;
    $('vi-omitir').hidden = !moverla || Boolean(v.ciclo || v.omitida);
    $('vi-volver').hidden = !moverla || Boolean(v.ciclo) || !v.tareas.some((o) => o.movida || o.omitida);
    $('vi-crear').hidden = Boolean(v.ciclo || v.omitida);
    $('vi-abrir').hidden = !v.ciclo;
    if (v.ciclo) $('vi-abrir').href = `#/p/${encodeURIComponent(v.ciclo.clave)}`;
    $('vi-error').textContent = '';
    revisar();
    $('d-visita').showModal();
  }
  function revisar() {
    const a = $('vi-semana').value;
    const vale = esFecha(a);
    const otra = vale && lunesDe(a) !== abierta.semana;
    const n = abierta.ciclo ? 1 : marcadas().length;
    $('vi-cual').textContent = vale ? `Semana del ${textoSemana(lunesDe(a))}` : 'Elige un día';
    $('vi-guardar').hidden = $('vi-mover').hidden || !otra;
    $('vi-guardar').disabled = $('vi-omitir').disabled = $('vi-volver').disabled = !n;
    $('vi-crear').disabled = otra; // primero se guarda el cambio de semana
  }
  $('vi-semana').addEventListener('input', revisar);

  const guardar = (p, contenido, mas = {}) => pedir('PUT', `/api/pautas/${encodeURIComponent(p.clave)}`, { version: p.version, titulo: p.titulo, lugar: p.lugar, req: p.req, contenido, ...mas });

  async function hacer(cambio) {
    $('d-visita').inert = true;
    $('vi-error').textContent = '';
    try {
      await cambio();
      $('d-visita').close();
      await recargar();
    } catch (x) { $('vi-error').textContent = explicar(x); } finally { $('d-visita').inert = false; }
  }
  const cambiar = (a, sigue) => hacer(() => guardar(abierta.contrato, marcadas().reduce((c, o) => mover(c, [o], a === undefined ? o.base : a, sigue), abierta.contrato.contenido)));

  async function moverCiclo(semana) {
    const { ciclo: c, contrato: k } = abierta;
    // El nombre del mes sigue a la semana, si nadie lo cambió y no lo tiene otro ciclo.
    const nuevo = nombreMes(mesDeSemana(semana));
    const titulo = c.titulo === nombreMes(c.mes) && !ciclosDe(k).some((x) => x.titulo === nuevo) ? nuevo : c.titulo;
    const alDia = c.estado === 'publicada' && !c.sinPublicar;
    const { pauta } = await guardar(c, { ...c.contenido, semana }, { titulo });
    if (alDia) await pedir('POST', `/api/pautas/${encodeURIComponent(c.clave)}/publicar`, { version: pauta.version });
  }
  $('f-visita').addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('vi-guardar').hidden || $('vi-guardar').disabled) return;
    const a = lunesDe($('vi-semana').value);
    mes = mesDeSemana(a);
    if (abierta.ciclo) hacer(() => moverCiclo(a)); else cambiar(a, $('vi-todas').checked);
  });
  $('vi-omitir').addEventListener('click', () => cambiar(null));
  $('vi-volver').addEventListener('click', () => cambiar());
  $('vi-crear').addEventListener('click', () => { $('d-visita').close(); alCrear(abierta.contrato.clave, abierta.atrasada ? lunesDe(hoy()) : abierta.semana); });
  $('vi-abrir').addEventListener('click', () => $('d-visita').close());

  const otroAnio = (d) => { mes = `${Number(mes.slice(0, 4)) + d}${mes.slice(4)}`; pintar(); };
  $('cal-antes').addEventListener('click', () => otroAnio(-1));
  $('cal-despues').addEventListener('click', () => otroAnio(1));
  $('cal-hoy').addEventListener('click', () => { mes = null; pintar(); });
  $('cal-contrato').addEventListener('change', () => {
    soloDe = $('cal-contrato').value;
    history.replaceState(null, '', soloDe ? `#/calendario/${encodeURIComponent(soloDe)}` : '#/calendario');
    pintar();
  });

  return {
    mostrar(lista, contrato) { pautas = lista.pautas; editable = lista.calendario === true; soloDe = pautas.some((p) => p.esContrato && p.clave === contrato) ? contrato : ''; pintar(); },
  };
}

