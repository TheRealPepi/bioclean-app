import { expect, test } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import {
  factsKey,
  factsPending,
  leave,
  newLocalVisit,
  reportPending,
  saveReport,
  syncWork,
  type LocalVisit,
  type ReportDraft,
} from "./localVisit";
import type { StoredPhoto } from "./outbox";
import { drainQueue, UploadNetworkError } from "./sync";
import { uploadVisit, type VisitUploader } from "./visitUpload";

const HERE = { lat: 20.5, lng: -86.95, accuracy: 12 };
const ARRIVED = 1_800_000_000_000;
const MIN = 60_000;
const LEFT = ARRIVED + 25 * MIN;
const LATER = LEFT + 10 * MIN;

const photo = (text: string): StoredPhoto => ({
  bytes: new TextEncoder().encode(text).buffer as ArrayBuffer,
  type: "image/jpeg",
});
const STOREFRONT = photo("fachada");
const CARD = photo("tarjeta");
const NAMES = new Map([
  [STOREFRONT, "fachada"],
  [CARD, "tarjeta"],
]);

const REPORT: ReportDraft = {
  step: "finish",
  photos: {},
  contact: { name: "Ana López", role: "Compras", whatsapp: "987 123 4567" },
  result: "cotizacion",
  orderAmount: "",
  nextStep: "Enviar cotización",
  followUpOn: "2026-12-10",
};

const arrived = (id = "visit-1") =>
  newLocalVisit("user1", ARRIVED, { clientName: "HOTEL NUEVO", type: "prospecto", location: HERE }, id);
/** Left and reported, with the fachada and the card still to go up. */
const finished = (id?: string) =>
  leave(
    saveReport(arrived(id), REPORT, { storefront: { photo: STOREFRONT }, card: { photo: CARD } }, LEFT),
    LEFT,
  );

/** A phone holding visits and a server that takes everything, recording what the upload did. */
function phone(...visits: LocalVisit[]) {
  const log: string[] = [];
  const stored = new Map(visits.map((v) => [v.id, v]));
  const to: VisitUploader = {
    record: async (args) => {
      log.push(args.leftAt === undefined ? "record" : "record left");
    },
    report: async (args) => {
      log.push(`report ${[args.storefrontPhotoId, args.cardPhotoId].filter(Boolean).join(" ")}`);
    },
    uploadPhoto: async (p) => {
      log.push(`photo ${NAMES.get(p)}`);
      return `id-${NAMES.get(p)}` as Id<"_storage">;
    },
    update: async (id, change) => {
      const next = change(stored.get(id)!);
      stored.set(id, next);
      return next;
    },
  };
  return { log, to, get: (id = "visit-1") => stored.get(id)! };
}

test("a finished visit goes up in order: the clock, the fachada, the card, then the report", async () => {
  const visit = finished();
  const { log, to, get } = phone(visit);
  await uploadVisit(visit, LATER, to);

  expect(log).toEqual(["record left", "photo fachada", "photo tarjeta", "report id-fachada id-tarjeta"]);
  // The phone knows the server has all of it, and lets go of the photos.
  expect(get().sentFacts).toBe(factsKey(visit));
  expect(get().reportSent).toBe(true);
  expect(get().uploads).toBeUndefined();
  expect(syncWork(get(), LATER)).toEqual({ facts: false, report: false, remove: true });
});

test("only what the server is missing is sent", async () => {
  // Just arrived: the clock, and no report yet.
  const visit = arrived();
  const first = phone(visit);
  await uploadVisit(visit, ARRIVED, first.to);
  expect(first.log).toEqual(["record"]);
  expect(factsPending(first.get())).toBe(false);

  // Nothing new since: nothing is sent.
  const again = phone(first.get());
  await uploadVisit(first.get(), ARRIVED + MIN, again.to);
  expect(again.log).toEqual([]);

  // A report without a card uploads one photo.
  const noCard = leave(saveReport(arrived(), REPORT, { storefront: { photo: STOREFRONT } }, LEFT), LEFT);
  const one = phone(noCard);
  await uploadVisit(noCard, LATER, one.to);
  expect(one.log).toEqual(["record left", "photo fachada", "report id-fachada"]);
});

test("an upload cut short goes on from where it was", async () => {
  const visit = finished();
  const { log, to, get } = phone(visit);
  // The signal drops on the second photo.
  const flaky: VisitUploader = {
    ...to,
    uploadPhoto: (p) =>
      p === CARD ? Promise.reject(new UploadNetworkError("offline")) : to.uploadPhoto(p),
  };
  await expect(uploadVisit(visit, LATER, flaky)).rejects.toBeInstanceOf(UploadNetworkError);
  expect(log).toEqual(["record left", "photo fachada"]);
  // What got there is noted: the clock and the first photo.
  expect(factsPending(get())).toBe(false);
  expect(get().uploads?.storefront.photoId).toBe("id-fachada");
  expect(get().uploads?.card?.photoId).toBeUndefined();
  expect(reportPending(get())).toBe(true);

  // The next try sends neither of them again.
  log.length = 0;
  await uploadVisit(get(), LATER + MIN, to);
  expect(log).toEqual(["photo tarjeta", "report id-fachada id-tarjeta"]);
  expect(get().reportSent).toBe(true);
});

test("a tap while the upload is on its way still goes up afterwards", async () => {
  const visit = arrived();
  const { to, get, log } = phone(visit);
  // They tap "Terminar visita" while the arrival is being sent.
  const slow: VisitUploader = {
    ...to,
    record: async (args) => {
      await to.record(args);
      await to.update(visit.id, (v) => leave(v, LEFT));
    },
  };
  await uploadVisit(visit, ARRIVED, slow);

  // The departure was kept, and the phone knows the server hasn't heard of it.
  expect(get().leftAt).toBe(LEFT);
  expect(get().sentFacts).toBe(factsKey(visit));
  expect(factsPending(get())).toBe(true);

  await uploadVisit(get(), LEFT, to);
  expect(log).toEqual(["record", "record left"]);
  expect(factsPending(get())).toBe(false);
});

test("a report the server rejects keeps its photos' ids and is not marked as sent", async () => {
  const visit = finished();
  const { to, get } = phone(visit);
  const strict: VisitUploader = { ...to, report: () => Promise.reject(new Error("El monto no es válido.")) };
  await expect(uploadVisit(visit, LATER, strict)).rejects.toThrow("El monto no es válido.");
  expect(get().reportSent).toBeUndefined();
  expect(get().uploads?.storefront.photoId).toBe("id-fachada");
  // The clock did get there.
  expect(factsPending(get())).toBe(false);
});

test("without signal the queue stops at that visit and marks nothing as failed", async () => {
  const visits = [finished("visit-1"), { ...finished("visit-2"), arrivedAt: ARRIVED + 1 }];
  const { to, get, log } = phone(...visits);
  const failed: string[] = [];
  const offline: VisitUploader = {
    ...to,
    uploadPhoto: () => Promise.reject(new UploadNetworkError("offline")),
  };
  await drainQueue({
    list: async () => visits,
    canSync: () => true,
    upload: (visit) => uploadVisit(visit, LATER, offline),
    remove: async () => {},
    markFailed: async (visit) => void failed.push(visit.id),
  });

  // The first one got its clock through; the second was never started.
  expect(log).toEqual(["record left"]);
  expect(failed).toEqual([]);
  expect(reportPending(get("visit-1"))).toBe(true);
  expect(get("visit-2").sentFacts).toBeUndefined();
});
