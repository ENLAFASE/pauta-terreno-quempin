// La oficina dentro del Portal: tokens firmados de verdad con una llave de prueba.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './apoyo.mjs';
import servicio from '../servicio/src/index.js';
import { olvidarLlaves } from '../servicio/src/microsoft.js';
import { aBase64url, hashClave, nuevaSal } from '../servicio/src/cuentas.js';
import { generar } from '../herramientas/cuentas.mjs';

const INQUILINO = 'inquilino-de-prueba';
const CLIENTE = 'cliente-de-prueba';
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const par = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const ajeno = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const publica = { ...(await crypto.subtle.exportKey('jwk', par.publicKey)), kid: 'k1' };
const b64 = (x) => aBase64url(new TextEncoder().encode(JSON.stringify(x)));

async function firmar(cambios = {}, { cabeza = {}, llave = par.privateKey } = {}) {
  const s = Math.floor(Date.now() / 1000);
  const cuerpo = `${b64({ alg: 'RS256', kid: 'k1', ...cabeza })}.${b64({
    aud: CLIENTE, tid: INQUILINO, iss: `https://login.microsoftonline.com/${INQUILINO}/v2.0`,
    nbf: s - 10, exp: s + 3600, preferred_username: 'Ingeniera@Ejemplo.cl', ...cambios })}`;
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', llave, new TextEncoder().encode(cuerpo));
  return `${cuerpo}.${aBase64url(new Uint8Array(firma))}`;
}

async function preparar(vincular = [['ip', 'ingeniera@ejemplo.cl']]) {
  olvidarLlaves();
  const m = await montar();
  Object.assign(m.env, { MICROSOFT_INQUILINO: INQUILINO, MICROSOFT_CLIENTE: CLIENTE });
  const antes = globalThis.fetch;
  m.consultas = 0;
  m.caido = false;
  globalThis.fetch = async (url, o) => {
    if (!String(url).endsWith('/discovery/v2.0/keys')) return antes(url, o);
    m.consultas++;
    return m.caido ? new Response('', { status: 500 }) : Response.json({ keys: [publica] });
  };
  for (const [usuario, correo] of vincular) m.env.DB.base.exec((await generar('portal', { usuario, correo, nombre: 'x', iniciales: 'XX', rol: 'ingeniero' })).sql);
  m.post = async (ruta, cuerpo, token) => {
    const r = await servicio.fetch(new Request(`https://x${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
      headers: token ? { authorization: `Bearer ${token}` } : {} }), m.env);
    return { estado: r.status, ...(await r.json()) };
  };
  m.entrar = async (...a) => m.post('/api/sesion/portal', { token: await firmar(...a) });
  return m;
}

test('la cuenta vinculada entra, con el rol de nuestra base y sesión de 7 días', async () => {
  const m = await preparar();
  const r = await m.entrar({ roles: ['administrador'], rol: 'administrador' });
  assert.equal(r.estado, 200);
  assert.equal(r.persona.usuario, 'ip');
  assert.equal(r.persona.rol, 'ingeniero');
  assert.equal(Math.round((new Date(r.vence) - Date.now()) / 864e5), 7);
  const yo = await servicio.fetch(new Request('https://x/api/yo', { headers: { authorization: `Bearer ${r.token}` } }), m.env);
  assert.equal(yo.status, 200);
});

test('un token falso, ajeno o vencido no entra', async () => {
  const m = await preparar();
  const s = Math.floor(Date.now() / 1000);
  const casos = {
    'otra app': [{ aud: 'otra' }], 'otro inquilino': [{ tid: 'otro' }], 'otro emisor': [{ iss: 'https://malo/v2.0' }],
    vencido: [{ exp: s - 3600 }], 'sin vencimiento': [{ exp: undefined }], 'todavía no vale': [{ nbf: s + 3600 }],
    'firma de otro': [{}, { llave: ajeno.privateKey }], 'alg none': [{}, { cabeza: { alg: 'none' } }],
    'alg HS256': [{}, { cabeza: { alg: 'HS256' } }], 'llave desconocida': [{}, { cabeza: { kid: 'k9' } }],
    'sin correo': [{ preferred_username: undefined, email: 'ingeniera@ejemplo.cl' }],
  };
  for (const [caso, a] of Object.entries(casos)) {
    const r = await m.entrar(...a);
    assert.deepEqual([r.estado, r.error], [401, 'token'], caso);
  }
  const bueno = await firmar();
  const [c, , f] = bueno.split('.');
  for (const t of [`${c}.${b64({ aud: CLIENTE })}.${f}`, 'a.b.c', 'x', '', `${bueno}.x`]) {
    assert.equal((await m.post('/api/sesion/portal', { token: t })).estado, 401, t.slice(0, 20));
  }
  assert.equal((await m.post('/api/sesion/portal', {})).estado, 400);
});

