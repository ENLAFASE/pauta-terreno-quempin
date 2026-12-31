// Dirección del servicio de terreno. Después del primer «npm run desplegar» se cambia
// SUBDOMINIO por el que muestra Cloudflare. Al migrar a la cuenta de la empresa se
// cambia aquí y en ORIGENES de servicio/wrangler.toml.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

export const API = LOCAL ? 'http://localhost:8787' : 'https://terreno-quempin.pauta-terreno-quempin.workers.dev';

// El Portal QUEMPIN: dentro de él la oficina no pide usuario ni clave (docs/ingreso-portal.md)
// Son dos direcciones del mismo Portal: la de siempre y la de la nube de la empresa.
export const PORTALES = LOCAL ? ['http://localhost:8000'] : ['https://cristobal-monzo.github.io', 'https://portal-quempin.panol-quempin.workers.dev'];

// Lo que se comparte de un proyecto: el Portal lo abre en su vista «Terreno», sin pedir otra clave.
export const enlacePortal = (clave) => `${PORTALES[0]}${LOCAL ? '' : '/finanzas-quempin'}/portal/#/terreno/p/${encodeURIComponent(clave)}`;
