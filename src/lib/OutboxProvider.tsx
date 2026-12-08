import { useMutation } from "convex/react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Draft } from "./draft";
import { errorMessage } from "./errors";
import type { Me } from "./me";
import {
  addToOutbox,
  itemGoods,
  itemInvoices,
  listOutbox,
  outboxItemFromDraft,
  PhotoReadError,
  removeFromOutbox,
  updateOutboxItem,
  type OutboxItem,
  type StoredPhoto,
} from "./outbox";
import { drainQueue, uploadStoredPhoto } from "./sync";
import { useUploadQueue } from "./useUploadQueue";

type Outbox = {
  /** Deliveries saved on this phone and not uploaded yet, oldest first. */
  items: OutboxItem[];
  /** The item being uploaded right now. */
  uploadingId: string | null;
  /** Saves a finished delivery on the phone and starts uploading it if there's signal. */
  enqueue: (draft: Draft) => Promise<void>;
  /** Uploads now, including items that failed before. */
  syncNow: () => void;
};

const OutboxContext = createContext<Outbox | null>(null);

/** The driver's outbox; null for admins. */
export function useOutbox(): Outbox | null {
  return useContext(OutboxContext);
}

export function OutboxProvider({ me, children }: { me: Me; children: ReactNode }) {
  const generateUploadUrl = useMutation(api.deliveries.generateUploadUrl);
  const createDelivery = useMutation(api.deliveries.create);

  const [items, setItems] = useState<OutboxItem[]>([]);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setItems(await listOutbox(me._id));
    } catch {
      // Storage unavailable: nothing can be waiting in it either.
    }
  }, [me._id]);

  const uploadPhoto = useCallback(
    (photo: StoredPhoto): Promise<Id<"_storage">> => uploadStoredPhoto(photo, generateUploadUrl),
    [generateUploadUrl],
  );

  const uploadItem = useCallback(
    async (item: OutboxItem) => {
      // Converted to the new shape on the first upload of an older item.
      const invoices = itemInvoices(item).map((i) => ({ ...i }));
      for (const invoice of invoices) {
        if (invoice.photoId) continue;
        invoice.photoId = await uploadPhoto(invoice.photo);
        await updateOutboxItem(item.id, { invoices });
      }
      const goods = itemGoods(item).map((g) => ({ ...g }));
      for (const photo of goods) {
        if (photo.photoId) continue;
        photo.photoId = await uploadPhoto(photo.photo);
        await updateOutboxItem(item.id, { goods });
      }
      const photoIds = { ...item.photoIds };
      if (!photoIds.receiver) {
        photoIds.receiver = await uploadPhoto(item.photos.receiver);
        await updateOutboxItem(item.id, { photoIds });
      }
      const signature = item.signature && { ...item.signature };
      if (signature && !signature.imageId) {
        signature.imageId = await uploadPhoto(signature.image);
        await updateOutboxItem(item.id, { signature });
      }
      await createDelivery({
        clientId: item.clientId,
        clientName: item.clientName,
        invoices: invoices.map((i) => ({
          number: i.number,
          photoId: i.photoId!,
          ...(i.followUp ? { followUp: true } : {}),
        })),
        receiverPhotoId: photoIds.receiver!,
        goodsPhotoIds: goods.map((g) => g.photoId!),
        location: item.location,
        locationSource: item.locationSource,
        driverPosition: item.driverPosition,
        vehicleId: item.vehicleId,
        payment: item.payment,
        status: item.status,
        notes: item.notes,
        ...(item.clientNotes ? { clientNotes: item.clientNotes } : {}),
        signature: signature && {
          photoId: signature.imageId!,
          signedAt: signature.signedAt,
        },
        deliveredAt: item.deliveredAt,
        clientRequestId: item.id,
      });
    },
    [uploadPhoto, createDelivery],
  );

  const drain = useCallback(
    (canSync: () => boolean) =>
      drainQueue({
        // Read inside the lock: another tab may have just uploaded some.
        list: () => listOutbox(me._id),
        canSync,
        upload: uploadItem,
        remove: removeFromOutbox,
        // Rejected by the server: keep it on the phone for the driver to
        // retry, uploading the photos again in case they were the problem.
        markFailed: (item, e) =>
          updateOutboxItem(item.id, {
            error: e instanceof PhotoReadError ? e.message : errorMessage(e),
            photoIds: {},
            invoices: itemInvoices(item).map(({ photoId: _, ...i }) => i),
            goods: itemGoods(item).map(({ photo }) => ({ photo })),
          }),
        onItem: (item) => setUploadingId(item.id),
        afterItem: async () => {
          setUploadingId(null);
          await refresh();
        },
      }),
    [me._id, uploadItem, refresh],
  );

  const { saved, retry } = useUploadQueue({
    drain,
    refresh,
    hasPending: items.some((i) => !i.error),
  });

  const enqueue = useCallback(
    async (draft: Draft) => {
      await addToOutbox(await outboxItemFromDraft(draft, me._id));
      await saved();
    },
    [me._id, saved],
  );

  const syncNow = useCallback(() => {
    void (async () => {
      try {
        for (const item of await listOutbox(me._id)) {
          if (item.error) await updateOutboxItem(item.id, { error: undefined });
        }
      } catch {
        // ignore
      }
      await retry();
    })();
  }, [me._id, retry]);

  const value = useMemo(
    () => ({ items, uploadingId, enqueue, syncNow }),
    [items, uploadingId, enqueue, syncNow],
  );
  return <OutboxContext.Provider value={value}>{children}</OutboxContext.Provider>;
}
