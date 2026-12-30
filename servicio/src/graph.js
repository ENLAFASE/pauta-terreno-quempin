// Microsoft Graph con permiso de aplicación Sites.Selected: el servicio solo ve los
// sitios a los que se le dio acceso (guía de configuración, paso 3).

// GRAPH_URL y LOGIN_URL solo se definen al probar en el PC (herramientas/local.mjs).
const GRAPH = 'https://graph.microsoft.com/v1.0';
const LOGIN = 'https://login.microsoftonline.com';

export class ErrorGraph extends Error {
  constructor(paso, estado, detalle) {
    super(`Graph ${paso}: ${estado}`);
    this.paso = paso;
    this.estado = estado;
    this.detalle = String(detalle || '').slice(0, 500);
  }
}

let cache = { token: null, vence: 0 };

export function olvidarToken() {
  cache = { token: null, vence: 0 };
}

export async function tokenApp(env, ahora = Date.now()) {
  if (cache.token && cache.vence - 60000 > ahora) return cache.token;
  const r = await fetch(`${env.LOGIN_URL || LOGIN}/${env.TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.CLIENT_ID,
      client_secret: env.GRAPH_CLIENT_SECRET,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  });
  if (!r.ok) throw new ErrorGraph('token', r.status, await r.text());
  const j = await r.json();
  cache = { token: j.access_token, vence: ahora + j.expires_in * 1000 };
  return cache.token;
}

async function llamar(env, metodo, ruta, { cuerpo, tipo, cabeceras } = {}) {
  const headers = { authorization: `Bearer ${await tokenApp(env)}`, ...cabeceras };
  if (tipo) headers['content-type'] = tipo;
  return fetch((env.GRAPH_URL || GRAPH) + ruta, { method: metodo, headers, body: cuerpo });
}

export function rutaCodificada(partes) {
  return partes
    .flatMap((p) => p.split('/'))
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

// Sube la foto sin pisar nada (conflictBehavior=fail). Si ya estaba, la foto ya llegó
// en un intento anterior: se devuelve la existente. Graph crea las carpetas que falten.
export async function subirArchivo(env, carpeta, nombre, bytes) {
  const ruta = `/sites/${env.SITIO_ID}/drive/root:/${rutaCodificada([carpeta, nombre])}`;
  const r = await llamar(env, 'PUT', `${ruta}:/content?@microsoft.graph.conflictBehavior=fail`, {
    cuerpo: bytes,
    tipo: 'image/jpeg',
  });
  if (r.status === 200 || r.status === 201) {
    const j = await r.json();
    return { estado: 'nuevo', id: j.id, url: j.webUrl };
  }
  if (r.status === 409) {
    const g = await llamar(env, 'GET', `${ruta}?$select=id,webUrl`);
    if (g.ok) {
      const j = await g.json();
      return { estado: 'existia', id: j.id, url: j.webUrl };
    }
    throw new ErrorGraph('buscar archivo', g.status, await g.text());
  }
  throw new ErrorGraph('subir', r.status, await r.text());
}

// Queda en la papelera del sitio: se puede recuperar por un tiempo. Si ya no estaba, da lo mismo.
export async function borrarArchivo(env, archivo) {
  const r = await llamar(env, 'DELETE', `/sites/${env.SITIO_ID}/drive/items/${encodeURIComponent(archivo)}`);
  if (!r.ok && r.status !== 404) throw new ErrorGraph('borrar', r.status, await r.text());
}

// La imagen para mostrarla en la app y en la web: el celular nunca habla directo con SharePoint.
export async function leerImagen(env, archivo, chica) {
  const item = `/sites/${env.SITIO_ID}/drive/items/${encodeURIComponent(archivo)}`;
  if (chica) {
    const r = await llamar(env, 'GET', `${item}/thumbnails/0/medium/content`);
    if (r.ok) return r;
  }
  const r = await llamar(env, 'GET', `${item}/content`);
  if (!r.ok) throw new ErrorGraph('leer imagen', r.status, await r.text());
  return r;
}

// Un archivo de la carpeta de Intercambio del sistema Quempin. Ese sitio es de solo lectura para el servicio.
export async function leerPublicado(env, archivo) {
  const r = await llamar(env, 'GET', `/drives/${env.INTERCAMBIO_DRIVE}/items/${env.INTERCAMBIO_CARPETA}:/publicado/${encodeURIComponent(archivo)}:/content`);
  if (!r.ok) throw new ErrorGraph('leer publicado', r.status, await r.text());
  return r.json();
}
