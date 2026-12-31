# Pautas, avances y reportes

(2026-12-28) Primera versión de la pauta: la oficina la crea y publica, y cualquier usuario de la app la ve y reporta. Solo probada en el PC; falta desplegarla.

## Probar en el PC

```bash
npm run local
```

- Oficina: <http://localhost:5173/app/oficina/>, `oficina` / `oficina12345` (o `jefa` / `jefa12345`, administradora).
- App: <http://localhost:5173/app/>, `prueba` / `prueba12345` (o `otra` / `otra12345`).
- Es el servicio de verdad con una base local. Lo único falso es SharePoint: las fotos quedan en `.simulador/sharepoint/`.
- `npm run local -- --limpio` borra lo hecho y vuelve a los proyectos de ejemplo.

## Dónde vive cada cosa

| Qué | Dónde |
|---|---|
| Cuentas, pautas, registro de fotos, avances y reportes | D1 (`servicio/esquema.sql`) |
| Las imágenes | SharePoint: `<CARPETA_BASE>/<clave>/<AAAA-MM-DD>/` |
| Lo que aún no sube y la copia para ver sin señal | IndexedDB del celular (`app/cola.js`) |

## Reglas

- **La pauta es del proyecto, no de la persona.** Nadie necesita estar asignado.
- **Borrador y publicado son copias distintas.** Lo que edita la oficina llega a los celulares con «Guardar y publicar», un solo botón, o con «Publicar» en la lista de proyectos (Cristóbal, 2026-12-30). Sin tareas, o con el proyecto cerrado, solo guarda.
- **El celular muestra todos los proyectos vigentes.** Los que aún no se publican salen al final, «En preparación», con su nombre, lugar y N°, y no se abren (`enPreparacion` en `/api/proyectos`).
- **La clave no cambia nunca** (`req:<N°>` o `pau:<id>`). El N° puede llegar después: va en la columna `req`.
- **El id de una tarea tampoco cambia.** El número que se ve (1.1) sale de la posición. No se puede quitar una tarea con fotos o avances.
- **Avance:** realizadas sobre las que aplican, todas con el mismo peso. Vale la última marca, por la hora en que se hizo.
- **Un reporte espera** a que suban las fotos de ese proyecto que hay en el mismo celular.

## Compartir y eliminar un proyecto (pedido de CM, 2026-12-30)

Botón ⋯ de cada fila de la oficina, para ingenieros y administradores.

- **Compartir** entrega un enlace del Portal (`enlacePortal` en `app/config.js`), que abre la pauta en su vista «Terreno». Quien lo recibe necesita su cuenta.
- **Eliminar no borra nada:** anota la pauta en la tabla `eliminadas`. Sale de la oficina, de los celulares y de `/api/export`; las fotos siguen en SharePoint. Lo que un celular tenga por subir igual se recibe.
- **Se recupera** en «Eliminados», bajo la lista. Un contrato se va y vuelve con sus ciclos.
- **El N° queda libre** al eliminar. Si otro proyecto lo tomó, el recuperado vuelve sin N°.
- **Un informe entregado no se elimina:** primero se reabre.
- Toda consulta nueva sobre `pautas` lleva `VIGENTE` (`servicio/src/eliminadas.js`).

## Recorrido del técnico (pedido de Enzo, 2026-12-28)

Entrar → elegir proyecto → elegir tarea → fotos → volver y repetir → enviar el reporte. Reglas para no romperlo:

- **Una acción principal por pantalla,** en la barra de abajo. Dentro de un proyecto, la cabecera es solo el botón «Volver a…», con texto.
- **«Tarea realizada» marca y devuelve a la pauta,** que queda en la tarea recién reportada.
- **El momento y el comentario son de cada foto** y son opcionales. La foto se guarda y sube sin esperar esa elección. Si ya subió, el cambio viaja como un evento `foto` con solo los campos que cambiaron.
- **Solo quien tomó la foto** (o un ingeniero, por el servicio) puede cambiar esos datos.
- «Volver» retrocede en el historial, para que el botón atrás del teléfono no reabra tareas ya cerradas.

## Eliminar fotos y revisar partidas (2026-12-28)

