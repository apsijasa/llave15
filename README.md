# Vector Bikes

Sitio y reservas en línea del taller de bicicletas Vector Bikes (Av. Kennedy 7666, Vitacura): landing, reserva de horas, cancelación por enlace y panel `/admin`. Corre en Replit con Astro 7 y Postgres 16.

## Estado de producción

| Pieza | Estado |
|---|---|
| Sitio | En producción en **https://vectorbikes.cl**, publicado como Replit **Autoscale** Deployment. |
| Dominio | Registrado en **NIC Chile**; DNS administrado en el **cPanel de Bluehosting** (*Zone Editor*). |
| Conexión con Replit | Registro **A** `vectorbikes.cl → 34.111.179.208` y registro **TXT** `replit-verify=…`. El TXT es **permanente**: si se borra, falla la renovación del certificado SSL. |
| Correos automáticos | **Resend**, enviando desde `send.vectorbikes.cl` (registro DKIM y los CNAME `rsend.send` y `send.send` en cPanel). |
| Casilla del taller | `info@vectorbikes.cl` en **Microsoft 365**. Recibe los avisos de reservas nuevas y cancelaciones. |
| Antispam | **Cloudflare Turnstile** con claves reales, verificado en producción. |
| Panel admin | Operativo en `https://vectorbikes.cl/admin`, con agenda del día y vista de mes. Cuenta `info@vectorbikes.cl` creada en la base de producción. |
| Recordatorios por correo | Cron externo de **Make.com** → `POST /api/tareas/recordatorios` (ver *Recordatorios por correo (cron externo)*). |
| Recordatorios WhatsApp | **Opcionales**: requieren configuración de Meta y un cron externo (ver *Recordatorios*). |

## Operación diaria

Esta sección es para quien atiende el taller; no hace falta saber programar.

### Entrar al panel

1. Abre **https://vectorbikes.cl/admin/login**.
2. Ingresa con el correo `info@vectorbikes.cl` y la clave del panel.
3. Verás la agenda de hoy; desde ahí cambias a la vista de mes, revisas reservas, cambias su estado y bloqueas días u horarios.
4. Las reservas nunca se borran: si una no va, se cambia su estado (por ejemplo, a cancelada).

Si olvidas la clave, no hay botón de "recuperar": hay que cambiarla como se explica abajo.

### Cambiar la clave del panel

El dueño también puede restablecer las claves de otros usuarios en `/taller/usuarios`: escribe una clave nueva de al menos 12 caracteres y pulsa **Restablecer clave**. Se cierran las sesiones de ese usuario. Para cambiar tu propia clave o recuperar el acceso del dueño, usa el comando de abajo.

Se hace desde el workspace de la App en Replit (el editor, no el sitio publicado):

1. En Replit, abre la herramienta **Database**, cambia a la base de **producción** y copia su URL de conexión (empieza con `postgresql://`). Esa URL es secreta: no la pegues en correos, chats ni en el repositorio.
2. Abre la pestaña **Shell** y escribe, en una sola línea, reemplazando lo que está entre comillas:

   ```bash
   DATABASE_URL='<url de producción>' ADMIN_EMAIL='info@vectorbikes.cl' ADMIN_PASSWORD='<clave nueva>' pnpm admin:set-password
   ```

3. La clave debe tener 12 caracteres o más. Si todo sale bien, aparece `{"ok":true,…}`.
4. Cambiar la clave cierra todas las sesiones abiertas: vuelve a entrar en `/admin/login` con la nueva.

Sin el `DATABASE_URL` de producción delante, el comando cambia la clave de la base de **desarrollo**, no la del sitio real.

### Si el sitio deja de cargar

Revisa en este orden:

1. **Registro A en cPanel.** Entra al cPanel de Bluehosting → *Zone Editor* → `vectorbikes.cl` y confirma que existen:
   - **A** `vectorbikes.cl` → `34.111.179.208`
   - **TXT** `replit-verify=…`

   Es lo primero porque ya pasó: al configurar Microsoft 365, Bluehosting reescribió la zona y se perdieron el A de Replit y los CNAME de Resend. Si faltan, créalos de nuevo con los valores que muestra Replit en *Deployments → Settings → dominio*. Los cambios de DNS pueden tardar hasta unas horas en verse.
2. **Correos que no llegan.** En la misma zona, confirma el DKIM de Resend y los CNAME `rsend.send` y `send.send`; en Resend el dominio `send.vectorbikes.cl` debe aparecer *Verified*.
3. **Estado del servidor.** Abre `https://vectorbikes.cl/api/health`. Debe responder `{"ok":true,"db":true}`. Si responde pero `db` es `false`, el problema es la base; si no responde, revisa en Replit *Deployments* que la publicación esté activa y mira sus *Logs*.
4. **Aviso del navegador sobre el certificado.** Casi siempre es el TXT `replit-verify` borrado. Vuelve a crearlo.

Nunca toques los registros MX, SPF ni autodiscover de Microsoft 365: son los que hacen que `info@vectorbikes.cl` reciba correo.

## Operación del taller

| Estado de la orden | Etiqueta |
|---|---|
| `creado` | Creado |
| `diagnostico` | Diagnóstico |
| `esperando_aprobacion` | Esperando aprobación |
| `en_progreso` | En progreso |
| `esperando_repuesto` | Esperando repuestos |
| `en_pausa` | En pausa |
| `lista_para_retirar` | Lista para retirar |
| `pagado` | Pagado |
| `entregada` | Retirada |
| `cancelada` | Cancelada |

Se paga antes de retirar: la orden pasa a Pagado al completar el saldo y recién entonces se entrega. Si después se anula un pago o cambia el total, vuelve a Lista para retirar.

### Acceso y equipo

Entra por `/admin/login` con tu correo y clave y abre `/taller`. También puedes abrir `/taller` directamente: si falta la sesión, el login te devuelve ahí. El mecánico entra al taller; dueño, administrador y recepción llegan por defecto a la agenda `/admin` y pueden pasar al taller.

Solo el dueño administra el equipo en `/taller/usuarios`: crea usuarios con nombre, correo, rol y clave inicial de 12 a 1024 caracteres. Desde la misma pantalla puede cambiar el rol, desactivar, reactivar y restablecer claves de otros usuarios. Desactivar o cambiar el rol revoca sus sesiones. No puedes modificar tu propio usuario ahí y debe quedar al menos un dueño activo en la sucursal.

