import { expect, test } from "vitest";
import { doneToast, onPhone, pendingWords } from "./fieldHome";

test("the home screen confirms what a wizard just saved", () => {
  expect(doneToast({ done: "delivery", name: "Hotel Sol" })).toEqual({
    text: "Entrega guardada · Hotel Sol",
  });
  expect(doneToast({ done: "arrival", name: "Hotel Sol" })).toEqual({
    text: "Llegada guardada · Hotel Sol",
  });
  expect(doneToast({ done: "report", name: "Hotel Sol", queued: false })).toEqual({
    text: "Reporte guardado · Hotel Sol",
  });
  // Without signal it says where it was kept, and stays longer.
  expect(doneToast({ done: "delivery", name: "Hotel Sol", queued: true })).toEqual({
    text: "Guardada en el teléfono · se subirá cuando haya señal",
    long: true,
  });
  expect(doneToast({ done: "report", name: "Hotel Sol", queued: true })).toEqual({
    text: "Reporte guardado en el teléfono · se subirá cuando haya señal",
    long: true,
  });
});

test("opening the home screen any other way confirms nothing", () => {
  expect(doneToast(null)).toBeNull();
  expect(doneToast(undefined)).toBeNull();
  // What another screen left there (the detail pages say where to go back to).
  expect(doneToast({ from: "/entregas" } as never)).toBeNull();
});

test("what waits on the phone is named after what its user registers", () => {
  expect(pendingWords({ deliver: true, visit: false })).toEqual({ one: "entrega", many: "entregas" });
  expect(pendingWords({ deliver: false, visit: true })).toEqual({ one: "visita", many: "visitas" });
  expect(pendingWords({ deliver: true, visit: true })).toEqual({
    one: "registro",
    many: "entregas y visitas",
  });
});

test("the home screen says what is on the phone for when there is no signal", () => {
  // A driver: clients and vehicles.
  expect(onPhone(12, false, 2)).toBe("12 clientes y 2 vehículos disponibles sin señal");
  expect(onPhone(1, false, 1)).toBe("1 cliente y 1 vehículo disponibles sin señal");
  expect(onPhone(1, false, undefined)).toBe("1 cliente disponible sin señal");
  expect(onPhone(12, false, 0)).toBe("12 clientes disponibles sin señal");
  // A salesperson: clients and prospects.
  expect(onPhone(30, true, undefined)).toBe("30 clientes y prospectos disponibles sin señal");
  expect(onPhone(1, true, undefined)).toBe("1 cliente disponible sin señal");
  // Who does both: all of it.
  expect(onPhone(30, true, 2)).toBe("30 clientes y prospectos y 2 vehículos disponibles sin señal");
});