- **Eliminar:** quien tomó la foto puede hacerlo hasta que **su** reporte de ese día llega a la oficina. La imagen va a la papelera de SharePoint y queda registrado quién la eliminó. Si se elimina mientras viaja, no revive.
- **Con el reporte enviado, solo la oficina la rechaza.** Una foto rechazada se conserva, pero no cuenta para las fotos pedidas.
- **Una foto tomada después del reporte** se puede eliminar hasta que se envíe otro.
- **Revisión por partida:** aprobar (comentario opcional) o rechazar (comentario obligatorio). La puede hacer cualquier ingeniero o administrador, y se puede deshacer.
- **Un rechazo reabre la tarea** en el celular. «Ya la corregí» la devuelve a «Por revisar». Esa marca lleva en `vio` la revisión que el técnico tenía a la vista: una marca hecha sin señal, sin haber visto el rechazo, no lo tapa.
- **Aprobar exige haber visto lo último.** Si llegó otra foto o cambió la marca, el servicio responde `cambio` y hay que mirar de nuevo.

- **La pantalla de revisión** (2026-12-30): tareas, fotos y decisión lado a lado. Aprobar o pedir corrección pasa a la siguiente por revisar. Un proyecto con algo por revisar se abre ahí. Las pestañas son los pasos (Pauta, Terreno, Revisión, Informe) y cada una dice en qué va.
- **«Nueva pauta»** (antes «Nuevo proyecto»): los proyectos nacen en Requerimientos. La pauta parte en blanco, de una plantilla, de una lista pegada o de otra pauta.

## Varias unidades de un mismo equipo (pedido de Enzo, 2026-12-30)

- **La oficina pone la cantidad:** «Varias unidades iguales» pide el equipo («Marmita»), cuántas hay (2 a 100) y qué grupos se repiten. Los demás grupos se hacen una sola vez. La pauta se escribe una vez.
- **El técnico identifica cada unidad** al abrirla por primera vez (ubicación, número del cliente, serie) y sin eso no ve sus tareas. Funciona sin señal. No deja repetir un identificador del mismo equipo. La oficina lo puede corregir en «Revisión», hasta entregar el informe.
- **Cada unidad es independiente:** avance, fotos, revisión y sección propia en el Word. Las tareas se numeran con la unidad: `U3 1.2` (`A3`, `B1`… si hay más de un equipo).
- **La unidad 1 conserva el id de la tarea** y las demás le agregan `-2`, `-3`… Así se pueden agregar unidades con el trabajo empezado. Se quitan siempre las últimas, y nunca una con fotos o avances.
- **En un contrato** se identifican una vez: el nombre pasa a los demás ciclos. Si se corrige en un ciclo, los que ya tenían uno propio no cambian.
- Se guarda como `equipos` en el contenido de la pauta y `equipo` en cada grupo; el identificador, como evento `unidad`. No hay cambios de esquema. Todo se despliega con `expandir()` en `app/pauta.js`: no recorrer `contenido.grupos` para contar avance.
- **Orden de publicación:** primero el servicio y después la página. El servicio anterior rechaza el evento `unidad` y descarta la cantidad.

## Preinforme en Word (2026-12-28)

- **Entra solo lo aprobado,** sin las fotos rechazadas. La pestaña «Informe» lista las partidas que quedan fuera y por qué. Los porcentajes se calculan sobre todas las partidas, salvo las aprobadas como «no aplica».
- **Las fotos van en pares:** la de antes a la izquierda y la de después a la derecha. Las demás, en el orden en que se tomaron. El pie lleva momento, fecha y comentario; los comentarios forman también la descripción de la tarea.
- **Lo que falta sale en amarillo** (N° Doc., RUT, contacto, equipos entregados). El índice se crea en Word: clic derecho, «Actualizar campos».
- **Los datos del requerimiento** (cliente, tipo de informe, N° Doc.) se guardan con el proyecto y vienen de Quempin con el N° de requerimiento: ver [quempin.md](quempin.md). Revisión, fecha, autor, observaciones y factura son de cada informe y también se guardan. Una pauta es un informe: ver [ciclos.md](ciclos.md).
- El documento se arma en el navegador (`app/oficina/informe.js`), sin dependencias y sin usar la plantilla oficial, que trae datos de un cliente. Si cambia el formato oficial, se cambia ahí.
- El Word se descarga; todavía no se sube a la carpeta del proyecto.

## Antes de desplegar

1. Aplicar `servicio/esquema.sql` a la base remota (solo agrega tablas; sin `fichas`, `contratos` y `ciclos` la web de oficina no abre proyectos).
2. `npm run desplegar`, y **después** publicar la app: la app nueva necesita las rutas nuevas.
3. Decidir cada cuánto se guarda el respaldo. Hoy es un botón de la web, solo para administradores (`GET /api/respaldo`).

## Todavía no está

Subir el preinforme a la carpeta del proyecto, historial de mantenimiento y certificados en el Word, recintos y equipos, periodicidad, «en nombre de», carpetas reales de cada proyecto, copia para el Portal y entrada con la cuenta Microsoft de QUEMPIN.
