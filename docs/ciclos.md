# Trabajos únicos y contratos por ciclos

(2026-12-28, definición de Enzo) **Una pauta = un informe.** El informe lleva su propio N° Doc. y se vincula con una factura. Hay dos modalidades, que se eligen al crear el proyecto. En pantalla el contrato se llama «Mantención programada» (Cristóbal, 2026-12-31):

| | Trabajo único | Contrato por ciclos |
|---|---|---|
| Qué es | Una ejecución que termina | Mantenciones periódicas |
| Pautas | Una | Un programa y una pauta por ciclo |
| Informe y factura | Uno por todo el trabajo | Uno por ciclo |
| Jornadas y técnicos | Los que hagan falta | Los que hagan falta en cada ciclo |

## Jornadas y reportes

- Cada técnico envía **su** reporte por **cada día** trabajado. El reporte de uno no cierra las fotos de otro.
- El avance se acumula: la tarea que alguien deja realizada el lunes sigue realizada el martes para todos.
- El celular avisa si a un técnico le falta reportar un día anterior. La oficina ve en «Informe» las jornadas reunidas y las fotos sin reporte.
- El Word trae la tabla «Trabajo en terreno»: fecha, personal y tareas. Los comentarios de los reportes son internos y no se imprimen.

## Contratos

- **Programa:** grupos (equipos o recintos) y tareas, cada uno con su periodicidad. Una tarea puede tener una distinta a la de su grupo. No se publica a los celulares: ahí llegan los ciclos publicados. La oficina lo dice bajo el título.
- **La pantalla de tareas** (2026-12-31) es la misma para un trabajo único, un ciclo y el programa de un contrato: la lista a la izquierda y, a la derecha, la ficha de la elegida. En una pantalla angosta se ve una o la otra. Enter en el nombre agrega la siguiente. Se ordena arrastrando o con ↑ y ↓, también de un grupo a otro. Una tarea que se mueve conserva su periodicidad (`moverTarea()` en `app/oficina/programa.js`). El nombre, el lugar y el N° del contrato están en «Datos del contrato». Entregado el informe, las tareas se leen pero no se editan.
- **La frecuencia se pide al crear** y vale para todas las tareas (`ponerCada()`). Después se cambia para todas en «Todas se hacen», o tarea por tarea. Los grupos que se agregan la heredan.
- **El próximo ciclo** lo calcula `proximoCiclo()`: el primer mes, desde el actual, en que toca algo y que no tiene ciclo. Lo que va «En todos los ciclos» acompaña a los demás y no abre uno solo. Se ve en la lista de proyectos y en «Ciclos e informes».
- **Crear ciclo:** viene con ese mes y las tareas que tocan marcadas; las que no tocan van aparte, con el mes en que toca cada una. El ingeniero ajusta el alcance y elige «Crear y publicar» o «Guardar como borrador». Una **visita correctiva** es un ciclo sin tareas del programa: se escriben ahí mismo, una por línea, y no ocupa el mes de la mantención.
- Lo que quedó sin hacer en un ciclo ya cerrado vuelve a tocar en el siguiente.
- **«Guardar y publicar» en el programa** (Cristóbal, 2026-12-30), o «Publicar» en la lista: sin ciclos, crea y publica el del mes, con todas las tareas. Con un ciclo en curso (el más reciente que ven los técnicos, sin entregar), le lleva lo que cambió y lo publica. Si todos están entregados o cerrados, solo guarda: el próximo se crea con «Crear ciclo».
- Lo ajustado a mano en un ciclo se respeta, y una tarea con fotos o avances no se quita de él. Los demás ciclos no cambian (`app/oficina/programa.js`).
- El ciclo hereda los datos del contrato (cliente, tipo de informe, alcance). El N° Doc., la fecha, las observaciones y la factura son suyos.
- La modalidad se puede corregir mientras no haya ciclos, fotos ni una versión publicada.

## Calendario