test('sin vínculo, inactiva o técnico: no entra', async () => {
  const m = await preparar([['ip', 'ingeniera@ejemplo.cl'], ['tp', 'tecnico@ejemplo.cl']]);
  assert.equal(m.env.DB.base.prepare('SELECT count(*) AS n FROM cuentas_portal').get().n, 1, 'la herramienta no vincula técnicos');
  m.env.DB.base.exec("INSERT INTO cuentas_portal VALUES ('tecnico@ejemplo.cl', 'tp')");
  for (const correo of ['otra@ejemplo.cl', 'tecnico@ejemplo.cl']) assert.equal((await m.entrar({ preferred_username: correo })).error, 'sin-cuenta');
  m.env.DB.base.exec("UPDATE usuarios SET activo = 0 WHERE usuario = 'ip'");
  assert.equal((await m.entrar()).error, 'sin-cuenta');
});

test('crea la cuenta que falta y respeta la que ya existe; la clave de siempre sigue sirviendo', async () => {
  const m = await preparar([]);
  const sal = nuevaSal();
  m.env.DB.base.prepare('UPDATE usuarios SET hash = ?, sal = ?').run(await hashClave('clave-de-prueba', sal, 1), sal);
  const op = { nombre: 'Persona', iniciales: 'PN', rol: 'administrador' };
  m.env.DB.base.exec((await generar('portal', { ...op, usuario: 'ip', correo: 'Ingeniera@Ejemplo.cl' })).sql);
  m.env.DB.base.exec((await generar('portal', { ...op, usuario: 'pn', correo: 'nueva@ejemplo.cl' })).sql);
  assert.equal((await m.entrar()).persona.rol, 'ingeniero', 'el rol de la cuenta que ya existía no cambia');
  const nueva = await m.entrar({ preferred_username: 'nueva@ejemplo.cl' });
  assert.deepEqual([nueva.persona.rol, nueva.persona.cambiarClave, nueva.correo], ['administrador', false, 'nueva@ejemplo.cl']);
  assert.equal((await m.post('/api/sesion', { usuario: 'ip', clave: 'clave-de-prueba' })).estado, 200);
  assert.equal((await m.post('/api/sesion', { usuario: 'tp', clave: 'clave-de-prueba' })).estado, 200, 'los técnicos, igual');
  m.env.DB.base.exec((await generar('sin-portal', { usuario: 'pn' })).sql);
  assert.equal((await m.entrar({ preferred_username: 'nueva@ejemplo.cl' })).error, 'sin-cuenta');
  assert.equal((await m.post('/api/clave', {}, nueva.token)).estado, 401, 'y corta sus sesiones');
});

test('sin configurar responde sin-conexion; Microsoft caído, 503; las llaves se guardan', async () => {
  const m = await preparar();
  m.caido = true;
  assert.deepEqual([(await m.entrar()).estado], [503]);
  m.caido = false;
  await m.entrar();
  await m.entrar();
  await m.entrar({}, { cabeza: { kid: 'inventado' } });
  assert.equal(m.consultas, 2, 'una caída y una buena: ni repetir ni un kid inventado vuelven a preguntar');
  m.env.MICROSOFT_CLIENTE = '';
  assert.deepEqual([(await m.entrar()).estado, (await m.entrar()).error], [503, 'sin-conexion']);
});

test('herramienta: exige un correo y un rol de oficina', async () => {
  const op = { usuario: 'ip', nombre: 'x', iniciales: 'IP' };
  await assert.rejects(generar('portal', { ...op, rol: 'ingeniero', correo: "a'b" }), /--correo/);
  await assert.rejects(generar('portal', { ...op, rol: 'tecnico', correo: 'a@b.cl' }), /--rol/);
});
