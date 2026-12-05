import { createStore, del, get, set, values, type UseStore } from "idb-keyval";
import type { Id } from "../../convex/_generated/dataModel";
import { cleanInvoice } from "../../convex/lib/text";
import type { Draft, LatLng } from "./draft";
import type { LocationSource, Payment } from "./payment";
import type { DeliveryStatus } from "./status";

export type OutboxInvoice = {
  number: string;
  photo: StoredPhoto;
  /** Set once uploaded, so a retry only uploads the missing ones. */
  photoId?: Id<"_storage">;
  /** The driver confirmed it follows up an earlier delivery of this factura. */
  followUp?: boolean;
};

export type OutboxPhoto = {
  photo: StoredPhoto;
  /** Set once uploaded, so a retry only uploads the missing ones. */
  photoId?: Id<"_storage">;
};

/**
 * A finished delivery saved on the phone and waiting to be uploaded. Every
 * delivery goes through here, with or without signal; OutboxProvider uploads
 * them and removes each one only after the server confirmed it.
 */
export type OutboxItem = {
  /** Also sent as `clientRequestId`, so a retried upload is never saved twice. */
  id: string;
  userId: string;
  deliveredAt: number;
  clientId?: Id<"clients">;
  clientName: string;
  vehicleId?: Id<"vehicles">;
  vehicleName?: string;
  /** Missing on items saved before several facturas were allowed (see `itemInvoices`). */
  invoices?: OutboxInvoice[];
  /** Only on those older items. */
  invoiceNumber?: string;
  /** Missing on items saved when a delivery had a single photo of the goods (see `itemGoods`). */
  goods?: OutboxPhoto[];
  /** `goods` and `invoice` only on those older items. */
  photos: { receiver: StoredPhoto; goods?: StoredPhoto; invoice?: StoredPhoto };
  /** Photos in `photos` already uploaded, so a retry only uploads the missing ones. */
  photoIds: Partial<Record<"receiver" | "goods" | "invoice", Id<"_storage">>>;
  location: LatLng;
  locationSource?: LocationSource;
  driverPosition?: LatLng;
  status: DeliveryStatus;
  payment?: Payment;
  notes: string;
  /** What the client wrote happened. Missing on items saved before the client set the status. */
  clientNotes?: string;
  /** Missing only on items saved before signatures. */
  signature?: OutboxSignature;
  /** Set when the server rejected it; it then waits for the driver to retry. */
  error?: string;
};

export type OutboxSignature = {
  image: StoredPhoto;
  /** Set once uploaded, so a retry doesn't upload it again. */
  imageId?: Id<"_storage">;
  signedAt: number;
};

/** The item's facturas, also for items saved by older versions with a single one. */
export function itemInvoices(item: OutboxItem): OutboxInvoice[] {
  if (item.invoices) return item.invoices;
  if (item.invoiceNumber === undefined || !item.photos.invoice) return [];
  return [{ number: item.invoiceNumber, photo: item.photos.invoice, photoId: item.photoIds.invoice }];
}

/** The item's photos of the goods, also for items saved by older versions with a single one. */
export function itemGoods(item: OutboxItem): OutboxPhoto[] {
  if (item.goods) return item.goods;
  if (!item.photos.goods) return [];
  return [{ photo: item.photos.goods, photoId: item.photoIds.goods }];
}

/** Factura numbers for display, e.g. "B-1, B-2". */
export function invoiceLabel(item: OutboxItem): string {
  return itemInvoices(item)
    .map((i) => cleanInvoice(i.number))
    .join(", ");
}

// Unlike drafts, storage errors here are not ignored: the wizard must tell the
// driver if a delivery could not be saved.
let store: UseStore | undefined;
const outboxStore = () => (store ??= createStore("bioclean-outbox", "items"));

/**
 * A photo's raw bytes. Items saved by older versions hold a Blob instead: on
 * iPhone, a Blob read back from IndexedDB can fail when sent with fetch ("The
 * network connection was lost"), so new items store the bytes themselves.
 */
export type StoredPhoto = { bytes: ArrayBuffer; type: string } | Blob;

/** A photo saved on the phone can no longer be read. Retrying won't help. */
export class PhotoReadError extends Error {
  constructor() {
    super("No se pudo leer una foto guardada en el teléfono.");
  }
}

export async function photoBytes(photo: StoredPhoto): Promise<{ bytes: ArrayBuffer; type: string }> {
  if (!(photo instanceof Blob)) return photo;
  try {
    return { bytes: await photo.arrayBuffer(), type: photo.type || "image/jpeg" };
  } catch {
    throw new PhotoReadError();
  }
}

export async function outboxItemFromDraft(draft: Draft, userId: string): Promise<OutboxItem> {
  const invoices: OutboxInvoice[] = [];
  for (const invoice of draft.invoices) {
    invoices.push({
      number: invoice.number,
      photo: await photoBytes(invoice.photo!),
      ...(invoice.followUp ? { followUp: true } : {}),
    });
  }
  const goods: OutboxPhoto[] = [];
  for (const photo of draft.photos.goods) goods.push({ photo: await photoBytes(photo) });
  return {
    id: crypto.randomUUID(),
    userId,
    deliveredAt: Date.now(),
    clientId: draft.clientId,
    clientName: draft.clientName,
    vehicleId: draft.vehicleId,
    vehicleName: draft.vehicleName,
    invoices,
    goods,
    photos: { receiver: await photoBytes(draft.photos.receiver!) },
    photoIds: {},
    location: draft.location!,
    locationSource: draft.locationSource,
    driverPosition: draft.locationSource === "guardada" ? draft.driverPosition : undefined,
    status: draft.status!,
    payment: draft.payment,
    notes: draft.notes,
    clientNotes: draft.status === "exitosa" ? "" : draft.clientNotes,
    signature: {
      image: await photoBytes(draft.signature!.image),
      signedAt: draft.signature!.signedAt,
    },
  };
}

export async function addToOutbox(item: OutboxItem): Promise<void> {
  await set(item.id, item, outboxStore());
}

/** The user's waiting deliveries, oldest first (the order they're uploaded in). */
export async function listOutbox(userId: string): Promise<OutboxItem[]> {
  const items = await values<OutboxItem>(outboxStore());
  return items.filter((i) => i.userId === userId).sort((a, b) => a.deliveredAt - b.deliveredAt);
}

export async function updateOutboxItem(id: string, changes: Partial<OutboxItem>): Promise<void> {
  const item = await get<OutboxItem>(id, outboxStore());
  // Skip if it was uploaded meanwhile (e.g. from another tab).
  if (item) await set(id, { ...item, ...changes }, outboxStore());
}

export async function removeFromOutbox(id: string): Promise<void> {
  await del(id, outboxStore());
}
