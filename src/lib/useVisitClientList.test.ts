import { expect, test } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { withPendingNames } from "./useClientList";
import { withPendingProspects, type VisitClientList } from "./useVisitClientList";

const id = (text: string) => text as Id<"clients">;
const client = (name: string, changes: Partial<VisitClientList[number]> = {}) =>
  ({ _id: id(name), name, prospect: false, lastDeliveryAt: null, ...changes }) as VisitClientList[number];

const LIST = [client("HOTEL SOL"), client("RESTAURANTE MAR", { prospect: true })];

test("a prospect typed in a visit still on the phone can be picked again", () => {
  const options = withPendingProspects(LIST, [{ clientName: "Café Luna" }])!;
  expect(options.map((c) => c.name)).toEqual(["CAFÉ LUNA", "HOTEL SOL", "RESTAURANTE MAR"]);
  // It has no id yet, and it is a prospect nobody delivered to.
  expect(options[0]).toEqual({ name: "CAFÉ LUNA", prospect: true, lastDeliveryAt: null });
});

test("a name the list already has, or typed twice, is offered once", () => {
  const options = withPendingProspects(LIST, [
    // Chosen from the list.
    { clientId: id("HOTEL SOL"), clientName: "HOTEL SOL" },
    // Typed, but it is one of the list however it was written.
    { clientName: "  hotel  sol " },
    { clientName: "Café Luna" },
    { clientName: "CAFE LUNA" },
    // A visit from before the check-in asked for the client.
    { clientName: "" },
  ])!;
  expect(options.map((c) => c.name)).toEqual(["CAFÉ LUNA", "HOTEL SOL", "RESTAURANTE MAR"]);
});

test("with nothing to add the list is the one that came, and without a list there is none", () => {
  expect(withPendingProspects(LIST, [])).toBe(LIST);
  expect(withPendingProspects(LIST, [{ clientId: id("x"), clientName: "Nuevo" }])).toBe(LIST);
  // Never downloaded to this phone: nothing to pick from yet.
  expect(withPendingProspects(undefined, [{ clientName: "Café Luna" }])).toBeUndefined();
});

test("a driver's list gets the names typed in deliveries the same way", () => {
  const options = withPendingNames([{ name: "HOTEL SOL" }], [{ clientName: "abarrotes lupita" }], (name) => ({
    name,
    typed: true,
  }));
  expect(options).toEqual([{ name: "ABARROTES LUPITA", typed: true }, { name: "HOTEL SOL" }]);
});
