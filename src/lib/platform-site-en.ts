/** Textos del sitio comercial de Llave 15 en inglés (`/en`). Mismo contenido que el español. */
import type { PlatformSiteContent } from "./platform-site.ts";

export const PLATFORM_SITE_EN: PlatformSiteContent = {
  htmlLang: "en",
  ogLocale: "en_US",
  paths: { home: "/en", demo: "/en/demo", privacy: "/en/privacy-notice" },
  language: { code: "ENG", name: "English", flag: "/brand/flag-en.svg", menuLabel: "Language" },
  title: "Bike shop management software — Llave 15",
  description:
    "Online booking, tablet check-in, work orders, customer approval, inventory and cash register for bike shops.",
  descriptor: "Management software for bike shops",
  heading: "Bike shop management software, made in Chile",
  tagline: "Every bike, from drop-off to pickup.",
  lead: "Llave 15 brings together your schedule, work orders, bike records and inventory, so your shop knows where every job stands and what needs to happen next.",
  nav: [
    { href: "/en#features", label: "Features" },
    { href: "/en#how-it-works", label: "How it works" },
    { href: "/en#faq", label: "FAQ" },
  ],
  chrome: {
    skip: "Skip to content",
    navLabel: "Main",
    footerLabel: "Footer",
    login: "Log in",
    requestDemo: "Request a demo",
    privacyLink: "Privacy notice",
  },
  sample: {
    label: "Sample work order",
    kind: "General service · Road",
    status: "Ready for pickup",
    rows: [
      { term: "Customer", value: "Javiera M." },
      { term: "Drop-off", value: "Monday 10:00 · Checked in on tablet" },
      { term: "Extra work", value: "New chain · Approved by link" },
      { term: "Total", value: "CLP 64,900" },
    ],
    flowLabel: "Work order stages",
    flow: [
      { status: "creado", label: "Created" },
      { status: "en_progreso", label: "In progress" },
      { status: "esperando_aprobacion", label: "Awaiting approval" },
      { status: "lista_para_retirar", label: "Ready for pickup" },
    ],
    note: "Sample data.",
  },
  sections: {
    features: {
      eyebrow: "Features",
      title: "Your whole shop in one place",
      lead: "From the moment a customer books until they pick up their bike.",
    },
    steps: { eyebrow: "How it works", title: "Your shop up and running in three steps" },
    audiences: { eyebrow: "Who it's for", title: "Everyone sees what they need" },
    faq: { eyebrow: "FAQ", title: "Frequently asked questions" },
    final: {
      eyebrow: "Demo",
      title: "See Llave 15 with your own shop in mind",
      lead: "We'll walk you through the system and tell you about our plans.",
    },
  },
  features: [
    {
      title: "Online booking",
      body: "Each shop gets its own booking page with its opening hours, daily capacity and home pickup. Link the button from your website or your Instagram.",
    },
    {
      title: "Tablet check-in",
      body: "Customer, bike, intake checklist, photos and signature on a single screen, designed to be used at the workbench.",
    },
    {
      title: "Work orders and approval",
      body: "Diagnosis, parts and labor on the work order. If extra work comes up, the customer approves it from a link.",
    },
    {
      title: "Tracking for your customer",
      body: "Your customer can check their bike's status, gets a pickup notice and receives a service report with your shop's brand.",
    },
    {
      title: "Inventory, cash and counter sales",
      body: "Stock with movement history, supplier purchases, expenses, counter sales and daily cash reconciliation.",
    },
    {
      title: "Technical library",
      body: "Procedures, compatibility notes and component sheets to check while you work on the bike.",
    },
  ],
  steps: [
    {
      title: "Request a demo",
      body: "Tell us how your shop works and we'll show you the system with sample data.",
    },
    {
      title: "We set up your shop",
      body: "We load your profile, opening hours and a starter service catalog, and create your team's accounts.",
    },
    {
      title: "Start taking in bikes",
      body: "Your team checks in the first bike, and your customers can start booking online.",
    },
  ],
  audiences: [
    {
      title: "Owner or manager",
      body: "See the workload, amounts, cash and key figures without chasing anyone.",
    },
    {
      title: "Mechanic",
      body: "Open your work order, log progress and check the library without seeing data you don't need.",
    },
    {
      title: "Shop customer",
      body: "Book, approve estimates and know when to pick up the bike, all from a phone.",
    },
  ],
  faq: [
    {
      q: "Do I need to install anything?",
      a: "No. Llave 15 runs in the browser on a computer, tablet or phone.",
    },
    {
      q: "Does it work on a tablet?",
      a: "Yes. Check-in, quality control, counter sales and the cash register are designed for tablets first.",
    },
    {
      q: "Who can see my customers' data?",
      a: "Only your shop's staff. Each shop's data is kept separate, and no one from another shop can see it.",
    },
    {
      q: "What language is the system in?",
      a: "The application itself is currently in Spanish.",
    },
    {
      q: "How much does it cost?",
      a: "Request a demo and we'll tell you about the plans for your shop's size.",
    },
    {
      q: "Does it work with my current website?",
      a: "Yes. Your website stays as it is, and its booking button takes customers to your shop's booking page on Llave 15.",
    },
  ],
  demo: {
    title: "Request a demo — Llave 15",
    description: "Tell us about your shop and we'll set up a Llave 15 demo.",
    eyebrow: "Demo",
    heading: "Request a demo",
    lead: "Leave us your details and we'll get in touch to show you Llave 15 and tell you about our plans.",
    sent: "We received your request. We'll write to you in the next few business days.",
    errors: {
      validation_error: "Please check the highlighted fields.",
      turnstile_failed: "We couldn't verify that you're a person. Please try again.",
      rate_limited:
        "We received several requests from your connection. Please try again in an hour.",
    },
    fieldErrors: {
      nombre: "Enter your name.",
      taller: "Enter your shop's name.",
      correo: "Enter a valid email address.",
      telefono: "Enter a valid phone number, for example +1 555 123 4567.",
      ciudad: "Enter your city.",
      mecanicos: "Choose an option from the list.",
      mensaje: "The message can be up to 1,000 characters.",
      consentimiento: "You need to accept the privacy notice to send the request.",
    },
    labels: {
      nombre: "Your name",
      taller: "Shop name",
      correo: "Email",
      telefono: "Phone or WhatsApp",
      ciudad: "City",
      mecanicos: "Mechanics in your shop (optional)",
      mensaje: "Anything you'd like to tell us? (optional)",
    },
    preferNot: "Prefer not to say",
    mechanics: { "1": "1 mechanic", "2-3": "2 to 3 mechanics", "4+": "4 or more" },
    consentBefore:
      "I agree that Llave 15 may use these details to contact me about the demo, as described in the",
    consentLink: "privacy notice",
    submit: "Send request",
  },
  privacy: {
    title: "Privacy notice — Llave 15",
    description: "How Llave 15 handles the data from the demo request form.",
  },
};