### Reservas

Las reservas próximas están en `/taller/reservas`. Una reserva puede traer hasta **tres bicicletas**: la cantidad se elige en **Nueva reserva**, antes de ver los bloques libres, y cada bici lleva su marca y lo que necesita. Cada bici ocupa un cupo de los cuatro del día, y en el taller ocupa un bloque, así que tres bicis necesitan tres bloques seguidos; el retiro a domicilio ocupa dos bloques y cobra el recargo una sola vez, sean una o tres. En la lista, cada bici se recibe por separado con **Recibir (1 de 3)**, que precarga la que sigue, y cada una queda con su propia orden, checklist, fotos y firma. Mientras haya una bici recibida, la reserva ya no se puede reprogramar. La reserva por el sitio sigue siendo de una bicicleta.

Para cambiar el día o la hora de una reserva, pulsa **Reprogramar**: elige el día, revisa los bloques libres y confirma. La reserva mantiene su código y su enlace de cancelación, así que el cliente sigue usando los mismos, y si tiene correo registrado recibe un aviso con el horario anterior, el nuevo y el calendario actualizado. Solo se reprograman reservas confirmadas que todavía no tienen orden de trabajo; si la bici ya se recibió, hay que cancelar y crear otra. Para cambiar la modalidad, la comuna o los datos del cliente también se cancela y se crea otra.

### Recepción en la tablet

La recepción la puede hacer cualquier rol, incluido el mecánico. El mecánico accede a sus órdenes y a las recepciones sin asignar en estado Reservada, Recibida o Diagnóstico.

1. Abre **Nueva recepción** en `/taller/recepcion/nueva`, o inicia la recepción desde una reserva en `/taller/reservas` para traer sus datos.
2. Busca al cliente por nombre, teléfono o RUT y usa su ficha y bicicleta. Si es nuevo, registra nombre y teléfono; correo y RUT son opcionales. Para una bicicleta nueva, completa marca, modelo y tipo. Escribe el servicio solicitado y pulsa **Crear orden**.
3. Completa todos los puntos del **Checklist**, anota observaciones y guarda. Lo marcado ya no se pierde: cualquier botón de la página guarda primero el checklist, el aviso dice cuántos puntos van de 7 y nombra los que faltan, y cada punto sin guardar aparece como «Pendiente». Registra los accesorios que quedan con la bici y agrega los servicios del catálogo; el precio corresponde al tipo de bicicleta. El mecánico puede agregar servicios del catálogo, pero no cambiar precios.
4. Revisa la fecha sugerida según la carga del taller y pulsa **Confirmar fecha** con la fecha acordada con el cliente.
5. Pulsa **Continuar a fotos y firma**. Puedes **Abrir cámara** y sacar varias fotos seguidas sin salir de la página, o elegirlas de la galería: quedan en una cola de hasta 20 y se mandan todas juntas con **Subir N fotos**. Si una falla, queda en la cola para reintentarla. Toma al menos una foto de recepción y espera a que termine de subir. Pide la firma del cliente en la tablet y escribe el nombre de quien firma.
6. Pulsa **Finalizar recepción**. Solo se completa con checklist, foto, fecha confirmada y firma; la orden queda **Recibida**. Si faltan datos, la pantalla los indica.

Al finalizar la recepción, el cliente recibe un correo con el resumen si tiene correo registrado. El taller recibe una copia de ese correo y del de "Lista para retirar" en `info@vectorbikes.cl`, con el mismo contenido que vio el cliente. Los dos llevan el enlace de seguimiento de la orden.

### Etiqueta y trabajo

Desde el detalle de la orden, abre **Etiqueta** y pulsa **Imprimir**. Selecciona la impresora de etiquetas con papel de **62 mm**, sin márgenes. La etiqueta lleva el número de orden, nombre del cliente, entrega estimada y QR; el QR abre la orden interna y requiere sesión. Haz una impresión de prueba para revisar el tamaño y la lectura antes de usarla en una bici.

Cada orden tiene un **enlace de seguimiento** público (solo primer nombre, bici, estado y fecha estimada). Se copia o se manda por WhatsApp desde el detalle de la orden.

La **fecha de entrega** se cambia en el detalle de la orden con **Guardar y avisar al cliente** (también desde la pestaña Recepción). Si la bici ya está en el taller y el cliente tiene correo, recibe el aviso con la fecha anterior y la nueva.

En la orden se asigna el mecánico; un mecánico puede **Tomar orden** si está sin asignar y Recibida o en Diagnóstico. Registra el diagnóstico, cambia a los estados disponibles y usa **Galería** para las fotos de reparación y terminado. **Líneas** registra servicios y repuestos: los precios se editan en la misma tabla y se guardan todos con **Guardar cambios**; cualquier otro botón de la página guarda antes los precios editados, y un precio inválido detiene todo y se marca en su campo. **Componentes** conserva lo instalado y lo reemplazado en el historial de la bicicleta.

Al agregar un repuesto, si la bici ya está en el taller y el cliente tiene correo, recibe un aviso con el repuesto y el nuevo total.

Cuando las líneas estén listas, **Enviar cotización por correo** manda al cliente el presupuesto con el total y el enlace de seguimiento; se puede reenviar si cambia.

### Trabajos adicionales por WhatsApp

Dueño, administrador o recepción abren **Adicional**, escriben problema, recomendación y precio en pesos y pulsan **Crear propuesta**. Copia el enlace en ese momento o pulsa **Enviar por WhatsApp** y envía el mensaje desde WhatsApp. El cliente abre el enlace y aprueba o rechaza; la decisión queda registrada y el trabajo aprobado se agrega a la orden. Si necesitas otro enlace para una propuesta pendiente, pulsa **Generar nuevo enlace**: el anterior deja de servir. El mecánico no propone adicionales ni modifica precios.

### Control de calidad

Al terminar la reparación, pasa la orden a **Control de calidad** y abre esa pantalla en la tablet. Solo el dueño puede registrar la revisión: marca **OK** o **Falla** en todos los puntos, anota lo necesario y pulsa **Aprobar control**. Si todo está OK, queda **Lista para retirar**; si hay una falla, vuelve a **En reparación** y conserva el historial. Actualmente se permite el autocontrol del dueño y queda identificado en el historial.
Al aprobar el control, se avisa al cliente por correo si tiene un correo registrado. Si WhatsApp está habilitado y el cliente lo aceptó al reservar, también recibe el aviso por WhatsApp.

