import { expect, test } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { STALE_AFTER_MS } from "../../convex/lib/visits";
import {
  arrival,
  canArrive,
  discard,
  emptyReport,
  factsKey,
  factsPending,
  hasDeparted,
  isActive,
  isWaiting,
  leave,
  LEFT_LOCATION_WAIT_MS,
  markMissed,
  needsSync,
  newLocalVisit,
  patchReport,
  reportOf,
  reportPending,
  saveReport,
  syncWork,
  visitFacts,
  visitIsStale,
  visitReportArgs,
  withLeftLocation,
  withoutUploads,
  type CheckIn,
  type LocalVisit,
  type ReportDraft,
} from "./localVisit";

const HERE = { lat: 20.5, lng: -86.95, accuracy: 12 };
const THERE = { lat: 20.6, lng: -86.9 };
const ARRIVED = 1_800_000_000_000;
const MIN = 60_000;
const LEFT = ARRIVED + 25 * MIN;
const storageId = (id: string) => id as Id<"_storage">;
const bytes = (text: string) => ({ bytes: new TextEncoder().encode(text).buffer as ArrayBuffer, type: "image/jpeg" });

/** What the check-in settled: a prospect typed on the phone, and where they are. */
const CHECK_IN: CheckIn = { clientName: "HOTEL NUEVO", type: "prospecto", location: HERE };
/** They confirmed the arrival. */
const arrived = (checkIn: Partial<CheckIn> = {}): LocalVisit =>
  newLocalVisit("user1", ARRIVED, { ...CHECK_IN, ...checkIn }, "visit-1");
/** The clock of `arrived()`, as the server is told it. */
const ARRIVAL = {
  clientRequestId: "visit-1",
  arrivedAt: ARRIVED,
  location: HERE,
  clientName: "HOTEL NUEVO",
  type: "prospecto",
};

const REPORT: ReportDraft = {
  step: "finish",
  photos: { storefront: new Blob(["fachada"]) },
  contact: { name: "Ana López", role: "Compras", whatsapp: "987 123 4567" },
  result: "cotizacion",
  orderAmount: "",
  nextStep: "Enviar cotización",
  followUpOn: "2026-12-10",
};
const UPLOADS = { storefront: { photo: bytes("fachada") } };
const reported = (v: LocalVisit, at = ARRIVED + 10 * MIN, report: Partial<ReportDraft> = {}) =>
  saveReport(v, { ...REPORT, ...report }, UPLOADS, at);
/** What the phone does once the server answered: remembers what it sent. */
const sent = (v: LocalVisit): LocalVisit => ({
  ...v,
  sentFacts: factsKey(v),
  ...(reportPending(v) ? { reportSent: true as const, uploads: undefined } : {}),
});

