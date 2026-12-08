import type { FieldWork } from "./me";

// The words of the phone app's home screen that depend on what its user does
// there: deliveries, visits or both.

/** What a wizard leaves on its way back to the home screen: what was just saved, and whose. */
export type DoneState = {
  done: "delivery" | "arrival" | "report";
  /** The client's name. */
  name: string;
  /** Saved on the phone only: there was no signal. */
  queued?: boolean;
};

export type Toast = { text: string; long?: boolean };

/** The confirmation the home screen shows for what a wizard just saved. */
export function doneToast(state: DoneState | null | undefined): Toast | null {
  if (!state?.done || !state.name) return null;
  switch (state.done) {
    case "delivery":
      return state.queued
        ? { text: "Guardada en el teléfono · se subirá cuando haya señal", long: true }
        : { text: `Entrega guardada · ${state.name}` };
    case "arrival":
      return { text: `Llegada guardada · ${state.name}` };
    case "report":
      return state.queued
        ? { text: "Reporte guardado en el teléfono · se subirá cuando haya señal", long: true }
        : { text: `Reporte guardado · ${state.name}` };
  }
}

/** What is waiting on the phone to upload, in words: "1 entrega", "3 visitas", "tus entregas y visitas". */
export function pendingWords(work: FieldWork): { one: string; many: string } {
  if (work.deliver && work.visit) return { one: "registro", many: "entregas y visitas" };
  return work.visit ? { one: "visita", many: "visitas" } : { one: "entrega", many: "entregas" };
}

/**
 * "12 clientes y 2 vehículos disponibles sin señal": what is on the phone.
 * The prospects are only on a salesperson's, the vehicles on a driver's.
 */
export function onPhone(clients: number, prospects: boolean, vehicleCount: number | undefined): string {
  const who =
    clients === 1 ? "1 cliente" : `${clients} ${prospects ? "clientes y prospectos" : "clientes"}`;
  const vehicles =
    vehicleCount ? ` y ${vehicleCount} ${vehicleCount === 1 ? "vehículo" : "vehículos"}` : "";
  return `${who}${vehicles} ${clients === 1 && !vehicles ? "disponible" : "disponibles"} sin señal`;
}