### Pagos y entrega

Dueño, administrador o recepción abren **Entrega** para registrar un abono o pago final, con método transferencia, tarjeta, efectivo u otro, y monto entero en pesos. Solo puede haber un abono vigente; el monto no puede superar el saldo. Dueño y administrador pueden anular pagos antes de entregar.

Cuando la orden esté **Lista para retirar**, registra el pago pendiente hasta dejar saldo cero. Pide la firma de quien retira, confirma su nombre y pulsa **Entregar bicicleta**. La entrega exige saldo cero y firma; queda **Entregada**. La pantalla registra los pagos recibidos en el taller.

### Informe e historial

Dueño, administrador o recepción pueden abrir **Informe** cuando la orden esté Lista para retirar o Entregada. Revisa las recomendaciones sugeridas por los servicios, completa **Próximas revisiones** y pulsa **Generar informe**. Copia el enlace que aparece una sola vez o envíalo por WhatsApp. El cliente ve bicicleta, trabajo, problemas, componentes, fotos de antes y después, recomendaciones, trabajos rechazados y total. Regenerar el informe actualiza su contenido e invalida el enlace anterior. Las fichas de cliente y bicicleta conservan su historial.

El formulario trae la fecha sugerida de la próxima mantención (seis meses) y una nota; el cliente la ve en el informe y, si la dejas, recibirá un recordatorio una semana antes. Déjala vacía para no avisar.

### Garantía

En una orden **Entregada**, dueño, administrador o recepción pueden escribir el motivo y pulsar **Abrir garantía**. Se crea otra orden para el mismo cliente y bicicleta, vinculada a la original, y se abre su recepción. Completa nuevamente checklist, fotos, fecha y firma; la orden original se conserva.

### Si falla una foto

Espera el resultado de la subida. Si aparece **No se pudo subir la foto. Intenta de nuevo.**, revisa la conexión y vuelve a seleccionarla. El límite es **15 MB por foto** y el archivo debe ser una imagen. Si seleccionaste varias y una falla, recarga la galería para comprobar cuáles quedaron guardadas antes de reintentar las pendientes. La recepción exige al menos una foto guardada. Conviene subir las fotos antes de firmar: una subida exitosa recarga la página.

### Indicadores

Dueño y administrador ven en **Indicadores** los ingresos por medio de pago, las entregas y el ticket promedio, las órdenes por estado, los servicios más pedidos, los clientes nuevos y recurrentes, la conversión de reservas y la cobertura de checklist, control e informes, para el rango de fechas que elijan (hasta un año). Desde la fase 2 suma la Etapa B: egresos, balance, mix de ingresos, POS por proveedor e inventario.

Desde la Etapa C la pantalla es un panel: cuatro señales comparadas con el período anterior (ingresos, ticket promedio, trabajos abiertos y balance neto), evolución diaria de ingresos y gastos, mix de ingresos, servicios y estados que concentran la carga, antigüedad de los trabajos abiertos, embudos de adicionales y de agenda, recurrencia de clientes, cobertura de checklist, inventario y calidad del registro de pagos. Las tablas de siempre quedan al pie como detalle.

La sección **Cómo va el mes** muestra siempre el mes en curso: meta mensual, ingresos a la fecha, avance, proyección al cierre por días de atención sin feriados y ritmo necesario por día hábil restante, junto al historial de los seis meses completos anteriores con meta. Solo el dueño fija la **Meta de ingreso** en **Mi taller**; se repite hasta cambiarla y 0 la desactiva. Administración puede ver el avance. No cambia el rango ni los CSV del panel.

