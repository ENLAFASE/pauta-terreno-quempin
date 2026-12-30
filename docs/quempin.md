# Conexión con el sistema Quempin

(2026-12-30) La conexión va en dos sentidos, y ninguna de las dos partes escribe en la otra:

| | Qué viaja | Cómo | Código |
|---|---|---|---|
| **Quempin → app** | Los datos de un requerimiento, para la pauta y el informe | El servicio lee lo que Quempin ya publica en la carpeta de Intercambio (SharePoint) | `servicio/src/quempin.js` |
| **App → Quempin** | Avance, jornadas y estado de cada informe | El procesador de Quempin pide `GET /api/export` y lo publica para el Portal, igual que con el Pañol | `servicio/src/exportar.js` |

Probada en local con un Intercambio falso, y el cruce de datos con los archivos reales. **Falta activarla:** el tenant, el despliegue y la parte del Portal.

## Quempin → app

De `Intercambio/publicado/` se leen `requerimientos.json` y, solo si hacen falta:

1. **Cliente:** el de la Planilla. Si está vacío, el de la cotización emitida para ese N° (si todas son del mismo cliente). Si no hay, el organismo que licitó.
2. **RUT:** el de esa cotización o el de `contrapartes.json` con el mismo nombre, si es uno solo.

El 2026-12-30, de 23 adjudicados se obtuvo el cliente en 21, el lugar en 21, el ID de licitación en 17 y el RUT en 8. Dirección, contacto, tipo de informe y alcance no existen en Quempin: se escriben en la oficina.

De los documentos comerciales se usa solo la contraparte; los montos no se guardan ni salen del servicio.

**Campos nuevos:** si la Planilla agrega `rutCliente`, `direccionCliente`, `contactoCliente`, `tipoInforme`, `numeroDocumento` o `alcance`, entran solos. `numeroDocumento` se ignora en los contratos, porque cada ciclo lleva el suyo ([ciclos.md](ciclos.md)).

### Cómo se comporta la oficina

1. En «Nuevo proyecto» se elige de la lista de proyectos en ejecución (`GET /api/requerimientos`: los «Adjudicado» de la Planilla, el nombre corto de `proyectos.json`, el del Portal, solo ayuda a reconocerlo: se guarda el completo, que sale en la portada del informe). N°, nombre y lugar quedan fijos; el lugar se escribe solo si la Planilla no lo trae. Uno que ya tiene pauta la abre. Lo que no está en la lista se escribe a mano: con el N° se completan nombre y lugar.
2. Al crear la pauta, los datos se guardan en la tabla `fichas`. Si Quempin no responde, la pauta se crea igual.
3. Si el N° se agrega o cambia después, se traen al guardar. Los datos del N° anterior dejan de usarse.
4. En «Preinforme», una corrección se guarda aparte y manda; al borrarla vuelve el dato de Quempin. «Actualizar desde Quempin» no toca las correcciones.

El nombre y el lugar de una pauta ya creada no cambian solos: son los que ven los técnicos. Los técnicos no ven la ficha.

## App → Quempin

`GET /api/export` con `Authorization: Bearer <EXPORT_TOKEN>`. Formato: [terreno.schema.json](terreno.schema.json) (un test revisa que la respuesta lo cumpla).

- Un elemento por informe publicado alguna vez. No van borradores, programas de contrato, datos del cliente, montos, fotos ni comentarios.
- No lleva la hora y el orden es fijo: si nada cambió, la respuesta es idéntica.
- Sin `EXPORT_TOKEN` responde 503; con uno equivocado, 401. El token no sirve para nada más.
- Si cambia la forma, se sube `version` y se avisa a quien mantiene el Portal.

## Para activarla

1. Terminar la guía del tenant. El paso 3b (lectura en Formulación de proyectos) es el que permite leer el Intercambio.
2. Crear el token del procesador, de 32 caracteres o más, y cargarlo: `npx wrangler secret put EXPORT_TOKEN --config servicio/wrangler.toml`. Nunca en el repo ni en un chat.
3. Desplegar el servicio y publicar la app.
4. En el Portal: el paso del procesador y la vista. Lo describe el documento para Cristóbal Monzó (SharePoint, Gerencia/Ventas, 2026-12-30).

## Por definir

- Cómo se asigna el N° Doc. de cada informe en 2027. Hoy se escribe a mano.
- Si Quempin indicará que un requerimiento es un contrato periódico. Hoy se elige al crear el proyecto.
- Si el avance de terreno debe alimentar el Análisis Financiero. Hoy solo se muestra.
