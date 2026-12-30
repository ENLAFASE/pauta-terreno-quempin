// La oficina dentro del Portal QUEMPIN (2026-12-30): quien ya entró al Portal con su cuenta Microsoft 365 no entra otra
// vez. El Portal entrega el id_token de Entra (dice quién es; no da permiso sobre ningún archivo); aquí se comprueba su
// firma y se cambia por una sesión de la app. El servicio nunca ve la clave de Microsoft. docs/ingreso-portal.md

import { deBase64url } from './cuentas.js';

const LOGIN = 'https://login.microsoftonline.com';
const HOLGURA = 300;             // segundos de diferencia aceptada entre relojes
const VIGENCIA = 24 * 3600000;   // las llaves públicas de Microsoft se guardan un día
const ESPERA = 5 * 60000;        // y un kid desconocido no las vuelve a pedir antes de 5 minutos

let guardadas = { inquilino: null, llaves: [], pedidas: 0 };

export function olvidarLlaves() {
  guardadas = { inquilino: null, llaves: [], pedidas: 0 };
}

export const microsoftListo = (env) => Boolean(env.MICROSOFT_INQUILINO && env.MICROSOFT_CLIENTE);

export class ErrorLlaves extends Error {}

async function llaveDe(env, kid, ahora) {
  const inquilino = env.MICROSOFT_INQUILINO;
  if (guardadas.inquilino !== inquilino) olvidarLlaves();
  const hallar = () => guardadas.llaves.find((k) => k.kid === kid && k.kty === 'RSA');
  const edad = ahora - guardadas.pedidas;
  if (hallar() && edad < VIGENCIA) return hallar();
  if (!hallar() && edad < ESPERA) return null;
  let j;
  try {
    const r = await fetch(`${LOGIN}/${inquilino}/discovery/v2.0/keys`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    j = await r.json();
  } catch (e) {
    throw new ErrorLlaves(`llaves de Microsoft: ${e.message}`);
  }
  guardadas = { inquilino, llaves: Array.isArray(j.keys) ? j.keys : [], pedidas: ahora };
  return hallar() || null;
}

const parte = (texto) => JSON.parse(new TextDecoder().decode(deBase64url(texto)));

// Devuelve el correo (en minúsculas) si el token es auténtico, vigente y del Portal; si no, null.
export async function correoDe(idToken, env, ahora = Date.now()) {
  if (typeof idToken !== 'string' || idToken.length > 8192) return null;
  const partes = idToken.split('.');
  if (partes.length !== 3) return null;
  let cabeza;
  let datos;
  let firma;
  try {
    cabeza = parte(partes[0]);
    datos = parte(partes[1]);
    firma = deBase64url(partes[2]);
  } catch {
    return null;
  }
  // Solo RS256: aceptar lo que diga el token abriría la puerta a «none» o a una firma simétrica.
  if (!cabeza || !datos || cabeza.alg !== 'RS256' || typeof cabeza.kid !== 'string') return null;
  const inquilino = env.MICROSOFT_INQUILINO;
  const s = ahora / 1000;
  if (datos.aud !== env.MICROSOFT_CLIENTE || datos.tid !== inquilino || datos.iss !== `${LOGIN}/${inquilino}/v2.0`) return null;
  if (!(datos.exp > s - HOLGURA) || !(datos.nbf <= s + HOLGURA)) return null;
  const jwk = await llaveDe(env, cabeza.kid, ahora);
  if (!jwk) return null;
  const llave = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const buena = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', llave, firma, new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  if (!buena) return null;
  // preferred_username lo fija el administrador del inquilino. «email» no: no se usa.
  const correo = String(datos.preferred_username || '').trim().toLowerCase();
  return correo || null;
}