La tarjeta **Descargar reportes** entrega tres CSV para Excel: **Ingresos y egresos**, **Resumen del período** y **Por mecánico**, con el rango vigente del panel. Se descargan desde `GET /taller/indicadores/<reporte>.csv?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (`ingresos-egresos`, `resumen`, `mecanicos`). No incluyen datos personales de clientes ni texto libre; comisión y neto de cada pago solo salen con `costs.view`.

### Calculadora de costos

Dueño y administración usan `/taller/calculadora` con `costs.view`. Guarda los gastos mensuales y las horas facturables por sucursal; sugiere gastos desde el mes calendario anterior, sin repuestos, y permite elegir servicios del catálogo o productos del inventario.

- Gasto del mes ÷ horas facturables = costo por hora.
- Minutos × costo por hora ÷ 60 + insumos = costo del servicio.
- Precio neto = costo ÷ (1 − margen).

La ganancia se mide sobre el precio de venta; el precio sugerido se redondea hacia arriba al peso y también se muestra con IVA. La calculadora nunca cambia precios guardados.

### Tareas diarias y respaldos

El escenario de **Make.com** se configura para las **10:00**, zona **America/Santiago**, y encadena cuatro llamadas POST: `/api/tareas/recordatorios`, `/api/tareas/alertas`, `/api/tareas/retencion` y `/api/tareas/mantenciones`, con `Authorization: Bearer <TASKS_SECRET>`. El secreto va en Make.com y en los secretos de la publicación. Configura un aviso al dueño ante respuestas fallidas; los detalles están en **Recordatorios por correo (cron externo)**.

Recordatorios envía los correos del día anterior; alertas manda al taller el resumen de órdenes atrasadas y debe llamarse una sola vez al día. Retención elimina las copias completas de fotos de recepción de más de seis meses y conserva las miniaturas para el historial e informe. Las fotos de reparación y terminado se conservan. Mantenciones avisa al cliente una semana antes de la fecha sugerida en el informe, una sola vez. La integración opcional de recordatorios WhatsApp tiene su propio cron, descrito en **Recordatorios**.

Confirma en el panel **Database** de Replit que los respaldos programados de la base estén activos y revisa sus puntos de restauración. Las fotos y firmas están en almacenamiento separado: respalda también ese almacenamiento junto con la base. La aplicación no programa respaldos; esa configuración se administra en la plataforma.

## Operación de la fase 2

La fase 2 agrega inventario, compras, ventas de mostrador, caja diaria, gastos, cobros con POS (Transbank, Mercado Pago o Getnet) como registro e indicadores financieros (`blueprints/vector-taller-f2/FASE2.md`).

### Los dos interruptores

Los dos llegan apagados: mientras nadie los toque, el taller funciona como antes de la fase 2.

| Interruptor | Dónde | Quién | Qué cambia |
|---|---|---|---|
| Régimen de precios de órdenes nuevas | `/taller/catalogo` | Dueño o administración (`catalog.edit`) | En **Precios netos**, cada orden nueva muestra Neto / IVA (19%) / Total. Las órdenes existentes no cambian de régimen nunca. |
| Control de caja | `/taller/caja` | Dueño o administración (`dashboard.finance`) | Habilitado, todo cobro, venta, gasto o devolución en efectivo exige una caja abierta y queda en sus movimientos. No se puede desactivar con una caja abierta. |

Pasar a precios netos conviene después de cargar el catálogo y el inventario en netos. Habilitar la caja es el corte C5 descrito en `docs/ventanas/f2-v3.md`.

### Publicación en tres ventanas

Cada ventana tiene su guía, con precondiciones, pasos en Replit, verificación y reversión:

- `docs/ventanas/f2-v1.md`: inventario, compras y precios netos (migración `0028`).
- `docs/ventanas/f2-v2.md`: ventas de mostrador y Mercado Pago (`0029` a `0031`; la `0031` es la única no aditiva de la fase).
- `docs/ventanas/f2-v3.md`: caja diaria y gastos (`0032` y `0033`).

Se pueden publicar juntas: `db:migrate` aplica todas las pendientes en orden.

### Inventario inicial

```bash
pnpm inventory:import <archivo.csv> <correo> [--dry-run]
```

El CSV vive **fuera del repositorio**. El comando escribe en la base de `DATABASE_URL`: en la Shell del workspace de Replit es la de **desarrollo**; cargar el inventario en producción requiere la conexión de producción y se coordina aparte. Corre primero con `--dry-run` para revisar los errores sin escribir. El correo es el de un usuario dueño o administración, que queda como autor de los productos y de sus movimientos iniciales. Sale `0` si todo entró, `1` si el CSV o el correo tienen errores, y `2` si faltan argumentos o falla la base.

### Chequeo diario `f2:check`

```bash
pnpm f2:check
```

Revisa todas las sucursales e imprime solo conteos, nunca datos personales:

| Campo | Cuenta |
|---|---|
| `netoInconsistent` | Órdenes en precios netos cuyo IVA no es el 19% redondeado del neto. |
| `cashUnlinked` | Pagos en efectivo vigentes sin caja, registrados después del último cambio del interruptor en una sucursal con la caja habilitada. |
| `cashDifferenceOver` | Cierres de caja con una diferencia de más de $5.000, en cualquier sentido. |
| `stockDrift` | Productos cuyo stock no coincide con la suma de sus movimientos. |

Sale `0` si los cuatro están en cero, `1` si alguno no, y `2` si no pudo conectarse a la base.

**Ojo:** `f2:check` revisa la base a la que apunta `DATABASE_URL`. En la Shell del workspace de Replit esa es la base **de desarrollo**, no la de producción. Para revisar producción, durante el primer mes de operación con stock y caja el dueño corre cada día esta consulta de solo lectura en el panel **Database** de producción; las cuatro columnas deben dar `0`:

```sql
select
  (select count(*) from work_orders
     where pricing_mode = 'neto' and vat_clp <> (subtotal_clp * 19 + 50) / 100) as neto_inconsistent,
  (select count(*) from payments p join branches b on b.id = p.branch_id
     where b.cash_control_enabled and p.method = 'efectivo' and p.voided_at is null
       and p.cash_session_id is null
       and p.created_at > (select max(a.created_at) from audit_log a
                           where a.branch_id = p.branch_id and a.action = 'cash.control_changed')) as cash_unlinked,
  (select count(*) from cash_sessions
     where closed_at is not null and abs(difference_clp) > 5000) as cash_difference_over,
  (select count(*) from products p
     where p.stock_qty <> coalesce((select sum(m.quantity) from stock_movements m
                                    where m.product_id = p.id), 0)) as stock_drift;
```

Claude nunca consulta producción.

### Asistente de WhatsApp para el personal

Desde la decisión BG-D59 el personal autorizado puede escribirle por WhatsApp a un asistente del sistema. No es un canal para clientes: el número de WhatsApp Business del taller sigue en el celular del taller; el asistente responde desde el número de la Cloud API de Meta que configura la plataforma.

- **Quién puede.** Solo los usuarios con rol dueño (`agent.use`), y solo desde un teléfono enlazado. El dueño enlaza y quita teléfonos en `/taller/asistente`; un número desconocido no recibe respuesta.
- **Qué hace.** Consulta órdenes, clientes, agenda, horas libres, caja, inventario, panel y biblioteca técnica con el mismo permiso del usuario (el mecánico nunca ve costos ni datos de contacto). Puede proponer siete acciones: cambiar el estado de una orden, asignar mecánico, anotar, crear, cancelar o reprogramar una reserva e iniciar una recepción. Cada acción se guarda como pendiente y solo se ejecuta si la persona responde «sí» al resumen; cualquier otro texto la descarta y vence a los 10 minutos.
- **Qué no hace.** Nada de pagos, ventas, stock ni precios; esas operaciones siguen en la tablet.
- **Configuración.** La lista de Meta (App Secret, token de verificación, token permanente, número de la Cloud API, webhook `https://llave15.cl/api/whatsapp/webhook` suscrito al campo `messages`) y los secretos nuevos (`WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `AGENT_PROVIDER=openai`, `OPENAI_API_KEY`, `AGENT_MODEL`) están en `docs/ventanas/w-01-agente.md`. La pantalla `/taller/asistente` muestra si cada pieza está configurada, sin mostrar valores.
- **Barredora.** Agrega a Make.com una llamada `POST /api/tareas/agente` cada 5 a 15 minutos con `Authorization: Bearer <TASKS_SECRET>`: retoma mensajes que quedaron sin respuesta, expira confirmaciones vencidas y borra el texto de los mensajes de más de 30 días (las filas se conservan).

### Criterios de la fase y sus pruebas

