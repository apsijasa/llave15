/**
 * Textos del sitio comercial de Llave 15 en español (`llave15.cl/`, `/demo`,
 * `/aviso-de-privacidad`); en inglés, `platform-site-en.ts` (`/en`).
 * Sin datos de ningún taller (regla 14): la landing habla del producto.
 */
import { PLATFORM } from "./platform.ts";

export type SiteLang = "es" | "en";

type Block = { title: string; body: string };

export type PlatformSiteContent = {
  htmlLang: string;
  ogLocale: string;
  paths: { home: string; demo: string; privacy: string };
  /** Idioma de estos textos en el menú desplegable: sigla, nombre, bandera y título del menú. */
  language: { code: string; name: string; flag: string; menuLabel: string };
  title: string;
  description: string;
  descriptor: string;
  /** `h1` de la portada: lo que la gente busca en Google. */
  heading: string;
  tagline: string;
  lead: string;
  nav: readonly { href: string; label: string }[];
  chrome: {
    skip: string;
    navLabel: string;
    footerLabel: string;
    login: string;
    requestDemo: string;
    privacyLink: string;
  };
  sample: {
    label: string;
    kind: string;
    status: string;
    rows: readonly { term: string; value: string }[];
    flowLabel: string;
    flow: readonly { status: string; label: string }[];
    note: string;
  };
  sections: {
    features: { eyebrow: string; title: string; lead: string };
    steps: { eyebrow: string; title: string };
    audiences: { eyebrow: string; title: string };
    faq: { eyebrow: string; title: string };
    final: { eyebrow: string; title: string; lead: string };
  };
  features: readonly Block[];
  steps: readonly Block[];
  audiences: readonly Block[];
  faq: readonly { q: string; a: string }[];
  demo: {
    title: string;
    description: string;
    eyebrow: string;
    heading: string;
    lead: string;
    sent: string;
    errors: { validation_error: string; turnstile_failed: string; rate_limited: string };
    fieldErrors: Record<string, string>;
    labels: {
      nombre: string;
      taller: string;
      correo: string;
      telefono: string;
      ciudad: string;
      mecanicos: string;
      mensaje: string;
    };
    preferNot: string;
    mechanics: { "1": string; "2-3": string; "4+": string };
    consentBefore: string;
    consentLink: string;
    submit: string;
  };
  privacy: { title: string; description: string };
};

