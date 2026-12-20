# SmartPOS Getnet en Llave15

Primera etapa para el ambiente de pruebas UAT. El cliente apunta únicamente al dominio UAT de Getnet. El comando se ejecuta desde la raíz del proyecto con Node 24. No modifica órdenes, pagos, inventario ni caja. El registro manual sigue disponible.

## Verificar sin credenciales

```sh
pnpm test getnet --maxWorkers=1
```

Las pruebas usan respuestas locales. Cubren conexión, aprobación, rechazo, operación pendiente, datos inconsistentes, concurrencia y pérdida de respuesta.

## Ensayo con Getnet

Configurar los secretos del servidor en el entorno local o en un archivo .env excluido de Git. Usar exclusivamente las credenciales C2C de pruebas. El sitio de Links de Pagos pertenece a otro servicio.

| Variable | Dato de Getnet |
| --- | --- |
| GETNET_UAT_CLIENT_ID | clientId |
| GETNET_UAT_CLIENT_SECRET | clientSecret |
| GETNET_UAT_TERMINAL | idTerminal del simulador |
| GETNET_UAT_BRANCH | idSucursal del simulador |
| GETNET_UAT_SERIAL | serialNumber del simulador |

Ejecutar primero la conexión. Continuar solo si devuelve connected=true. Elegir un ticket alfanumérico único de hasta 24 caracteres, un monto entero en CLP y un código de vendedor de 1 a 9999. El ejemplo usa el vendedor 1.

```sh
node --env-file-if-exists=.env scripts/getnet-uat.ts conexion
node --env-file-if-exists=.env scripts/getnet-uat.ts venta DEMO001 5200 1
node --env-file-if-exists=.env scripts/getnet-uat.ts consulta DEMO001 5200 1
```

La venta solicita el comando 100 sin impresión, con el tipo predeterminado de la colección UAT. La consulta usa el customId derivado de sucursal, terminal y ticket. Se omite el webhook para evitar enviar datos a servicios externos.

| Resultado | Interpretación |
| --- | --- |
| approved | Aprobación de prueba con coincidencia de monto, ticket y terminal, código cero, autorización y número de operación. |
| declined | Respuesta de venta coincidente con código de rechazo. |
| pending | Falta la respuesta final. Volver a consultar. |
| unknown o error de red | Resultado sin confirmar. Consultar con los mismos argumentos y revisar en Getnet si persiste. |

El comando reserva cada ticket en .getnet-uat antes del envío. Conservar este directorio privado y usar la misma instalación para recuperar intentos. Ante un corte, evitar crear un ticket nuevo para la misma operación. El bloqueo local no cubre otros equipos ni despliegues.

## Antes de conectar la caja

Validar los campos reales del simulador, en especial la representación del terminal y del ticket. Antes de procesar pagos reales, vincular cada intento a una orden o venta validada en el servidor. La referencia actual identifica una prueba independiente. Dos pruebas distintas con el mismo importe tienen referencias diferentes. Revalidar permisos y saldo, y aplicar una aprobación una sola vez en la transacción de pago de Llave15. Mantener las pruebas aisladas de la caja real. Completar el proceso de certificación y probar en tablet y SmartPOS antes de habilitar producción.

Referencias de Getnet en el [manual C2C v1.20](https://drive.google.com/file/d/1TSQh2l5jlFOMzKtJdaFxHS84RZpKhPEu/view), secciones 10.2, 10.3, 10.5, 10.6 y 10.18, y la [colección Postman UAT](https://drive.google.com/file/d/1rX0tSYtWyhdm8DSGop-mKYfZnIAof_J3/view).

## Pruebas desde la pantalla de caja

Con un usuario de recepción, administración o dueño, abrir **Caja → Probar SmartPOS**. Sin configuración adicional se usa una simulación local, sin llamadas de red al proveedor. Ingresar un monto en pesos y elegir una respuesta. Para ensayar una demora, elegir «Pendiente y luego aprobada», pulsar «Simular cobro» y después «Consultar resultado». La referencia se conserva al recargar la página de resultado.

También se puede abrir la prueba en otra pestaña desde una orden editable con saldo pendiente o desde **Nueva venta → POS → Getnet → Calcular total**. Se copia únicamente el monto mostrado. Si se cambian productos o cantidades, volver a calcular antes de abrir la prueba. El monto de ensayo es editable y nunca se aplica a la orden. Los botones de registro manual continúan registrando movimientos reales.

### Activar el ambiente remoto de pruebas

Además de las cinco variables anteriores, configurar GETNET_UAT_WEB_BRANCH_ID con el UUID interno de la sucursal de Llave15 autorizada. Es distinto del número de sucursal de Getnet. Reiniciar el servidor y verificar el rótulo «Ambiente de pruebas de Getnet (UAT)». Las otras sucursales mantienen la simulación local. Si faltan credenciales en la sucursal habilitada, el envío queda bloqueado.

El servidor identifica al vendedor de prueba con el código 1. Para volver a la simulación local, retirar la variable de activación y reiniciar. Mantener esta herramienta fuera del procesamiento de cobros de producción.

## Comprobar el equipo y recuperar una prueba

Aplicar la migración 0055 en la base de desarrollo con `pnpm db:migrate` y verificar el esquema con `pnpm db:check` antes de abrir la pantalla. La caja usa PostgreSQL para la simulación y UAT. El directorio local de intentos solo se usa en el comando de consola.

1. Abrir **Caja → Probar SmartPOS**. El botón **Verificar simulador** comprueba el flujo local sin acceder a Getnet. En UAT aparece **Verificar conexión del SmartPOS** y se comprueban autenticación, equipo asociado y conectividad, sin emitir una venta.
2. Para probar el historial, simular una respuesta pendiente, cerrar la pantalla y volver a abrirla con el mismo usuario y sucursal. En **Mis pruebas recientes** abrir la referencia y pulsar **Consultar resultado**. El historial muestra hasta diez pruebas, con acceso limitado al usuario, sucursal, ambiente y terminal originales. El plazo de acceso es de 24 horas desde la apertura del formulario. El vencimiento no borra el registro.
3. Si se interrumpe un envío, consultar el estado del mismo intento. Si continúa sin confirmar, revisar con Getnet antes de iniciar una prueba nueva. Un cambio de terminal o de cuenta UAT oculta las referencias anteriores.

Cada prueba reserva su referencia antes del envío. Repetir la misma solicitud recupera el estado existente. El historial guarda monto, estado, referencia, fechas, identificadores internos y una huella del equipo. No almacena datos de tarjeta, ni contraseñas, ni respuestas completas del proveedor. Los ensayos no generan abonos, ventas ni movimientos de stock o caja.
