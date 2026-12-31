# La oficina dentro del Portal, sin otro ingreso

Quien ya entró al Portal QUEMPIN con su cuenta Microsoft 365 no escribe usuario ni clave en la oficina (pedido de CM, 2026-12-30). Fuera del Portal nada cambia: la oficina directa y la app del celular siguen con usuario y clave.

## Cómo funciona

1. La oficina, dentro del marco del Portal, le pregunta quién es la persona (`postMessage`, solo con los orígenes `PORTALES` de `app/config.js`).
2. El Portal responde con el `id_token` de Microsoft. Dice quién es; no da permiso sobre archivos ni correo.
3. `POST /api/sesion/portal` comprueba firma, inquilino, app y vigencia (`servicio/src/microsoft.js`), busca el correo en `cuentas_portal` y abre una sesión de 7 días. El rol sale de `usuarios`, nunca del token. Un técnico no entra por aquí.
4. Si la sesión guardada es de otra cuenta, se cambia por la de quien está en el Portal.

No hay que registrar nada en Entra ni agregar direcciones a la app «Portal QUEMPIN».

## Encenderlo (la base va antes que el servicio)

1. `npx wrangler d1 execute terreno-quempin --remote --config servicio/wrangler.toml --file servicio/esquema.sql`
2. `npm test`, `npm run desplegar` y publicar la página.
3. Una vez por persona, y aplicar el `.sql` con el comando que muestra:

   ```bash
   node herramientas/cuentas.mjs portal --usuario cm --nombre "Nombre" --iniciales CM --rol administrador --correo <su cuenta del Portal>
   ```

   Si la cuenta ya existe, conserva su clave y su rol. Los correos no van en este repositorio.

**Quitar a alguien:** `sin-portal` (corta el ingreso y sus sesiones) o `baja`.