| Criterio (FASE2 §14) | Prueba |
|---|---|
| 1. Una compra sube el stock con un movimiento `compra` | `tests/integration/purchases.test.ts` (F2-07) |
| 2. El repuesto de una orden descuenta stock y lo devuelve al anular | `tests/integration/part-stock.test.ts` (F2-12) |
| 3. Dos consumos del último stock: nunca queda negativo | `tests/integration/products.test.ts` (F2-03) y `part-stock.test.ts` |
| 4. Venta en efectivo con caja abierta: venta, pago e ingreso | `tests/integration/cash-sales-refunds.test.ts` (F2-29) y `e2e/caja-efectivo.spec.ts` |
| 5. Sin caja abierta, el efectivo responde `cash_closed` sin escribir | `tests/integration/cash-order-payments.test.ts` (F2-28) y `cash-sales-refunds.test.ts` |
| 6. El cierre calcula esperado y diferencia | `tests/integration/cash.test.ts` (F2-27) |
| 7. Un gasto en efectivo descuenta de la caja; uno por transferencia no | `tests/integration/expenses.test.ts` (F2-30) |
| 8. Un cobro con POS guarda su proveedor (Transbank, Mercado Pago o Getnet) y el bruto llega a indicadores (F2-D30; antes, Mercado Pago con id y comisión) | `tests/integration/pos-payments.test.ts`, `indicators-finance.test.ts` y `e2e/venta-pos.spec.ts` |
| 9. El mecánico nunca recibe costos | Omisión por rol en `products.test.ts`, `part-stock.test.ts`, `payments-extension.test.ts`, `sales.test.ts` y `e2e/inventario-ajuste.spec.ts` |
| 10. Indicadores muestra egresos, balance y mix | `tests/integration/indicators-finance.test.ts` y `indicadores-finance-page.test.ts` (F2-34) |
| 11. La auditoría registra ajustes, cierres, anulaciones y descuentos | `products.test.ts` (`stock.adjusted`), `cash.test.ts` (`cash.closed`), `sales.test.ts` (`sale.voided`, `sale.discounted`), `cash-sales-refunds.test.ts` (`cash.refund`) |
| 12. Orden neta de $10.000: IVA $1.900 y total $11.900; las anteriores no cambian | `tests/integration/pricing-totals.test.ts` y `order-amounts-page.test.ts` |
| 13. `pnpm gate` en verde | `pnpm gate` |
| 14. Un mes de operación real con stock y caja sin planilla | Lo confirma el dueño; la consulta de salud da `0` en producción cada día del mes |

## Biblioteca técnica

Biblioteca compartida dentro de `/taller` (menú **Conocimiento**): componentes, especificaciones, procedimientos, compatibilidad, herramientas y documentación, con un asistente que cita sus fuentes. Diseño y decisiones: `blueprints/vector-biblioteca/BIBLIOTECA.md`; publicación: `docs/ventanas/bt-v1.md`.

### Cómo se usa

- **Buscar** (`/taller/biblioteca`): por código exacto (`RD-M8100-SGS`), fabricante, modelo, síntoma o palabra técnica, o por una de las ocho categorías. La coincidencia exacta va primero.
- **Ficha de variante**: resumen, especificaciones con su estado y fuente, compatibilidad, procedimientos, documentos e historial de versiones. Un dato sin fuente se muestra como **Sin dato verificado**: no se ajusta con él.
- **Procedimientos**: pasos numerados, herramientas, comprobaciones, advertencias y controles finales.
- **Compatibilidad**: elegir el conjunto (mando, cambio, cassette, cadena, plato, núcleo). Sin evidencia documentada el resultado es **No verificada**, aunque las velocidades coincidan.
- **Herramientas**: buscar por operación o componente; ver especificaciones por variante y tipo de dato.
- **Documentos**: por defecto se enlaza al original del fabricante; solo una copia autorizada se ve dentro del taller.
- **Asistente** (`/taller/biblioteca/asistente`): responde solo con fuentes de la biblioteca, con su nivel de confianza, los supuestos y la siguiente verificación. No reemplaza el manual oficial.
- **En la orden** (pestaña **Biblioteca**): contexto de la bici y sus componentes, consulta al asistente con el contexto de esa orden y **Agregar al diagnóstico**, que guarda un borrador solo al tocarlo. "Confirmar diagnóstico" lo deja confirmado. Nada de esto cambia precios, pagos, inventario, aprobaciones ni el estado de la orden.

### Propuestas y curador central

Cualquier usuario propone conocimiento en **Propuestas** (borrador → enviada). El sistema marca teléfonos, RUT, correos y patentes. Solo el **curador central** revisa en **Revisión**: pide cambios, aprueba, rechaza y publica una versión nueva; la anterior queda intacta. El curador es un usuario dueño o administrador con la marca `users.library_curator`, que se activa en la base (ver `docs/ventanas/bt-v1.md`). La revisión nunca muestra datos del taller que propuso.

### Paquete de contenido

- `pnpm library:import [--dry-run] [ruta]`: importa el paquete global (por defecto `src/data/library/pack.json`) sin duplicar y reconstruye el índice del asistente. Sale 0, 1 (paquete inválido) o 2 (sin conexión).
- `pnpm library:export [ruta]`: exporta el conocimiento global publicado, para llevarlo a otra instalación. Nunca incluye propuestas, diagnósticos, notas ni consultas de ningún taller.
- El paquete trae identificadores públicos y enlaces a manuales oficiales, **sin torques ni compatibilidades inventadas**.
- **Ojo:** como `inventory:import`, escribe en la base de `DATABASE_URL`; en la Shell del workspace de Replit es la de **desarrollo**. Para producción se le pasa la conexión de producción solo a ese comando (`docs/ventanas/bt-v1.md`).

### Asistente: proveedor y cuotas

- `AI_PROVIDER=none` (por defecto): modo **solo fuentes**, sin servicio externo.
- `AI_PROVIDER=anthropic` + `ANTHROPIC_API_KEY` (solo en *Secrets*): usa la Messages API con `AI_MODEL` (por defecto `claude-opus-5-5`), salida JSON y respaldo automático ante rechazos.
- Cuotas: 200 consultas al día por sucursal y 5 por minuto por usuario. Cada consulta se guarda con la pregunta y la respuesta redactadas.

### Chequeo

`pnpm library:check` cuenta anomalías de aislamiento e integridad (diagnósticos, notas o consultas ligadas a otra sucursal, artículos publicados sin versión, especificaciones verificadas sin fuente, trozos huérfanos). Sale 0 sano, 1 con anomalías, 2 sin conexión.

## Publicar

