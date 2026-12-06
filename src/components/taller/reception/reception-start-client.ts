/**
 * Mejora progresiva del paso 1 de la recepción (BG-D61). No es isla: sin JavaScript la página
 * funciona con formularios GET/POST. Solo importa `src/lib/**`.
 */
import { normalizeMobile } from "../../../lib/phone.ts";
import { formatRut, normalizeRut } from "../../../lib/rut.ts";

type Control = HTMLInputElement | HTMLTextAreaElement;
type Hit = {
  id: string;
  name: string;
  phone: string;
  bikes: { brand: string; model: string }[];
};

const REQUIRED: Record<string, string> = {
  name: "Ingresa el nombre del cliente.",
  phoneE164: "Ingresa el teléfono del cliente.",
  brand: "Ingresa la marca.",
  model: "Ingresa el modelo.",
  requestedService: "Ingresa el servicio solicitado.",
};
const MESSAGES = {
  nameShort: "El nombre debe tener al menos 2 caracteres.",
  phone: "Ingresa un celular chileno, por ejemplo +56 9 1234 5678.",
  rut: "Revisa el RUT: el dígito verificador no coincide.",
  email: "Ingresa un correo válido, por ejemplo nombre@correo.cl.",
  year: "Ingresa un año entero entre 1980 y 2100.",
  integer: "Ingresa un kilometraje en números enteros.",
  bikeType: "Selecciona el tipo de bicicleta.",
  bikeId: "Elige la bicicleta o marca «Otra bicicleta».",
  customer: "Busca y elige al cliente, o marca «Cliente nuevo».",
};
const ICON =
  '<svg class="field-error-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.5"></circle><path d="M8 4.5v4.5M8 11v.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"></path></svg>';
const CANCEL_PROMPT = "¿Salir sin guardar? Se pierden los datos escritos.";
const SEARCH_DELAY_MS = 250;
const SEARCH_MIN = 3;

