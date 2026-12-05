import { del, get, set } from "idb-keyval";
import type { Id } from "../../convex/_generated/dataModel";
import type { LocationSource, Payment } from "./payment";
import type { DeliveryStatus } from "./status";

/** At most this many photos of the goods in one delivery. */
export const MAX_GOODS_PHOTOS = 5;
export type LatLng = { lat: number; lng: number; accuracy?: number };
export type DraftInvoice = {
  number: string;
  photo?: Blob;
  /**
   * The driver's answer when the number was already registered: true = it
   * follows up that delivery, false = it doesn't (the wizard then blocks).
   * Cleared when the number changes.
   */
  followUp?: boolean;
};

export type Draft = {
  version: 3;
  step: number;
  clientId?: Id<"clients">;
  clientName: string;
  vehicleId?: Id<"vehicles">;
  vehicleName?: string;
  invoices: DraftInvoice[];
  /** One of who receives; one or more of the goods. */
  photos: { receiver?: Blob; goods: Blob[] };
  location?: LatLng;
  locationSource?: LocationSource;
  /** Background GPS position when the driver confirmed the client's saved location. */
  driverPosition?: LatLng;
  status?: DeliveryStatus;
  payment?: Payment;
  /** The driver's notes. Optional. */
  notes: string;
  /** What the client wrote happened. Only in drafts from older app versions; no longer asked. */
  clientNotes: string;
  /** The client's signature, only valid while `signatureIsCurrent` (see lib/signature.ts). */
  signature?: DraftSignature;
  updatedAt: number;
};

export type DraftSignature = {
  /** Trimmed transparent PNG. */
  image: Blob;
  signedAt: number;
  /** `signedContentKey` of the draft when it was signed. */
  signedFor: string;
};

export const emptyDraft = (vehicle?: { _id: Id<"vehicles">; name: string }): Draft => ({
  version: 3,
  step: 0,
  clientName: "",
  vehicleId: vehicle?._id,
  vehicleName: vehicle?.name,
  invoices: [{ number: "" }],
  photos: { goods: [] },
  notes: "",
  clientNotes: "",
  updatedAt: Date.now(),
});

/** A draft saved by the app when a delivery had a single photo of the goods. */
export type DraftV2 = Omit<Draft, "version" | "photos"> & {
  version: 2;
  photos: { receiver?: Blob; goods?: Blob };
};

/** A draft saved by the app before several facturas were allowed. */
export type DraftV1 = Omit<DraftV2, "version" | "invoices" | "photos"> & {
  version?: undefined;
  invoiceNumber: string;
  photos: { invoice?: Blob; receiver?: Blob; goods?: Blob };
};

/** A saved draft in the current shape, whatever app version saved it. */
export function upgrade(saved: Draft | DraftV2 | DraftV1): Draft {
  if (saved.version === 3) return saved;
  const { photos, ...rest } = saved;
  const current = {
    // The steps changed, so start again from the first one (nothing is lost).
    step: 0,
    photos: { receiver: photos.receiver, goods: photos.goods ? [photos.goods] : [] },
  };
  if (rest.version === 2) {
    // Drafts saved before the client set the status have no `clientNotes`.
    return { ...rest, ...current, version: 3, clientNotes: rest.clientNotes ?? "" };
  }
  const { invoiceNumber, ...older } = rest;
  return {
    ...older,
    ...current,
    version: 3,
    clientNotes: "",
    invoices: [{ number: invoiceNumber, photo: (photos as DraftV1["photos"]).invoice }],
    // Old drafts captured GPS without comparing with the client's location.
    locationSource: older.location ? "modificada" : undefined,
  };
}

// Drafts live in IndexedDB (photos included) so a closed tab or lost signal
// doesn't lose the driver's progress. Storage failures (e.g. private mode)
// are ignored: the wizard still works, just without resume.
const key = (userId: string) => `bioclean-draft:${userId}`;

export async function loadDraft(userId: string): Promise<Draft | null> {
  try {
    const saved = await get<Draft | DraftV2 | DraftV1>(key(userId));
    return saved ? upgrade(saved) : null;
  } catch {
    return null;
  }
}

export async function saveDraft(userId: string, draft: Draft): Promise<void> {
  try {
    await set(key(userId), draft);
  } catch {
    // ignore
  }
}

export async function clearDraft(userId: string): Promise<void> {
  try {
    await del(key(userId));
  } catch {
    // ignore
  }
}

/** The vehicle isn't counted: it's pre-selected from the driver's last delivery. */
export function draftHasContent(draft: Draft): boolean {
  return Boolean(
    draft.clientName ||
      draft.invoices.some((i) => i.number || i.photo) ||
      draft.photos.receiver ||
      draft.photos.goods.length > 0 ||
      draft.location ||
      draft.status ||
      draft.payment ||
      draft.notes ||
      draft.clientNotes,
  );
}
