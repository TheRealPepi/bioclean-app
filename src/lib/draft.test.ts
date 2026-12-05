import { expect, test } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import {
  draftHasContent,
  emptyDraft,
  upgrade,
  type Draft,
  type DraftV1,
  type DraftV2,
} from "./draft";
import { itemGoods, outboxItemFromDraft, type OutboxItem } from "./outbox";

const HERE = { lat: 20.5, lng: -86.95 };
const blob = (name: string) => new Blob([name]);

test("a draft saved when a delivery had a single factura is still usable", () => {
  const invoice = blob("factura");
  const receiver = blob("recibe");
  // What that app version stored: one factura, its photo with the others, no client notes.
  const old = {
    step: 4,
    clientName: "HOTEL COZUMEL",
    invoiceNumber: "F-1",
    photos: { invoice, receiver },
    location: HERE,
    notes: "nota",
    updatedAt: 1,
  } as unknown as DraftV1;

  expect(upgrade(old)).toEqual({
    version: 3,
    step: 0,
    clientName: "HOTEL COZUMEL",
    invoices: [{ number: "F-1", photo: invoice }],
    photos: { receiver, goods: [] },
    location: HERE,
    locationSource: "modificada",
    notes: "nota",
    clientNotes: "",
    updatedAt: 1,
  });
});

test("a draft saved when a delivery had a single photo of the goods keeps it and starts over", () => {
  const goods = blob("mercancía");
  const receiver = blob("recibe");
  // The steps were in another order then, so the saved step no longer means the same.
  const { clientNotes: _, ...saved } = {
    ...emptyDraft(),
    version: 2 as const,
    clientName: "HOTEL",
    step: 3,
    photos: { receiver, goods },
  };

  expect(upgrade(saved as DraftV2)).toMatchObject({
    version: 3,
    clientName: "HOTEL",
    step: 0,
    photos: { receiver, goods: [goods] },
    // Drafts from before the client answered on the phone had none.
    clientNotes: "",
  });
  expect(upgrade({ ...saved, photos: {} } as DraftV2).photos).toEqual({ goods: [] });
});

test("a draft from this app version is resumed where the driver left it", () => {
  const saved: Draft = { ...emptyDraft(), clientName: "HOTEL", step: 3 };
  expect(upgrade(saved)).toBe(saved);
});

test("only what the driver entered makes a draft worth resuming", () => {
  const vehicle = { _id: "v1" as Id<"vehicles">, name: "Camioneta" };
  expect(draftHasContent(emptyDraft(vehicle))).toBe(false);
  expect(draftHasContent({ ...emptyDraft(), invoices: [{ number: "", photo: blob("f") }] })).toBe(true);
  expect(draftHasContent({ ...emptyDraft(), photos: { goods: [blob("m")] } })).toBe(true);
  expect(draftHasContent({ ...emptyDraft(), clientNotes: "Faltó una caja" })).toBe(true);
});

const finished = (): Draft => ({
  ...emptyDraft(),
  clientName: "HOTEL COZUMEL",
  invoices: [
    { number: "F-1", photo: blob("f1"), followUp: true },
    { number: "F-2", photo: blob("f2"), followUp: false },
  ],
  photos: { receiver: blob("recibe"), goods: [blob("mercancía 1"), blob("mercancía 2")] },
  location: HERE,
  locationSource: "guardada",
  driverPosition: { lat: 20.6, lng: -86.9 },
  status: "exitosa",
  payment: "pagado",
  clientNotes: "texto que quedó de antes",
  signature: { image: blob("firma"), signedAt: 5, signedFor: "" },
});

test("a finished draft becomes an upload with its own id and the photos' bytes", async () => {
  const item = await outboxItemFromDraft(finished(), "user1");
  const again = await outboxItemFromDraft(finished(), "user1");

  expect(item.id).not.toBe(again.id);
  expect(item.invoices).toEqual([
    { number: "F-1", photo: { bytes: expect.any(ArrayBuffer), type: "image/jpeg" }, followUp: true },
    { number: "F-2", photo: { bytes: expect.any(ArrayBuffer), type: "image/jpeg" } },
  ]);
  const bytes = { bytes: expect.any(ArrayBuffer), type: "image/jpeg" };
  expect(item.goods).toEqual([{ photo: bytes }, { photo: bytes }]);
  expect(itemGoods(item)).toBe(item.goods);
  expect(item.signature).toMatchObject({ signedAt: 5 });
  // Nothing the client wrote is sent when the delivery went well.
  expect(item.clientNotes).toBe("");
});

test("the driver's own position is sent only when they confirmed the saved location", async () => {
  const confirmed = await outboxItemFromDraft(finished(), "user1");
  expect(confirmed.driverPosition).toEqual({ lat: 20.6, lng: -86.9 });

  const moved = await outboxItemFromDraft({ ...finished(), locationSource: "modificada" }, "user1");
  expect(moved.driverPosition).toBeUndefined();
});

test("a delivery waiting to upload since before several photos of the goods keeps its photo", () => {
  const goods = blob("mercancía");
  const waiting = {
    photos: { receiver: blob("recibe"), goods },
    photoIds: { goods: "id1" as Id<"_storage"> },
  } as OutboxItem;

  // Already uploaded: a retry doesn't upload it again.
  expect(itemGoods(waiting)).toEqual([{ photo: goods, photoId: "id1" }]);
});
