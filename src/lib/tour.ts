// Guion del recorrido de bienvenida. Cada paso apunta a una ventana del área /taller; el layout
// muestra solo los pasos cuya ventana está en el menú del rol.
export const TOUR_HOME = "/taller";
export const TOUR_PARAM = "recorrido";

export type TourStep = { href: string; title: string; text: string };

export const TOUR_STEPS: readonly TourStep[] = [
  {
    href: TOUR_HOME,
    title: "¡Hola! Soy Quince, tu llave 15",
    text: "Soy el asistente de Llave 15 y te voy a mostrar el programa, ventana por ventana. Toca «Continuar» para avanzar u «Omitir» para partir a trabajar de inmediato.",
  },
  {
    href: TOUR_HOME,
    title: "Inicio: tu día de un vistazo",
    text: "Aquí ves las bicicletas en el taller agrupadas por estado, las atrasadas y las próximas entregas. Arriba tienes los accesos rápidos y un buscador por nombre, teléfono, RUT o número de orden.",
  },
  {
    href: TOUR_HOME,
    title: "El menú",
    text: "Con el menú llegas a todas las ventanas: está a la izquierda en el computador y en el botón «Menú» en la tablet o el teléfono. Solo aparece lo que tu rol puede usar.",
  },
  {
    href: "/taller/recepcion/nueva",
    title: "Recepción",
    text: "Cuando llega una bicicleta, parte aquí: eliges o creas al cliente y su bici, anotas el trabajo, revisas la checklist, sacas fotos y el cliente firma. Así nace la orden de trabajo.",
  },
  {
    href: "/taller/ordenes",
    title: "Órdenes de trabajo",
    text: "Cada bicicleta tiene su orden. Desde ella agregas servicios y repuestos, pides la aprobación del cliente, cambias el estado, haces el control de calidad, cobras y entregas.",
  },
  {
    href: "/taller/reservas",
    title: "Reservas",
    text: "Las horas que tus clientes toman en línea, y las que anotas tú. Puedes crear, reprogramar y convertir una reserva en recepción. La «Agenda» del menú muestra el calendario.",
  },
  {
    href: "/taller/clientes",
    title: "Clientes",
    text: "La ficha de cada cliente, con sus bicicletas y su historial. Sirve para saber qué se le hizo antes a una bici y cómo contactarlo.",
  },
  {
    href: "/taller/catalogo",
    title: "Catálogo de servicios",
    text: "Los servicios que ofreces y sus precios netos. Lo que definas aquí es lo que eliges al armar una orden y lo que el cliente ve al reservar.",
  },
  {
    href: "/taller/inventario",
    title: "Inventario",
    text: "Tus repuestos y productos, con su stock y un aviso cuando quedan pocos. El stock baja solo cuando usas un repuesto en una orden o lo vendes.",
  },
  {
    href: "/taller/ventas",
    title: "Ventas de mostrador",
    text: "Para vender un producto sin orden de trabajo: con «Nueva venta» eliges los productos, calculas el total y registras el pago.",
  },
  {
    href: "/taller/caja",
    title: "Caja",
    text: "Abre la caja al empezar el día y ciérrala al terminar. Si tienes la caja habilitada, debe estar abierta para recibir o entregar efectivo.",
  },
  {
    href: "/taller/proveedores",
    title: "Proveedores",
    text: "Los datos de quienes te venden repuestos, para elegirlos al registrar compras y productos.",
  },
  {
    href: "/taller/compras",
    title: "Compras",
    text: "Registra lo que compras y recíbelo para sumar stock. También puedes subir una foto o PDF de la factura y el programa la lee por ti; tú revisas antes de confirmar.",
  },
  {
    href: "/taller/gastos",
    title: "Gastos",
    text: "Anota los gastos del taller, como arriendo, luz o insumos, para que los números del mes estén completos.",
  },
  {
    href: "/taller/indicadores",
    title: "Indicadores",
    text: "Cuánto entró, cuánto se gastó, qué servicios se venden más y cómo va la meta del mes, para el rango de fechas que elijas.",
  },
  {
    href: "/taller/calculadora",
    title: "Calculadora de costos",
    text: "Con tus gastos del mes calcula tu costo por hora y te ayuda a poner precios con el margen que quieres.",
  },
  {
    href: "/taller/biblioteca",
    title: "Biblioteca técnica",
    text: "Componentes, procedimientos y compatibilidades para consultar mientras trabajas. En «Asistente», dentro del menú «Conocimiento», puedes hacer preguntas técnicas.",
  },
  {
    href: "/taller/usuarios",
    title: "Usuarios",
    text: "Crea las cuentas de tu equipo y elige su rol: administrador, recepción o mecánico. Cada persona nueva verá este recorrido la primera vez que entre.",
  },
  {
    href: "/taller/mi-taller",
    title: "Mi taller",
    text: "El nombre, logo, horarios, cupos y retiro de tu taller. Es lo que usa tu página de reservas y lo que ven tus clientes.",
  },
  {
    href: TOUR_HOME,
    title: "¡Listo para trabajar!",
    text: "Eso es todo. Si quieres repasarlo, toca «Ver el recorrido guiado» en Inicio. Mi consejo para partir: registra tu primera bicicleta en «Recepción».",
  },
];
