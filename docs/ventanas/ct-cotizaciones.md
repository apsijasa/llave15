# Cotizaciones sin orden · BG-D59

CT-01 incorpora el servidor y la migración; CT-02 agrega las pantallas, el imprimible y la recepción desde una cotización. La cotización de una orden recibida sigue funcionando igual. Los indicadores no cambian.

## Antes de publicar

La sesión coordinadora revisa el diff y ejecuta `pnpm format` y `pnpm gate` completos en el Mac, incluida `e2e/cotizaciones.spec.ts`. Prueba la recepción en la tablet real y toma las capturas de lista, detalle e imprimible. No dar por cerrada la verificación de tablet solo con las pruebas de integración.

## Publicar en Replit

Con los cambios revisados y ya integrados en `origin/main`, desde la **Shell** de Replit:

```sh
git fetch origin && git reset --hard origin/main
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:check
rm -rf node_modules
```

El `reset --hard` reemplaza los cambios locales de Replit: el código que se publica debe estar antes en `origin/main`. La migración se ejecuta solo contra la base del workspace, nunca desde el arranque de la app. Revisa que `db:migrate` y `db:check` terminen correctamente antes de seguir.

El cambio de esquema de esta ventana debe ser únicamente la columna `branches.next_estimate_number` y las tablas `estimates` y `estimate_items`, con sus índices, claves y CHECK nuevos. Ningún CHECK existente cambia, así que no hace falta comparar CHECK en producción. CT-02 no genera una migración adicional.

Después pulsa **Republish**. La publicación instala nuevamente las dependencias; no intentes arrancar la app entre la eliminación de `node_modules` y la publicación.

## Prueba manual después de publicar

1. Con dueño, administración y recepción, abre **Cotizaciones**. Con mecánico, comprueba que no haya entrada en el menú y que las rutas respondan 403.
2. Busca un cliente existente y crea una cotización. Prueba también crear un cliente nuevo y el aviso de ficha duplicada. Revisa tipo de bici, marca y modelo opcionales, notas y validez de 15 días; los límites al crear son 1 y 90.
3. Agrega un servicio con precio para ese tipo de bici, un producto a la venta y un repuesto libre. Quita una línea y revisa los totales. En régimen neto deben verse Neto, IVA y Total. Confirma que el stock aún no cambió.
4. Envía por correo: revisa asunto, líneas, precios, validez, datos del taller y copia al taller. Sin correo o sin líneas, comprueba el aviso correspondiente.
5. Abre **Imprimir**: nombre o logo, dirección y contacto del taller, cliente, líneas, totales, notas y pie «Gestionado con Llave 15». Usa la impresión del navegador; no deben salir ni el menú ni «Volver». Comprueba que tampoco haya desborde horizontal a 820×1180.
6. En tablet, pulsa **Recibir bicicleta**. Revisa el cliente fijado, tipo y servicio prellenados, completa la bici y crea la orden. Termina el checklist, fotos y firma habituales. Revisa que las líneas mantengan sus precios, que los productos descuenten stock y que la orden enlace «Desde la cotización». La cotización debe indicar «Convertida en la orden» y no ofrecer otra conversión.
7. Comprueba en un caso preparado que una cotización vencida no deje agregar líneas ni recibir la bici y que pueda anularse con motivo. Si falta stock o cambió el régimen, toda la recepción debe rechazarse sin dejar una orden parcial.
8. Revisa Vigentes, Vencidas, Convertidas, Anuladas y Todas. Con otra sesión de taller, los enlaces de detalle, impresión y recepción desde la cotización ajena deben responder 404.
