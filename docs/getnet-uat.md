# SmartPOS Getnet en Llave15

Primera etapa para el ambiente de pruebas UAT. El cliente apunta únicamente al dominio UAT de Getnet. El comando se ejecuta desde la raíz del proyecto con Node 24. No modifica órdenes, pagos, inventario ni caja. El registro manual sigue disponible.

## Verificar sin credenciales

```sh
pnpm test tests/unit/getnet-uat.test.ts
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

Validar los campos reales del simulador, en especial la representación del terminal y del ticket. Registrar en PostgreSQL cada intento por taller, sucursal, terminal y venta antes de enviar. Revalidar permisos y saldo, y aplicar una aprobación una sola vez en la transacción de pago de Llave15. Mantener las pruebas aisladas de la caja real. Completar el proceso de certificación y probar en tablet y SmartPOS antes de habilitar producción.

Referencias de Getnet en el [manual C2C v1.20](https://drive.google.com/file/d/1TSQh2l5jlFOMzKtJdaFxHS84RZpKhPEu/view), secciones 10.2, 10.3, 10.5, 10.6 y 10.18, y la [colección Postman UAT](https://drive.google.com/file/d/1rX0tSYtWyhdm8DSGop-mKYfZnIAof_J3/view).

## Pruebas desde la pantalla de caja

Con un usuario de recepción, administración o dueño, abrir **Caja → Probar SmartPOS**. Sin configuración adicional se usa una simulación local, sin llamadas de red al proveedor. Ingresar un monto en pesos y elegir una respuesta. Para ensayar una demora, elegir «Pendiente y luego aprobada», pulsar «Simular cobro» y después «Consultar resultado». La referencia se conserva al recargar la página de resultado.

También se puede abrir la prueba en otra pestaña desde una orden editable con saldo pendiente o desde **Nueva venta → POS → Getnet → Calcular total**. Se copia únicamente el monto mostrado. Si se cambian productos o cantidades, volver a calcular antes de abrir la prueba. El monto de ensayo es editable y nunca se aplica a la orden. Los botones de registro manual continúan registrando movimientos reales.

### Activar el ambiente remoto de pruebas

Además de las cinco variables anteriores, configurar GETNET_UAT_WEB_BRANCH_ID con el UUID interno de la sucursal de Llave15 autorizada. Es distinto del número de sucursal de Getnet. Reiniciar el servidor y verificar el rótulo «Ambiente de pruebas de Getnet (UAT)». Las otras sucursales mantienen la simulación local. Si faltan credenciales en la sucursal habilitada, el envío queda bloqueado. Para volver a la simulación, retirar la variable de activación y reiniciar.

El servidor identifica al vendedor de prueba con el código 1. Las referencias firmadas duran 24 horas y se validan por usuario, sucursal, modo y terminal. Conservar la página del resultado pendiente. La consulta requiere el mismo directorio .getnet-uat. Usar una sola instancia de pruebas con almacenamiento persistente. No habilitar esta herramienta para procesar cobros de producción.