/** Mensaje de error del campo según sus `data-rules`, o "" si está bien. */
export function fieldMessage(id: string, rawValue: string, rules: string[]): string {
  const value = rawValue.trim();
  if (rules.includes("required") && !value) return REQUIRED[id] ?? "Completa este campo.";
  if (!value) return "";
  if (rules.includes("name") && value.length < 2) return MESSAGES.nameShort;
  if (rules.includes("phone") && !normalizeMobile(value)) return MESSAGES.phone;
  if (rules.includes("rut") && !normalizeRut(value)) return MESSAGES.rut;
  if (rules.includes("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return MESSAGES.email;
  const year = Number(value);
  if (rules.includes("year") && !(/^\d{4}$/.test(value) && year >= 1980 && year <= 2100))
    return MESSAGES.year;
  if (rules.includes("integer") && !/^\d{1,10}$/.test(value)) return MESSAGES.integer;
  return "";
}

function isShown(element: Element): boolean {
  return element.closest("[hidden]") === null;
}

function rulesOf(control: Element): string[] {
  return (control.getAttribute("data-rules") ?? "").split(/\s+/).filter(Boolean);
}

function errorNode(id: string, message: string): HTMLParagraphElement {
  const node = document.createElement("p");
  node.className = "field-error";
  node.id = id;
  node.innerHTML = ICON;
  const text = document.createElement("span");
  text.textContent = message;
  node.append(text);
  return node;
}

/** Muestra u oculta el error bajo `container` y enlaza `controls` con `aria-describedby`. */
function showError(container: Element, controls: Element[], errorId: string, message: string) {
  document.getElementById(errorId)?.remove();
  if (message) container.append(errorNode(errorId, message));
  for (const control of controls) {
    const base = (control.getAttribute("data-help-ids") ?? "").split(/\s+/).filter(Boolean);
    const ids = message ? [...base, errorId] : base;
    if (message) control.setAttribute("aria-invalid", "true");
    else control.removeAttribute("aria-invalid");
    if (ids.length) control.setAttribute("aria-describedby", ids.join(" "));
    else control.removeAttribute("aria-describedby");
  }
  if (message) container.closest("details")?.setAttribute("open", "");
}

function validateControl(control: Control): boolean {
  if (!isShown(control)) return true;
  const message = fieldMessage(control.id, control.value, rulesOf(control));
  const container = control.closest(".field") ?? control.parentElement;
  if (container) showError(container, [control], `${control.id}-error`, message);
  return !message;
}

function radioGroup(
  name: string,
): { fieldset: HTMLFieldSetElement; radios: HTMLInputElement[] } | null {
  const radios = [
    ...document.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`),
  ];
  const fieldset = radios[0]?.closest("fieldset");
  return fieldset && isShown(fieldset) ? { fieldset, radios } : null;
}

function validateRadios(name: "bikeType" | "bikeId"): HTMLInputElement | null {
  const group = radioGroup(name);
  if (!group) return null;
  const ok = group.radios.some((radio) => radio.checked);
  showError(group.fieldset, group.radios, `${name}-error`, ok ? "" : MESSAGES[name]);
  return ok ? null : (group.radios[0] ?? null);
}

/** Con «Ya es cliente» a la vista y nadie elegido, el error va en el buscador. */
function validateCustomer(form: HTMLFormElement): HTMLInputElement | null {
  const chosen = form.elements.namedItem("customerId");
  const search = document.querySelector<HTMLInputElement>("#customer-search");
  if (!search || !(chosen instanceof HTMLInputElement) || chosen.value) return null;
  const message = isShown(search) ? MESSAGES.customer : "";
  const container = search.closest(".field");
  if (container) showError(container, [search], "customer-search-error", message);
  return message ? search : null;
}

/** Revisa todo lo visible en orden y devuelve el primer control con error. */
export function validateForm(form: HTMLFormElement): HTMLElement | null {
  let first: HTMLElement | null = validateCustomer(form);
  const seen = new Set<string>();
  for (const element of form.elements) {
    if (element instanceof HTMLInputElement && element.type === "radio") {
      if (seen.has(element.name)) continue;
      seen.add(element.name);
      const name = element.name === "bikeId" ? "bikeId" : "bikeType";
      first ??= validateRadios(name);
    } else if (
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
      element.hasAttribute("data-rules") &&
      !validateControl(element)
    ) {
      first ??= element;
    }
  }
  return first;
}

function setMode(mode: string, focus: boolean) {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-mode-form] button[name='modo']",
  ))
    button.setAttribute("aria-pressed", String(button.value === mode));
  for (const panel of document.querySelectorAll<HTMLElement>("[data-mode-panel]"))
    panel.hidden = panel.dataset.modePanel !== mode;
  for (const control of document.querySelectorAll<Control>(
    "[data-mode-panel='nuevo'] [data-rules~='required']",
  ))
    control.required = mode === "nuevo";
  const url = new URL(window.location.href);
  url.searchParams.set("modo", mode);
  window.history.replaceState(null, "", url);
  if (focus)
    document.querySelector<HTMLElement>(mode === "nuevo" ? "#name" : "#customer-search")?.focus();
}

function setupModes() {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-mode-form] button[name='modo']",
  ))
    button.addEventListener("click", (event) => {
      event.preventDefault();
      setMode(button.value, true);
    });
}

function hitHref(path: string, booking: string, id: string): string {
  return `${path}?cliente=${encodeURIComponent(id)}${booking ? `&reserva=${encodeURIComponent(booking)}` : ""}`;
}

function hitItem(hit: Hit, href: string): HTMLLIElement {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = href;
  link.textContent = hit.name;
  const meta = document.createElement("span");
  meta.className = "reception-result-meta";
  const bikes = hit.bikes.map((bike) => `${bike.brand} ${bike.model}`).join(", ");
  meta.textContent = bikes ? `${hit.phone} · ${bikes}` : hit.phone;
  item.append(link, meta);
  return item;
}

function countText(count: number): string {
  if (count === 0) return "No encontramos a ese cliente.";
  return count === 1 ? "1 cliente encontrado." : `${count} clientes encontrados.`;
}

function setupSearch() {
  const form = document.querySelector<HTMLFormElement>("[data-search-form]");
  const input = form?.querySelector<HTMLInputElement>("#customer-search");
  const list = form?.querySelector<HTMLUListElement>("[data-search-results]");
  const status = form?.querySelector<HTMLElement>("[data-search-status]");
  const empty = form?.querySelector<HTMLElement>("[data-search-empty]");
  const register = form?.querySelector<HTMLAnchorElement>("[data-register]");
  if (!form || !input || !list || !status || !empty || !register) return;
  const path = form.dataset.path ?? window.location.pathname;
  const booking = form.dataset.booking ?? "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | null = null;
  const show = (hits: Hit[] | null, q: string) => {
    list.replaceChildren(
      ...(hits ?? []).map((hit) => hitItem(hit, hitHref(path, booking, hit.id))),
    );
    list.hidden = !hits?.length;
    empty.hidden = hits === null || hits.length > 0;
    status.textContent = hits === null ? "" : countText(hits.length);
    const params = new URLSearchParams(booking ? { reserva: booking } : {});
    params.set("modo", "nuevo");
    params.set("desde", q);
    register.href = `${path}?${params.toString().replace(/\+/g, "%20")}`;
  };
  const run = async (q: string) => {
    controller?.abort();
    controller = null;
    if (q.length < SEARCH_MIN) return show(null, q);
    const current = new AbortController();
    controller = current;
    try {
      const response = await fetch(`/taller/recepcion/clientes?q=${encodeURIComponent(q)}`, {
        signal: current.signal,
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { customers: Hit[] };
      show(body.customers, q);
    } catch {
      if (current.signal.aborted) return;
      status.textContent = "No se pudo buscar. Usa el botón «Buscar».";
    }
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(input.value.trim()), SEARCH_DELAY_MS);
  });
}

function setupBikeChoice() {
  const choice = document.querySelector<HTMLFieldSetElement>("[data-bike-choice]");
  const newBike = document.querySelector<HTMLElement>("[data-new-bike]");
  if (!choice || !newBike) return;
  const sync = () => {
    const checked = choice.querySelector<HTMLInputElement>("input[name='bikeId']:checked");
    newBike.hidden = checked?.value !== "nueva";
  };
  choice.addEventListener("change", sync);
  sync();
}

function isDirty(form: HTMLFormElement): boolean {
  return [...form.elements].some((element) => {
    if (element instanceof HTMLInputElement) {
      if (element.type === "hidden") return false;
      if (element.type === "radio" || element.type === "checkbox")
        return element.checked !== element.defaultChecked;
      return element.value !== element.defaultValue;
    }
    return element instanceof HTMLTextAreaElement && element.value !== element.defaultValue;
  });
}

function setupValidation(form: HTMLFormElement) {
  form.noValidate = true;
  document.addEventListener("focusout", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (target.id === "rut") {
      const rut = normalizeRut(target.value);
      if (rut) target.value = formatRut(rut);
    }
    if (target.hasAttribute("data-rules") && target.form === form) validateControl(target);
  });
  form.addEventListener("change", (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.type === "radio" &&
      target.getAttribute("aria-invalid")
    )
      validateRadios(target.name === "bikeId" ? "bikeId" : "bikeType");
  });
  form.addEventListener("submit", (event) => {
    const invalid = validateForm(form);
    if (!invalid) return;
    event.preventDefault();
    invalid.focus();
  });
}

function setupCancel(form: HTMLFormElement) {
  for (const link of document.querySelectorAll<HTMLAnchorElement>("[data-cancel]"))
    link.addEventListener("click", (event) => {
      if (isDirty(form) && !window.confirm(CANCEL_PROMPT)) event.preventDefault();
    });
}

export function startReceptionPage() {
  const form = document.querySelector<HTMLFormElement>("form[data-reception-form]");
  if (!form) return;
  setupModes();
  setupSearch();
  setupBikeChoice();
  setupValidation(form);
  setupCancel(form);
}