1. Corre `pnpm gate` en el workspace y confirma que sale 0.
2. **Borra `node_modules` antes de cada Publish:** `rm -rf node_modules`. El instalador de Replit falla si la carpeta existe.
3. *Deployments → Autoscale → Publish*.
4. Al terminar, comprueba `https://vectorbikes.cl/api/health`.

Para seguir trabajando en el workspace después de publicar, reinstala con `pnpm install --frozen-lockfile`.

## Pendientes

- **Recordatorios WhatsApp.** La integración directa opcional con Meta Cloud API se activa solo al configurarla; el endpoint protegido debe llamarlo un cron externo de **Make.com** (ver *Recordatorios*). No se ejecuta un cron interno de la app.
- **Rotar la credencial de la base de producción.** La contraseña de la base de producción no ha sido rotada desde el lanzamiento. Tras rotarla hay que actualizar el `DATABASE_URL` en los secretos de la deployment y volver a publicar.
- **Feriados 2027.** Ver *Configuración de producción → Feriados 2027*.

## Desarrollo

Requisitos: Node 24 (`.nvmrc`; mínimo 22.12) y pnpm 12.4.2 activado con corepack.

`package.json` no lleva el campo `packageManager`: Replit lo reescribe al publicar y, si existe, su instalación con pnpm 10 intenta autoinstalar pnpm 12 y aborta. La versión se fija donde manda, en el `build` de `[deployment]` en `.replit` (`corepack pnpm@12.4.2 …`); no vuelvas a agregar el campo.

1. En la Replit App elige **Node.js 24** en el selector de lenguaje/módulo.
2. Activa pnpm: `corepack enable` (con `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`) y comprueba `pnpm --version` → `12.4.2`.
3. Instala: `pnpm install --frozen-lockfile`.
4. Copia `.env.example` a `.env`. En Replit los valores reales van en *Secrets* y tienen precedencia sobre `.env`. En desarrollo usa `EMAIL_TRANSPORT=console` y las claves de prueba de Turnstile.
5. Levanta el servidor: `pnpm dev` → http://localhost:4321.
6. Crea la cuenta del panel: `ADMIN_EMAIL=… ADMIN_PASSWORD=… pnpm admin:set-password` (clave de 12 caracteres o más; volver a ejecutarlo cambia la clave y cierra las sesiones abiertas).

Antes de publicar o de dar una tarea por terminada, la compuerta debe pasar:

```bash
pnpm gate   # check + test + build + test:build + smoke
```

`pnpm ci` no sirve: es un comando propio de pnpm.

## Base de datos

- Crea la base en la herramienta *Database* del workspace de Replit; Replit define `DATABASE_URL`.
- El esquema vive en `src/server/db/schema.ts`. Después de cambiarlo:
  - `pnpm db:generate` genera la migración en `drizzle/` (nunca se edita a mano).
  - `pnpm db:migrate` la aplica. **Solo contra la base del workspace.**
  - `pnpm db:check` confirma que están todas las tablas.
- Al publicar, Replit propaga el esquema a la base de producción. La app nunca migra al arrancar y `db:migrate` jamás se ejecuta contra producción.
- Las reservas nunca se borran: se cambia su `status`.

## Recordatorios por correo (cron externo)

El recordatorio del día anterior a cada reserva lo dispara un escenario de **Make.com**, no una Scheduled Deployment (Replit no permitió una segunda publicación en la misma App).

- Programación: diaria a las **10:00**, zona **America/Santiago**.
- Llamada: módulo HTTP, `POST https://vectorbikes.cl/api/tareas/recordatorios`, cabecera `Authorization: Bearer <TASKS_SECRET>`, sin cuerpo, timeout de 120 segundos.
- `TASKS_SECRET` (mínimo 32 caracteres; genéralo con `node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'`) va en los *Secrets* de la Autoscale Deployment y en Make.com, nunca en el repositorio.
- Respuesta esperada: HTTP 200 con `{"ok":true,"sent":n}`. Cualquier otra (401, 500 o `"ok":false`) debe disparar el aviso por correo al dueño que se configura en el mismo escenario.
- Llamarlo dos veces el mismo día no duplica correos: cada reserva queda marcada con `reminder_sent_at`.
- Respaldo manual: `pnpm reminders:send` sigue existiendo y hace lo mismo desde el Shell de Replit con el `DATABASE_URL` de producción.

El mismo escenario de Make.com encadena, después del primero, `POST https://vectorbikes.cl/api/tareas/alertas` (correo diario al taller con las órdenes atrasadas; cada llamada envía un resumen, por eso se llama una sola vez al día), `POST https://vectorbikes.cl/api/tareas/retencion` (borra las copias completas de fotos de recepción con más de 6 meses y conserva las miniaturas; repetirla no hace nada) y, como cuarto POST, `POST https://vectorbikes.cl/api/tareas/mantenciones`, con la misma cabecera. Mantenciones avisa al cliente una semana antes de la fecha sugerida en el informe, una sola vez.

## Recordatorios

La integración directa con **WhatsApp Business Cloud API de Meta** es opcional. Los correos de reserva y notificación al taller siguen siendo independientes: un fallo o la desactivación de WhatsApp no los sustituye ni los desactiva.

### Preparación de Meta

1. En Meta Business, configura/verifica el negocio y completa la configuración de WhatsApp Business Platform (Cloud API).
2. Asocia y verifica un número de teléfono de empresa. Usa el **Phone Number ID** de ese número, no el número visible, como `WHATSAPP_PHONE_NUMBER_ID`.
3. Genera un token de acceso de sistema adecuado para producción y guárdalo como secreto `WHATSAPP_ACCESS_TOKEN`. No lo pongas en el navegador, en código, ni en el repositorio.
4. En WhatsApp Manager, crea las plantillas de categoría correspondiente y espera la aprobación de Meta antes de enviar. Configura los nombres aprobados en `WHATSAPP_REMINDER_TEMPLATE` y `WHATSAPP_READY_TEMPLATE`, y el idioma disponible/aprobado en `WHATSAPP_TEMPLATE_LANGUAGE` (por defecto `es_CL`). Los parámetros del cuerpo deben ser posicionales y mantener este orden:
   - Recordatorio: `{{1}}` nombre, `{{2}}` fecha `dd/MM/yyyy`, `{{3}}` hora de Santiago `HH:mm`, `{{4}}` código de reserva.
   - Bicicleta lista: `{{1}}` nombre, `{{2}}` bicicleta, `{{3}}` código.
   - Cuando el aviso sale por una orden, `WHATSAPP_READY_TEMPLATE` recibe `[nombre, bicicleta, número de orden]` (por ejemplo, `OT-00001`). El dueño revisa el texto aprobado en Meta antes de habilitar WhatsApp para órdenes.
   - Ejemplo de recordatorio: «Hola {{1}}, te recordamos tu reserva del {{2}} a las {{3}}. Código: {{4}}».
   - Ejemplo de bicicleta lista: «Hola {{1}}, tu bicicleta {{2}} está lista para retirar. Reserva: {{3}}».