export const PLATFORM_SITE: PlatformSiteContent = {
  htmlLang: "es-CL",
  ogLocale: "es_CL",
  paths: { home: "/", demo: "/demo", privacy: "/aviso-de-privacidad" },
  language: { code: "ESP", name: "Español", flag: "/brand/flag-es.svg", menuLabel: "Idioma" },
  title: "Software para talleres de bicicletas en Chile — Llave 15",
  description:
    "Software de gestión para talleres de bicicletas en Chile: reservas en línea, recepción en tablet, órdenes de trabajo, inventario y caja.",
  descriptor: PLATFORM.descriptor,
  heading: "Software para talleres de bicicletas en Chile",
  tagline: "Cada bicicleta, del ingreso a la entrega.",
  lead: "Llave 15 reúne agenda, órdenes, fichas de bicicletas e inventario para que tu taller sepa qué está pasando con cada trabajo y qué acción corresponde.",
  nav: [
    { href: "/#funciones", label: "Funciones" },
    { href: "/#como-funciona", label: "Cómo funciona" },
    { href: "/#preguntas", label: "Preguntas" },
  ],
  chrome: {
    skip: "Saltar al contenido",
    navLabel: "Principal",
    footerLabel: "Pie",
    login: "Ingresar",
    requestDemo: "Solicitar demo",
    privacyLink: "Aviso de privacidad",
  },
  sample: {
    label: "Ejemplo de una orden de trabajo",
    kind: "Mantención general · Ruta",
    status: "Lista para retirar",
    rows: [
      { term: "Cliente", value: "Javiera M." },
      { term: "Ingreso", value: "Lunes 10:00 · Recepción en tablet" },
      { term: "Adicional", value: "Cadena nueva · Aprobado por enlace" },
      { term: "Total", value: "$64.900" },
    ],
    flowLabel: "Recorrido de la orden",
    flow: [
      { status: "creado", label: "Creado" },
      { status: "en_progreso", label: "En progreso" },
      { status: "esperando_aprobacion", label: "Esperando aprobación" },
      { status: "lista_para_retirar", label: "Lista para retirar" },
    ],
    note: "Datos de ejemplo.",
  },
  sections: {
    features: {
      eyebrow: "Funciones",
      title: "Todo el taller en un solo lugar",
      lead: "Desde que el cliente reserva hasta que retira su bicicleta.",
    },
    steps: { eyebrow: "Cómo funciona", title: "Tu taller funcionando en tres pasos" },
    audiences: { eyebrow: "Para quién", title: "Cada persona ve lo que necesita" },
    faq: { eyebrow: "Preguntas", title: "Preguntas frecuentes" },
    final: {
      eyebrow: "Demo",
      title: "Conoce Llave 15 con tu propio taller en mente",
      lead: "Te mostramos el sistema y te contamos los planes.",
    },
  },
  features: [
    {
      title: "Reservas en línea",
      body: "Cada taller tiene su página de reservas con sus horarios, su capacidad diaria y retiro a domicilio. El botón se enlaza desde tu sitio o tu Instagram.",
    },
    {
      title: "Recepción en tablet",
      body: "Cliente, bicicleta, checklist de ingreso, fotos y firma en la misma pantalla, pensada para usarse en el banco de trabajo.",
    },
    {
      title: "Órdenes y aprobación",
      body: "Diagnóstico, repuestos y mano de obra en la orden. Si aparece un trabajo adicional, el cliente lo aprueba desde un enlace.",
    },
    {
      title: "Seguimiento para el cliente",
      body: "Tu cliente ve el estado de su bicicleta, recibe el aviso de retiro y un informe del servicio con la marca de tu taller.",
    },
    {
      title: "Inventario, caja y mostrador",
      body: "Stock con movimientos, compras a proveedores, gastos, ventas de mostrador y cuadre de caja diario.",
    },
    {
      title: "Biblioteca técnica",
      body: "Procedimientos, compatibilidades y fichas de componentes para consultar mientras trabajas en la bicicleta.",
    },
  ],
  steps: [
    {
      title: "Solicitas una demo",
      body: "Nos cuentas cómo trabaja tu taller y te mostramos el sistema con datos de ejemplo.",
    },
    {
      title: "Configuramos tu taller",
      body: "Cargamos tu perfil, horarios y el catálogo base de servicios, y creamos los usuarios de tu equipo.",
    },
    {
      title: "Empiezas a recibir bicicletas",
      body: "Tu equipo registra la primera recepción y tus clientes ya pueden reservar en línea.",
    },
  ],
  audiences: [
    {
      title: "Dueño o administrador",
      body: "Ve la carga del taller, los montos, la caja y los indicadores sin perseguir a nadie.",
    },
    {
      title: "Mecánico",
      body: "Abre su orden, marca el avance y consulta la biblioteca sin ver datos que no necesita.",
    },
    {
      title: "Cliente del taller",
      body: "Reserva, aprueba presupuestos y sabe cuándo retirar su bicicleta, todo desde el teléfono.",
    },
  ],
  faq: [
    {
      q: "¿Hay que instalar algo?",
      a: "No. Llave 15 funciona en el navegador del computador, la tablet o el teléfono.",
    },
    {
      q: "¿Funciona en tablet?",
      a: "Sí. La recepción, el control de calidad, la venta de mostrador y la caja están diseñadas primero para tablet.",
    },
    {
      q: "¿Quién ve los datos de mis clientes?",
      a: "Solo el personal de tu taller. Cada taller tiene sus datos separados y nadie de otro taller puede verlos.",
    },
    {
      q: "¿Cuánto cuesta?",
      a: "Solicita una demo y te contamos los planes según el tamaño de tu taller.",
    },
    {
      q: "¿Sirve con mi sitio web actual?",
      a: "Sí. Tu sitio sigue igual y el botón «Reservar» lleva a la página de reservas de tu taller en Llave 15.",
    },
  ],
  demo: {
    title: "Solicitar una demo — Llave 15",
    description: "Cuéntanos de tu taller y coordinamos una demo de Llave 15.",
    eyebrow: "Demo",
    heading: "Solicita una demo",
    lead: "Déjanos tus datos y te contactamos para mostrarte Llave 15 y contarte los planes.",
    sent: "Recibimos tu solicitud. Te escribimos en los próximos días hábiles.",
    errors: {
      validation_error: "Revisa los campos marcados.",
      turnstile_failed: "No pudimos verificar que eres una persona. Vuelve a intentar.",
      rate_limited: "Recibimos varias solicitudes desde tu conexión. Intenta de nuevo en una hora.",
    },
    fieldErrors: {
      nombre: "Escribe tu nombre.",
      taller: "Escribe el nombre de tu taller.",
      correo: "Escribe un correo válido.",
      telefono: "Escribe un teléfono válido, por ejemplo +56 9 1234 5678.",
      ciudad: "Escribe la ciudad o comuna.",
      mecanicos: "Elige una opción de la lista.",
      mensaje: "El mensaje puede tener hasta 1.000 caracteres.",
      consentimiento: "Debes aceptar el aviso de privacidad para enviar la solicitud.",
    },
    labels: {
      nombre: "Tu nombre",
      taller: "Nombre del taller",
      correo: "Correo",
      telefono: "Teléfono o WhatsApp",
      ciudad: "Ciudad o comuna",
      mecanicos: "Mecánicos en el taller (opcional)",
      mensaje: "¿Algo que quieras contarnos? (opcional)",
    },
    preferNot: "Prefiero no decir",
    mechanics: { "1": "1 mecánico", "2-3": "2 a 3 mecánicos", "4+": "4 o más" },
    consentBefore: "Acepto que Llave 15 use estos datos para contactarme sobre la demo, según el",
    consentLink: "aviso de privacidad",
    submit: "Enviar solicitud",
  },
  privacy: {
    title: "Aviso de privacidad — Llave 15",
    description: "Cómo trata Llave 15 los datos del formulario de solicitud de demo.",
  },
};
