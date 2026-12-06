export type CustomerMode = "existente" | "nuevo";
/** Resultado de búsqueda ya formateado para mostrar. */
export type CustomerResult = {
  id: string;
  name: string;
  phone: string;
  bikes: string;
  href: string;
};
export type BikeChoice = { id: string; label: string };
export type BikeTypeOption = { value: string; label: string };