5. En los secretos del entorno donde corre la app, configura `WHATSAPP_ENABLED=true`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION` (por defecto `v23.0`) y los nombres/idioma exactos de las plantillas aprobadas. Mantén `WHATSAPP_ENABLED=false` mientras falte cualquier requisito. No agregues ninguna de estas credenciales al cliente.
6. El consentimiento para WhatsApp aplica únicamente a reservas nuevas en las que el cliente lo otorgue. No se debe asumir ni activar consentimiento para reservas anteriores.

### Cron externo de recordatorios

Un cron externo de **Make.com** debe llamar cada 15 minutos. Procesa reservas confirmadas que empiezan dentro de las próximas 24 horas y aún no recibieron WhatsApp, incluyendo reservas hechas el mismo día; usa `America/Santiago` para las fechas y horas del mensaje:

```http
POST /api/internal/whatsapp-reminders
Authorization: Bearer <CRON_SECRET>
```

Configura `CRON_SECRET` como secreto privado de al menos 32 caracteres; el mismo valor va en el encabezado de Make.com. No lo expongas en el cliente ni en logs o URL. En Make.com usa el módulo HTTP, método POST, programación cada 15 minutos en zona `America/Santiago` y un timeout de 180 segundos. El endpoint devuelve un resumen de envíos `sent`, `failed` y `skipped`. No configures un cron interno ni una Scheduled Deployment para esta tarea.

Si una llamada termina con timeout o resultado desconocido, no la reintentes a ciegas: primero verifica el resultado/estado de los envíos para evitar duplicados. Un error de respuesta no demuestra que Meta no haya aceptado el mensaje. La fila queda bloqueada en `unknown` (o `sending` si se interrumpió el proceso) y no se reenvía automáticamente. Tras dos minutos, el panel permite conciliar un envío interrumpido, pero exige confirmar que el proceso/ejecución cron terminó o fue detenido: el tiempo transcurrido por sí solo no basta. Registra la evidencia de verificación y el `wamid` si fue aceptado. Solo confirma «no aceptado» con evidencia real, nunca por un timeout; esto habilita un reintento seguro. La API de Meta no ofrece una clave de idempotencia de envío: no es posible garantizar exactamente una entrega tras una respuesta perdida sin verificar el resultado externo. `sent` significa aceptado por Meta, no necesariamente leído o entregado al dispositivo.

En el detalle de cualquier reserva confirmada, **Bicicleta lista — enviar WhatsApp** cambia el estado a `ready_for_pickup` y después intenta el aviso. Un fallo no revierte el estado; el panel muestra el resultado y permite reintentar rechazos confirmados. Puede completarse una reserva lista. Los recordatorios y avisos de bicicleta lista tienen filas únicas e independientes por reserva/tipo; los campos del correo no se reutilizan.

Antes de activar en producción, aplica `pnpm db:migrate` y ejecuta `pnpm db:check` en desarrollo: verifica tablas, columnas y la restricción del estado `ready_for_pickup`. Después publica los cambios de aplicación/esquema y confirma que el esquema requerido llegó a la base de producción mediante la propagación de esquema de Replit. No ejecutes `pnpm db:migrate` contra producción; confirma allí las columnas/tablas requeridas antes de habilitar los envíos.

`pnpm reminders:send` es un comando existente separado; no configura ni programa este envío por WhatsApp y no sustituye el endpoint ni el cron externo.

## Configuración de producción (referencia)

Registro de cómo se montó producción. Ya está hecho; sirve para rehacerlo si algo se pierde.

### 1. Publicar la Autoscale Deployment

1. Corre `pnpm gate` en el workspace y confirma que sale 0, y borra `node_modules`.
2. *Deployments → Autoscale → Publish*. Replit usa el bloque `[deployment]` de `.replit`: build `corepack pnpm@12.4.2 install --frozen-lockfile --config.minimumReleaseAge=0 && corepack pnpm@12.4.2 build` y run `HOST=0.0.0.0 PORT=4321 node dist/server/entry.mjs`.

### 2. Secretos de producción

Se cargan en los secretos de la Autoscale Deployment; ninguno va al repositorio:

- `DATABASE_URL` (la de producción)
- `PUBLIC_SITE_URL=https://vectorbikes.cl`
- `PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`
- `SESSION_SECRET`, `CANCEL_TOKEN_SECRET` (≥ 32 caracteres; genera cada una con `node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'`)
- `EMAIL_TRANSPORT=resend`, `RESEND_API_KEY`
- `EMAIL_FROM=Vector Bikes <reservas@send.vectorbikes.cl>`, `EMAIL_REPLY_TO=info@vectorbikes.cl`, `SHOP_NOTIFY_EMAIL=info@vectorbikes.cl`
- `PUBLIC_WHATSAPP_NUMBER` si existe
- Para habilitar la integración opcional de WhatsApp, configura también los secretos `WHATSAPP_ENABLED=true`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION`, `WHATSAPP_REMINDER_TEMPLATE`, `WHATSAPP_READY_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE` y `CRON_SECRET` (mínimo 32 caracteres), siguiendo *Recordatorios*. No uses valores reales en `.env.example` ni los guardes en el repositorio.

Las variables `PUBLIC_*` se hornean en el build: después de cambiarlas hay que volver a publicar.

### 3. Esquema de producción

Confirma que `pnpm db:check` sale `{"ok":true,...}` en desarrollo y que esas tablas aparecen en el panel *Database* de producción. La app nunca migra ni se corre `pnpm db:migrate` contra producción.

### 4. Cuenta admin en producción

En el shell, con el `DATABASE_URL` de producción exportado solo para ese comando:

```bash
DATABASE_URL='<url de producción>' ADMIN_EMAIL='…' ADMIN_PASSWORD='…' pnpm admin:set-password
```

Luego entra en `https://vectorbikes.cl/admin/login` y confirma que `/admin` muestra la agenda de hoy.

