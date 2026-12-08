import type { FunctionArgs } from "convex/server";
import type { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { factsKey, syncWork, visitFacts, visitReportArgs, type LocalVisit } from "./localVisit";
import type { StoredPhoto } from "./outbox";

/** What uploading a visit needs from outside: the server and the phone's storage. */
export type VisitUploader = {
  /** `visits.record`. */
  record: (args: FunctionArgs<typeof api.visits.record>) => Promise<unknown>;
  /** `visits.report`. */
  report: (args: FunctionArgs<typeof api.visits.report>) => Promise<unknown>;
  uploadPhoto: (photo: StoredPhoto) => Promise<Id<"_storage">>;
  /** `updateLocalVisit`. */
  update: (id: string, change: (visit: LocalVisit) => LocalVisit) => Promise<unknown>;
};

/**
 * Sends the server what it is missing of `visit` (`syncWork`): the clock, and
 * then the report with its photos. Each thing that gets there is noted on the
 * phone at once, so an upload cut short goes on from where it was.
 */
export async function uploadVisit(visit: LocalVisit, now: number, to: VisitUploader): Promise<void> {
  const work = syncWork(visit, now);
  // What was sent, not what the visit is by the time the server answers:
  // a tap in between still has to go up.
  const sentFacts = factsKey(visit);
  if (work.facts) {
    await to.record(visitFacts(visit));
    await to.update(visit.id, (v) => ({ ...v, sentFacts }));
  }
  if (!work.report) return;

  // Each id is saved as soon as its photo is up, so a retry only uploads what's missing.
  let uploads = visit.uploads!;
  if (!uploads.storefront.photoId) {
    const photoId = await to.uploadPhoto(uploads.storefront.photo);
    uploads = { ...uploads, storefront: { ...uploads.storefront, photoId } };
    await to.update(visit.id, (v) => ({ ...v, uploads }));
  }
  if (uploads.card && !uploads.card.photoId) {
    const photoId = await to.uploadPhoto(uploads.card.photo);
    uploads = { ...uploads, card: { ...uploads.card, photoId } };
    await to.update(visit.id, (v) => ({ ...v, uploads }));
  }
  await to.report(visitReportArgs({ ...visit, uploads }));
  // The photos are on the server now: no need to keep them here.
  await to.update(visit.id, (v) => ({ ...v, reportSent: true, uploads: undefined, sentFacts }));
}
