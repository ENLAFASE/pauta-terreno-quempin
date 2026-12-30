# CLAUDE.md: Pauta de terreno QUEMPIN

Instrucciones para Claude Code en este repo. El diseño vive fuera del repo: `2026-10-28-diseno-app-registro-fotografico.md` (SharePoint, Gerencia/Ventas). Antes de cambiar la arquitectura, léelo.

## Decisiones que no se cambian sin pedirlo

- (2026-10-28) **Opción A:** el personal de terreno no usa cuentas de Microsoft. Las cuentas viven en D1 y el servicio sube a SharePoint con una app de Entra que tiene `Sites.Selected`: escritura en el sitio Gestión de Proyectos y lectura en Formulación de proyectos.
- (2026-12-28) **La pauta es del proyecto:** cualquier cuenta ve las publicadas y reporta, sin depender de la Planificación del Portal. Pautas, registro de fotos y avances viven en D1; en SharePoint, solo las imágenes. Reglas en `docs/pautas.md`.
- (2026-10-28) Sesión de 30 días; clave que vence a los 60 días, con aviso a 7; con la clave vencida se siguen aceptando fotos. Administradores: NB, ES, CM y LC.
- (2026-10-28) Hospedaje en Cloudflare Workers. Código en `ENLAFASE/pauta-terreno-quempin`, que se migrará a una cuenta de la empresa: las direcciones están solo en `app/config.js` y en `ORIGENES` de `servicio/wrangler.toml`.
- Debe funcionar en cualquier Android o iPhone. El de referencia es el Redmi Note 13 4G (Chrome).
- **Una foto nunca se borra del teléfono antes de que el servicio confirme.** Reintentar nunca duplica: el nombre del archivo sale del id de la foto, la subida usa `conflictBehavior=fail` y el id es único en la base.
- El autor de una foto es siempre el de la sesión, nunca lo que diga el teléfono.

## Convenciones

- Español de Chile en el código, los mensajes y la documentación. Comentarios que explican el porqué, con fecha cuando registran una decisión.
- Sin paso de compilación: la app es JavaScript con módulos ES servido tal cual. Si se agrega un archivo a `app/`, también va en `ARCHIVOS` de `app/sw.js` (lo revisa un test), y se sube `VERSION` en `sw.js` en cada cambio de la app.
- Las funciones sin pantalla van en `app/util.js` o en `servicio/src/*.js` y llevan su test en `tests/`. `npm test` corre con `node --test`.
- El repo es público: ni secretos, ni fotos, ni RUT, ni nombres de contactos de clientes. Los tests usan datos inventados.
- `herramientas/local.mjs` usa el servicio de verdad y solo imita a Graph: si `servicio/src/graph.js` llama algo nuevo, se agrega ahí.
- Una pauta = un informe = una factura (`docs/ciclos.md`). Un contrato es un programa que no se publica; sus ciclos son pautas propias. Los reportes son por técnico y por día.
- Lo que viene del sistema Quempin entra solo por `servicio/src/quempin.js` y lo que se lleva sale solo por `servicio/src/exportar.js` (`docs/quempin.md`). El Intercambio es de solo lectura: el servicio nunca escribe ahí. Los datos del cliente viven en la tabla `fichas` y nunca van en las respuestas que ven los técnicos.
- La web de oficina (`app/oficina/`) queda fuera de `sw.js` a propósito: siempre va a la red.

## Comandos

```bash
npm test                     # tests (Node 20+)
npm run local                # oficina, app y servicio en el PC, con un SharePoint falso
npm run desplegar            # publica el Worker en Cloudflare
```