### 5. Dominio (cPanel de Bluehosting)

1. En Replit: *Deployments → Settings → Link a domain* → `vectorbikes.cl`.
2. En cPanel → *Zone Editor*, crea exactamente los registros **A** y **TXT `replit-verify=…`** que entrega Replit.
3. **No borres nunca el TXT `replit-verify`**: Replit lo usa para renovar el certificado SSL.
4. Comprueba que `https://vectorbikes.cl/api/health` responde `{"ok":true,"db":true}` con certificado válido.

### 6. Correo con Resend

1. En Resend, agrega el dominio `send.vectorbikes.cl`.
2. En cPanel crea exactamente los registros que muestre Resend para ese subdominio (DKIM y los CNAME `rsend.send` y `send.send`).
3. **No toques los registros MX, SPF ni autodiscover de Microsoft 365** del dominio principal: `info@vectorbikes.cl` debe seguir recibiendo correo. Compruébalo enviando un correo externo a ese buzón.
4. Haz una reserva real: el cliente debe recibir la confirmación con el `.ics` y el taller el aviso, sin caer en spam. Cancélala con el enlace y confirma que llega el aviso de cancelación.

### 7. Turnstile real

1. En Cloudflare → *Turnstile*, crea el widget para `vectorbikes.cl`.
2. Reemplaza las claves de prueba por `PUBLIC_TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` reales y vuelve a publicar.

### 8. WhatsApp

Define `PUBLIC_WHATSAPP_NUMBER` en los secretos de la Autoscale Deployment y **vuelve a publicar** (el número se hornea en el build). Si queda vacío, el botón no aparece.

### 9. Supresión de datos

Cuando alguien pida eliminar sus datos a info@vectorbikes.cl, anonimiza su reserva desde el panel *Database* de producción. La fila no se borra:

```sql
update bookings
set customer_name = '(eliminado)',
    phone_e164 = '+56900000000',
    email = 'eliminado@vectorbikes.cl',
    bike = '-',
    description = '-',
    address = case when mode = 'retiro' then '(eliminado)' else null end,
    ip_hash = null
where id = '<id>';
```

### 10. Feriados 2027

Antes de diciembre de 2026 (el panel lo advierte cuando el horizonte de 30 días llega a 2027), carga los feriados oficiales de 2027 con la skill `add-holidays`, corre `pnpm gate`, haz commit y vuelve a publicar. Nunca inventes fechas: usa solo las oficiales.

### 11. Certificaciones del taller

Se escriben en `certifications` de `src/lib/site.ts`; aparecen al pie del informe, al pie de los correos y en la sección del taller de la portada. Con la lista vacía no se muestra nada. El logo aparece en el informe público; en los correos todavía no (decisión 51).

## Operación de Llave 15

Llave 15 es una sola app para varios talleres (decisión 57). Vector Bikes es el primer taller: su página de reservas es `/vector-bikes/reservar`. Su sitio informativo vive en `web/vector-bikes/` hasta que sale a `vector-bikes-web` (`BG-DC4`).

- **Plataforma.** En `/plataforma`, el administrador de plataforma crea, suspende y reactiva talleres y ve sus conteos de uso, nunca datos de clientes. La marca se pone con `pnpm platform:admin <correo>` y se quita con `--off`.
- **Alta de un taller.** Paso a paso en `docs/nuevo-taller.md`.
- **Mi taller.** Cada dueño edita sus datos, horarios, retiro, correo de avisos y logo en `/taller/mi-taller`. El `slug` y el prefijo no cambian.
- **Corte de dominio.** `llave15.cl` para el sistema, y `vectorbikes.cl` para el sitio con redirecciones permanentes. Plan y criterios de aborto en `docs/corte-bike-garage.md`.
- **Chequeos.** `pnpm bg:check` (sin cruces de sucursal: sale 0 sano, 1 con cruce, 2 sin conexión) y `pnpm test:web` (sitio y redirecciones, dentro de `pnpm gate`).

### Criterios de la fase y sus pruebas

| Criterio (FASE-BIKE-GARAGE §14) | Prueba |
|---|---|
| 1. Con dos talleres, ninguna pantalla, tarea, correo ni página con token cruza datos | Los `*-isolation.test.ts` (BG-07, 12–16, 18–21, 23, 24, 36, 41) y `pnpm gate` |
| 2. Tablas de reserva con `branch_id` NOT NULL e índices únicos por taller | `shops-contract.test.ts` (BG-09) y `shops-unique.test.ts` (BG-10) |
| 3. Un segundo taller reserva con sus reglas en `/<slug>/reservar` | `api-by-shop.test.ts` (BG-30), `booking-page.test.ts` (BG-31) y `e2e/reservar-taller.spec.ts` (BG-33) |
| 4. La guardia falla con literales del taller en `src/` | `shop-literals.test.ts` (BG-01; línea base vacía desde BG-28) |
| 5. Llave 15 para el personal; la marca del taller para el cliente | `layouts.test.ts`, títulos (BG-27), `booking-emails-isolation.test.ts`, `token-pages-isolation.test.ts`, `report-brand-isolation.test.ts` y `llave15-*.test.ts` (BG-46–49) |
| 6. Dominio propio con su cookie y CSRF; `vectorbikes.cl` sirve el sitio nuevo | `app-url.test.ts` (BG-34), `pnpm test:web` (BG-39) y el checklist de corte |
| 7. Los enlaces enviados antes de la etapa 4 siguen funcionando | `tracking-secret.test.ts` (BG-35), `redirects.test.ts` y `check-redirects.ts` (BG-38) |
| 8. La plataforma crea un taller; su dueño entra y edita "Mi taller" | `create-shop.test.ts` (BG-42) y `my-shop.test.ts` (BG-44) |
| 9. Las tareas diarias recorren todos los talleres activos | `tasks-isolation.test.ts` (BG-36) |
| 10. `pnpm gate` en verde en cada paso | `pnpm gate` |
| 11. Un segundo taller opera un mes sin cruces | Lo confirma el dueño, con `pnpm bg:check` en 0 cada día (checklist de lanzamiento, §20.1) |
