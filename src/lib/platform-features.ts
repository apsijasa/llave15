/**
 * Páginas por función del sitio comercial (`/funciones/<slug>`), en español; en inglés,
 * `platform-features-en.ts`. Mismo orden que `features` de la portada. Sin datos de ningún taller
 * (regla 14) y sin prometer nada que el sistema no haga.
 */
import { PLATFORM_FEATURES_EN } from "./platform-features-en.ts";

export type FeaturePage = {
  slug: string;
  /** Nombre corto, para los enlaces entre funciones. */
  name: string;
  title: string;
  description: string;
  heading: string;
  lead: string;
  sections: readonly { title: string; body: string }[];
};

export const PLATFORM_FEATURES: readonly FeaturePage[] = [
  {
    slug: "reservas-en-linea",
    name: "Reservas en línea",
    title: "Reservas en línea para talleres de bicicletas — Llave 15",
    description:
      "Página de reservas propia para tu taller de bicicletas: horarios, capacidad diaria, retiro a domicilio y correos al cliente.",
    heading: "Reservas en línea para tu taller de bicicletas",
    lead: "Tus clientes eligen día y hora desde el teléfono, sin llamar ni escribir, y tu agenda queda al día.",
    sections: [
      {
        title: "Tu propia página de reservas",
        body: "Cada taller tiene una página con su nombre y su logo. Enlázala desde tu sitio web, tu perfil de Instagram o un mensaje.",
      },
      {
        title: "Tus horarios y tu capacidad",
        body: "Defines los horarios de recepción y cuántas bicicletas recibes por día. Un bloque que ya está tomado no se ofrece de nuevo.",
      },
      {
        title: "Retiro a domicilio",
        body: "Si retiras bicicletas, eliges las comunas y la tarifa, y el cliente lo pide al reservar.",
      },
      {
        title: "Correos automáticos",
        body: "El cliente recibe la confirmación con un enlace para cancelar y un recordatorio el día anterior. El taller recibe el aviso de la reserva.",
      },
    ],
  },
  {
    slug: "recepcion-en-tablet",
    name: "Recepción en tablet",
    title: "Recepción de bicicletas en tablet, con fotos y firma — Llave 15",
    description:
      "Registra cliente, bicicleta, checklist de ingreso, fotos y firma desde una tablet en tu taller de bicicletas.",
    heading: "Recepción de bicicletas en tablet",
    lead: "Deja por escrito cómo llegó cada bicicleta, con el cliente presente y sin papeles.",
    sections: [
      {
        title: "Cliente y bicicleta",
        body: "Busca un cliente que ya vino o regístralo en el momento. Cada bicicleta guarda su historial de órdenes.",
      },
      {
        title: "Checklist de ingreso",
        body: "Frenos, cadena, transmisión, ruedas, neumáticos, estado general y problemas visibles: cada punto queda como OK, Revisar o Malo.",
      },
      {
        title: "Fotos y firma",
        body: "Toma las fotos con la cámara de la tablet y pide la firma del cliente en la misma pantalla.",
      },
      {
        title: "Desde una reserva",
        body: "Si el cliente reservó en línea, la recepción parte con sus datos ya cargados.",
      },
    ],
  },
  {
    slug: "ordenes-de-trabajo",
    name: "Órdenes de trabajo",
    title: "Órdenes de trabajo para talleres de bicicletas — Llave 15",
    description:
      "Órdenes de trabajo con diagnóstico, repuestos, mano de obra, aprobación del cliente por enlace y control de calidad.",
    heading: "Órdenes de trabajo para talleres de bicicletas",
    lead: "Cada trabajo tiene una orden con su estado, así el equipo sabe qué falta y quién lo está viendo.",
    sections: [
      {
        title: "Estados claros",
        body: "Creado, diagnóstico, esperando aprobación, en progreso, esperando repuestos, lista para retirar y retirada.",
      },
      {
        title: "Repuestos y mano de obra",
        body: "Agrega servicios del catálogo y repuestos del inventario a la orden, y el total se calcula solo.",
      },
      {
        title: "Aprobación por enlace",
        body: "Si aparece un trabajo adicional, el cliente lo aprueba o lo rechaza desde un enlace, y queda registrado.",
      },
      {
        title: "Control de calidad",
        body: "Antes de marcar la bicicleta como lista, se revisan frenos, cambios, ruedas, apriete, neumáticos, rodaje y limpieza.",
      },
    ],
  },
  {
    slug: "seguimiento-para-clientes",
    name: "Seguimiento para el cliente",
    title: "Seguimiento e informes para clientes de tu taller — Llave 15",
    description:
      "Tu cliente ve el estado de su bicicleta, recibe el aviso de retiro y un informe del servicio con la marca de tu taller.",
    heading: "Seguimiento de la bicicleta para tus clientes",
    lead: "Menos mensajes preguntando cómo va la bicicleta, porque el cliente puede verlo cuando quiera.",
    sections: [
      {
        title: "Estado en línea",
        body: "Un enlace muestra el estado actual, la entrega estimada y el historial de la orden. El cliente no necesita una cuenta.",
      },
      {
        title: "Aviso de retiro",
        body: "Cuando la bicicleta está lista, el cliente recibe un correo con el monto y los horarios de retiro.",
      },
      {
        title: "Informe del servicio",
        body: "El informe reúne los puntos revisados, las fotos de antes y después y la próxima mantención sugerida.",
      },
      {
        title: "Con la marca de tu taller",
        body: "Los correos y las páginas que ve tu cliente llevan el nombre de tu taller.",
      },
    ],
  },
  {
    slug: "inventario-y-caja",
    name: "Inventario, caja y ventas",
    title: "Inventario, caja y ventas para talleres de bicicletas — Llave 15",
    description:
      "Controla stock, compras, gastos, ventas de mostrador y cuadre de caja de tu taller o tienda de bicicletas.",
    heading: "Inventario y caja para tu taller de bicicletas",
    lead: "Los repuestos que usas y las ventas que haces quedan anotados en un mismo lugar.",
    sections: [
      {
        title: "Stock con movimientos",
        body: "Cada entrada, venta, uso en el taller y ajuste queda registrado.",
      },
      {
        title: "Compras y gastos",
        body: "Registra proveedores, órdenes de compra y gastos. Puedes partir una compra subiendo la factura y revisando sus líneas.",
      },
      {
        title: "Ventas de mostrador",
        body: "Vende repuestos y accesorios sin abrir una orden de trabajo, y registra el medio de pago.",
      },
      {
        title: "Cuadre de caja",
        body: "Abre y cierra la caja cada día y compara el efectivo contado con lo registrado.",
      },
    ],
  },
  {
    slug: "biblioteca-tecnica",
    name: "Biblioteca técnica",
    title: "Biblioteca técnica para mecánicos de bicicletas — Llave 15",
    description:
      "Procedimientos, compatibilidades y fichas de componentes a mano mientras trabajas en la bicicleta.",
    heading: "Biblioteca técnica para mecánicos de bicicletas",
    lead: "La información que se necesita en el banco de trabajo, dentro del mismo sistema.",
    sections: [
      {
        title: "Procedimientos",
        body: "Consulta los pasos de un trabajo mientras lo haces.",
      },
      {
        title: "Compatibilidades",
        body: "Revisa qué componentes funcionan entre sí antes de pedir un repuesto.",
      },
      {
        title: "Fichas de componentes",
        body: "Busca un componente y revisa sus datos y documentos.",
      },
      {
        title: "Desde la orden",
        body: "El mecánico abre la biblioteca desde la orden en la que está trabajando y guarda su diagnóstico.",
      },
    ],
  },
];

/** Ruta de cada función, por idioma. */
export const FEATURE_PATHS = {
  es: PLATFORM_FEATURES.map((feature) => `/funciones/${feature.slug}`),
  en: PLATFORM_FEATURES_EN.map((feature) => `/en/features/${feature.slug}`),
} as const;