(2026-12-31, pedido de Cristóbal) En «Proyectos», el botón «Calendario» muestra las visitas de todos los contratos, o de uno. Las propuestas no se guardan: `app/oficina/calendario.js` las calcula cada vez.

- **De dónde salen:** del «Inicio del programa» y de cada cuánto se hace cada tarea. Con inicio el 10 de marzo, lo semestral se propone para la semana del 10 de septiembre. Sin fecha de inicio, vale el primer ciclo o, si no hay, el día en que se creó el contrato. También hay frecuencia semanal y cada 2 semanas (`'s1'` y `'s2'`).
- **La semana** parte el lunes y pertenece al mes en que cae su jueves.
- **Un ciclo en su semana propuesta no mueve nada.** Si se hace en otra, las siguientes se cuentan desde ella. Cerrado sin hacer la tarea, no cuenta.
- **Atrasadas:** lo que pasó sin ciclo aparece arriba una sola vez, aunque se haya saltado varias.
- **Cambiar una semana:** se arrastra la tarjeta o se abre. El cambio vale solo esa vez, o también para las siguientes. También se puede omitir o volver a la propuesta, para todas las tareas de la visita o para algunas. Un ciclo ya creado también se mueve, si no está entregado ni cerrado.
- **Un ciclo no se crea solo:** la propuesta espera a que alguien elija «Crear ciclo». Un contrato que parte en una semana futura no crea su primer ciclo al guardar.
- Cambiar el inicio, o la frecuencia de una tarea, borra sus semanas cambiadas a mano.
- **En la base** no hay tablas nuevas. Lo cambiado a mano va en el contenido del contrato (`plan`) y la semana de un ciclo, en el suyo (`semana`). Con un servicio anterior el calendario se ve, por mes, pero no deja cambiar semanas ni usar frecuencias por semana.
- **Por definir:** lo mensual y lo quincenal pueden caer en semanas seguidas y no en la misma visita. Se juntan a mano.

## Equipos e historial de mantenimiento

- Los equipos se escriben una vez, en «Datos del contrato», uno por línea: `M1 = Marmita 1, marca y modelo`. Sin código, la oficina asigna uno (E1, E2…).
- **El código identifica al equipo en todos los ciclos.** Cambiarlo o reutilizarlo para otro equipo altera el historial; el nombre se puede corregir.
- En el «Informe» de cada ciclo el ingeniero indica cómo quedó cada equipo (operativo, con inconveniente o no incluido), una observación y el tipo de mantenimiento. Lo decide la oficina, no el técnico.
- El Word usa esos estados en «Condiciones de entrega» y arma el «Historial de mantenimiento», con el formato de los informes de contrato: una fila por ciclo y una columna por equipo. Llega hasta el ciclo del informe, no incluye los posteriores.
- En un trabajo único hay equipos y estados, pero no historial.
- Los servicios anteriores a la app no aparecen: esas filas se agregan a mano en el Word.
- Una vez entregado el informe, solo se puede cambiar el N° de factura.

## Etapas de un informe

Borrador → En terreno → Por revisar → Lista para informe → Entregada, sin factura → Facturada. Se calculan solas (`etapaDe()` en `app/pauta.js`), salvo dos pasos de la oficina: «Marcar como entregado» y escribir el N° de factura.

Entregar saca la pauta de los celulares y congela la revisión y la pauta. Lo que venía en camino sin señal igual llega, y la oficina ve un aviso. «Reabrir informe» lo devuelve a terreno. Ambas acciones quedan registradas con persona y fecha.

## En la base

`contratos` marca qué pautas son programas; `ciclos` une cada pauta de ciclo con su contrato y su mes. Las tareas de un ciclo conservan el id del programa: de ahí sale cuándo se hizo cada una por última vez. La entrega es un evento `entrega`. El código está en `servicio/src/ciclos.js`.

## Por definir

- Quién asigna el N° Doc. de cada ciclo cuando exista el sistema Quempin 2027 (hoy se escribe a mano).
- Si conviene cargar en la app el historial anterior de los contratos vigentes.
- Si la lista de equipos vendrá del sistema Quempin 2027.