test("confirming the arrival starts a visit with its own id, its client and where they are", () => {
  const visit = newLocalVisit("user1", ARRIVED, CHECK_IN);
  expect(visit).toMatchObject({
    userId: "user1",
    arrivedAt: ARRIVED,
    location: HERE,
    clientName: "HOTEL NUEVO",
    type: "prospecto",
    // The report starts empty.
    step: "storefront",
    photos: {},
  });
  expect(visit).not.toHaveProperty("clientId");
  expect(visit.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(newLocalVisit("user1", ARRIVED, CHECK_IN).id).not.toBe(visit.id);
  expect(isActive(visit)).toBe(true);

  // The server is told all of it at once: who they're with from the first moment.
  expect(visitFacts(arrived())).toEqual(ARRIVAL);
  expect(factsPending(visit)).toBe(true);
  // A client chosen from the list goes with its id.
  const client = "client1" as Id<"clients">;
  const chosen = arrived({ clientId: client, clientName: "RESTAURANTE", type: "cliente_actual" });
  expect(visitFacts(chosen)).toEqual({
    ...ARRIVAL,
    clientId: client,
    clientName: "RESTAURANTE",
    type: "cliente_actual",
  });
});

test("«Terminar visita» keeps the time once, and where from if the phone finds out", () => {
  const visit = arrived();
  expect(withLeftLocation(visit, THERE)).toBe(visit);

  const left = leave(visit, LEFT);
  expect(left.leftAt).toBe(LEFT);
  expect(hasDeparted(left)).toBe(true);
  // A second tap, or saying it was missed, changes nothing.
  expect(leave(left, LEFT + MIN)).toBe(left);
  expect(markMissed(left, LEFT + MIN)).toBe(left);

  const located = withLeftLocation(left, THERE);
  expect(located.leftLocation).toEqual(THERE);
  expect(withLeftLocation(located, HERE)).toBe(located);
  expect(visitFacts(located)).toEqual({ ...ARRIVAL, leftAt: LEFT, leftLocation: THERE });
  // The phone's clock went back during the visit: it still didn't end before it started.
  expect(leave(visit, ARRIVED - MIN).leftAt).toBe(ARRIVED);
});

test("a departure nobody recorded has no time", () => {
  const missed = markMissed(arrived(), LEFT);
  expect(missed.departureMissed).toBe(true);
  expect(missed.leftAt).toBeUndefined();
  expect(hasDeparted(missed)).toBe(true);
  expect(leave(missed, LEFT)).toBe(missed);
  expect(visitFacts(missed)).toMatchObject({ departureMissed: true });
  expect(visitFacts(missed)).not.toHaveProperty("leftAt");
});

test("the report is saved once, with its photos as bytes, and moves no time", () => {
  const visit = arrived();
  const contact = { name: "Ana", role: "", whatsapp: "" };
  const typing = patchReport(visit, { contact, step: "contact" }, ARRIVED + MIN);
  expect(typing).toMatchObject({ contact, step: "contact", arrivedAt: ARRIVED });
  // Typing isn't something to tell the server.
  expect(factsKey(typing)).toBe(factsKey(visit));
  expect(isWaiting(sent(typing))).toBe(false);

  const saved = reported(typing);
  expect(saved).toMatchObject({
    contact: REPORT.contact,
    // The client is the check-in's: the report doesn't touch it.
    clientName: "HOTEL NUEVO",
    reportSavedAt: ARRIVED + 10 * MIN,
    arrivedAt: ARRIVED,
  });
  expect(saved.leftAt).toBeUndefined();
  // Bytes, not Blobs: on iPhone a Blob read back from storage can fail to upload.
  expect(saved.photos).toEqual({});
  expect(saved.uploads).toEqual(UPLOADS);
  expect(reportPending(saved)).toBe(true);

  // From then on it can't be edited, saved again or discarded.
  expect(patchReport(saved, { nextStep: "Otro" }, LEFT)).toBe(saved);
  expect(reported(saved, LEFT, { nextStep: "Otro" })).toBe(saved);
  expect(discard(saved, LEFT)).toBe(saved);
});

test("discarding keeps the visit to tell the server, without its photos", () => {
  const visit = patchReport(arrived(), { photos: { storefront: new Blob(["f"]) } }, ARRIVED);
  const discarded = discard(visit, ARRIVED + MIN);
  expect(discarded.discardedAt).toBe(ARRIVED + MIN);
  expect(discarded.photos).toEqual({});
  expect(isActive(discarded)).toBe(false);
  expect(visitFacts(discarded)).toMatchObject({ discardedAt: ARRIVED + MIN });
  expect(discard(discarded, LEFT)).toBe(discarded);
  // Nothing more happens to it.
  expect(leave(discarded, LEFT)).toBe(discarded);
  expect(markMissed(discarded, LEFT)).toBe(discarded);
  expect(reported(discarded)).toBe(discarded);
  // The server still has to hear of it.
  expect(factsPending(discarded)).toBe(true);
});

test("a visit is theirs to deal with until they left and reported, in either order", () => {
  const visit = arrived();
  expect(isActive(visit)).toBe(true);
  expect(isActive(leave(visit, LEFT))).toBe(true);
  expect(isActive(reported(visit))).toBe(true);
  expect(isActive(leave(reported(visit), LEFT))).toBe(false);
  expect(isActive(reported(leave(visit, LEFT), LEFT + MIN))).toBe(false);
  expect(isActive(markMissed(reported(visit), LEFT))).toBe(false);

  // A new visit only once the report of the one before is saved.
  expect(canArrive(undefined)).toBe(true);
  expect(canArrive(visit)).toBe(false);
  expect(canArrive(leave(visit, LEFT))).toBe(false);
  expect(canArrive(reported(visit))).toBe(true);
});

test("a visit open for too long can no longer say when they left", () => {
  const visit = arrived();
  expect(visitIsStale(visit, ARRIVED + 2 * 60 * MIN)).toBe(false);
  expect(visitIsStale(visit, ARRIVED + STALE_AFTER_MS + MIN)).toBe(true);
  // Not once it ended, however long ago.
  const later = ARRIVED + 3 * STALE_AFTER_MS;
  expect(visitIsStale(leave(visit, LEFT), later)).toBe(false);
  expect(visitIsStale(markMissed(visit, later), later)).toBe(false);
  expect(visitIsStale(discard(visit, LEFT), later)).toBe(false);
});

test("the server is told the clock whenever it moved since it last heard", () => {
  const visit = arrived();
  expect(syncWork(visit, ARRIVED)).toEqual({ facts: true, report: false, remove: false });
  const told = sent(visit);
  expect(syncWork(told, ARRIVED)).toEqual({ facts: false, report: false, remove: false });
  expect(needsSync(told)).toBe(false);

  // "Terminar visita" while the arrival was still going up: what was sent is the visit
  // as it was then, so the departure is still to send.
  const left = leave({ ...visit, sentFacts: factsKey(visit) }, LEFT);
  expect(factsPending(left)).toBe(true);
  expect(isWaiting(left)).toBe(true);
  // And again when the phone finds where they left from.
  const located = withLeftLocation(sent(left), THERE);
  expect(factsPending(located)).toBe(true);
  expect(factsPending(sent(located))).toBe(false);
});

test("the phone lets go of a visit only once the server has all of it", () => {
  const done = withLeftLocation(leave(reported(arrived()), LEFT), THERE);
  expect(syncWork(done, LEFT)).toEqual({ facts: true, report: true, remove: false });
  expect(needsSync(done)).toBe(true);
  expect(syncWork(sent(done), LEFT)).toEqual({ facts: false, report: false, remove: true });

  // Still there with the report saved: it is up, but "Terminar visita" is yet to come.
  const inVisit = sent(reported(arrived()));
  expect(syncWork(inVisit, LEFT)).toEqual({ facts: false, report: false, remove: false });
  expect(needsSync(inVisit)).toBe(false);

  // Just left: the position may still arrive, so the visit waits a moment for it.
  const justLeft = sent(leave(reported(arrived()), LEFT));
  expect(syncWork(justLeft, LEFT + 1000).remove).toBe(false);
  expect(needsSync(justLeft)).toBe(true);
  expect(syncWork(justLeft, LEFT + LEFT_LOCATION_WAIT_MS + 1).remove).toBe(true);
  expect(syncWork(sent(markMissed(reported(arrived()), LEFT)), LEFT).remove).toBe(true);
  expect(syncWork(sent(discard(arrived(), LEFT)), LEFT).remove).toBe(true);
});

test("a report the server rejected waits for a retry without holding back the clock", () => {
  const rejected: LocalVisit = { ...sent(arrived()), ...reported(arrived()), error: "El monto no es válido." };
  expect(syncWork({ ...rejected, sentFacts: factsKey(rejected) }, LEFT)).toEqual({
    facts: false,
    report: false,
    remove: false,
  });
  expect(needsSync({ ...rejected, sentFacts: factsKey(rejected) })).toBe(false);

  const left = leave({ ...rejected, sentFacts: factsKey(rejected) }, LEFT);
  expect(syncWork(left, LEFT + LEFT_LOCATION_WAIT_MS + 1)).toEqual({ facts: true, report: false, remove: false });
  expect(needsSync(left)).toBe(true);
  // Told the departure, it is kept until the report goes up too.
  const told = { ...left, sentFacts: factsKey(left) };
  expect(syncWork(told, LEFT + LEFT_LOCATION_WAIT_MS + 1).remove).toBe(false);
  expect(isWaiting(told)).toBe(true);
  // "Reintentar" clears the error.
  expect(syncWork({ ...told, error: undefined }, LEFT).report).toBe(true);
});

test("the report goes up with the clock, the photos' ids and only its result's answers", () => {
  // The salesperson chose "pedido", typed an amount, then changed their mind.
  const leftovers = { orderAmount: "1,800.50", rejectionReason: "precio" as const };
  const visit = leave(
    reported(arrived({ clientId: "client1" as Id<"clients"> }), ARRIVED + 10 * MIN, leftovers),
    LEFT,
  );
  const uploaded: LocalVisit = {
    ...visit,
    error: "x",
    uploads: {
      storefront: { photo: bytes("f"), photoId: storageId("s1") },
      card: { photo: bytes("t"), photoId: storageId("s2") },
    },
  };
  expect(visitReportArgs(uploaded)).toEqual({
    clientRequestId: "visit-1",
    arrivedAt: ARRIVED,
    location: HERE,
    leftAt: LEFT,
    reportedAt: ARRIVED + 10 * MIN,
    clientId: "client1",
    clientName: "HOTEL NUEVO",
    type: "prospecto",
    storefrontPhotoId: "s1",
    cardPhotoId: "s2",
    contact: { name: "Ana López", role: "Compras", whatsapp: "987 123 4567" },
    result: "cotizacion",
    orderAmount: undefined,
    rejectionReason: undefined,
    nextStep: "Enviar cotización",
    followUpOn: "2026-12-10",
  });
  const noCard = { ...uploaded, uploads: { storefront: uploaded.uploads!.storefront } };
  expect(visitReportArgs(noCard)).not.toHaveProperty("cardPhotoId");

  expect(visitReportArgs({ ...uploaded, result: "pedido" })).toMatchObject({ orderAmount: 1800.5 });
  const no = visitReportArgs({ ...uploaded, result: "no_interesado" });
  expect(no).toMatchObject({ rejectionReason: "precio" });
  expect(no.orderAmount).toBeUndefined();
  expect(no.nextStep).toBeUndefined();
  expect(no.followUpOn).toBeUndefined();

  // After a rejection the photos go up again, in case they were the problem.
  expect(withoutUploads(uploaded.uploads)).toEqual({
    storefront: { photo: uploaded.uploads!.storefront.photo },
    card: { photo: uploaded.uploads!.card!.photo },
  });
  expect(withoutUploads(noCard.uploads)).toEqual({ storefront: { photo: noCard.uploads.storefront.photo } });
  expect(withoutUploads(undefined)).toBeUndefined();
});

test("arriving somewhere else says they left the place before, and waits for a report still owed", () => {
  const ELSEWHERE: CheckIn = { ...CHECK_IN, clientName: "OTRO HOTEL" };
  const next = (visits: LocalVisit[]) => arrival(visits, "user1", LEFT, ELSEWHERE, "visit-2");
  const second = newLocalVisit("user1", LEFT, ELSEWHERE, "visit-2");

  // Nothing on the phone: the visit starts.
  expect(arrival([], "user1", ARRIVED, CHECK_IN, "visit-1")).toEqual([arrived()]);

  // A visit without its report comes first, whether or not they left it: nothing is done.
  expect(next([arrived()])).toBeNull();
  expect(next([leave(arrived(), LEFT)])).toBeNull();

  // Reported while still there, and never tapped "Terminar visita": both are
  // saved together, the first one as left nobody knows when.
  const both = next([reported(arrived())])!;
  expect(both).toEqual([markMissed(reported(arrived()), LEFT), second]);
  expect(both[0].departureMissed).toBe(true);
  expect(both[0].leftAt).toBeUndefined();

  // A visit that is over, or discarded, is left as it is.
  expect(next([leave(reported(arrived()), LEFT)])).toEqual([second]);
  expect(next([discard(arrived(), ARRIVED + MIN)])).toEqual([second]);
});

test("the report of a visit is all of it that isn't the visit's own", () => {
  const draft: ReportDraft = { ...REPORT, result: "no_interesado", rejectionReason: "precio" };
  // As the wizard has it: left, the report filled in and not saved yet.
  const filled = leave(patchReport(arrived(), draft, ARRIVED + MIN), LEFT);
  expect(reportOf(filled)).toEqual(draft);

  // Nothing of the clock, the client or the upload gets into it.
  const client = "client1" as Id<"clients">;
  const everything: LocalVisit = {
    ...withLeftLocation(leave(reported(arrived({ clientId: client })), LEFT), THERE),
    sentFacts: "x",
    reportSent: true,
    error: "x",
  };
  expect(Object.keys(reportOf(everything)).sort()).toEqual(Object.keys(REPORT).sort());
  expect(Object.keys(reportOf(markMissed(discard(arrived(), LEFT), LEFT))).sort()).toEqual(
    Object.keys(emptyReport()).sort(),
  );
});
