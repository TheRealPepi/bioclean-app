import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { ROUTE_KINDS } from "./lib/routes";
import { VISIT_REJECTIONS, VISIT_RESULTS, VISIT_TYPES } from "./lib/visits";

/** One of these strings. The lists are in `lib/`, with the rules the phone shares. */
const oneOf = <T extends string>(values: readonly T[]) =>
  v.union(...values.map((value) => v.literal(value)));

export const deliveryStatus = v.union(
  v.literal("exitosa"),
  v.literal("faltante"),
  v.literal("cambio_mercancia"),
  v.literal("cambio_factura"),
  v.literal("no_recibido"),
);

export const paymentType = v.union(v.literal("pagado"), v.literal("credito"));

/**
 * Where a delivery's location came from:
 * - guardada: the client's saved location (the driver confirmed it, or was there).
 * - modificada: the driver captured a different point for this delivery only.
 * - nueva: the client had no saved location; this one became it.
 */
export const locationSource = v.union(
  v.literal("guardada"),
  v.literal("modificada"),
  v.literal("nueva"),
);

/** Where a client gets payment reminders. Not set = no reminders. */
export const notifyChannel = v.union(
  v.literal("email"),
  v.literal("whatsapp"),
  v.literal("ambos"),
);

export const reminderChannel = v.union(v.literal("email"), v.literal("whatsapp"));

/**
 * - semana_antes: the payment deadline is within a week.
 * - vencimiento: the deadline is today (or was in the last few days, if an
 *   earlier attempt failed).
 * - prueba: sent by the admin from the client's settings.
 */
export const reminderKind = v.union(
  v.literal("semana_antes"),
  v.literal("vencimiento"),
  v.literal("prueba"),
);

/**
 * Set on a factura whose number was already in an earlier delivery:
 * - seguimiento: the driver confirmed it follows up that delivery.
 * - posible_duplicado: nobody confirmed it (registered without signal, or two
 *   drivers registered it at the same time), so the office should check it.
 */
export const invoiceRepeat = v.union(v.literal("seguimiento"), v.literal("posible_duplicado"));

export const locationObj = v.object({
  lat: v.number(),
  lng: v.number(),
  accuracy: v.optional(v.number()),
});

/** One stop of a route. Name and location are copied from the client when the route is created. */
export const routeStop = v.object({
  clientId: v.id("clients"),
  clientName: v.string(),
  location: locationObj,
  // The office chose this location for this route: it isn't the client's saved one.
  customLocation: v.optional(v.boolean()),
});

/** What a member can do in their company (see `convex/lib/access.ts`). */
export const memberRole = v.union(
  v.literal("owner"),
  v.literal("admin"),
  v.literal("office"),
  v.literal("driver"),
  v.literal("sales"),
  // Both of the above: delivers and visits.
  v.literal("driverSales"),
);

/** What is done at each stop of a route (see `convex/lib/routes.ts`). */
export const routeKind = oneOf(ROUTE_KINDS);

/** Who the salesperson went to see. */
export const visitType = oneOf(VISIT_TYPES);

/**
 * How a visit ended:
 * - pedido: took an order (with its amount).
 * - cotizacion: they asked for a quote.
 * - muestra: a sample was left.
 * - volver: visit again.
 * - no_interesado: not interested (with the reason).
 */
export const visitResult = oneOf(VISIT_RESULTS);

/** Why they weren't interested. */
export const visitRejection = oneOf(VISIT_REJECTIONS);

/** Where a company delivers: address search stays inside `bounds`, maps open on `center`. */
export const serviceArea = v.object({
  center: v.object({ lat: v.number(), lng: v.number() }),
  bounds: v.object({
    west: v.number(),
    south: v.number(),
    east: v.number(),
    north: v.number(),
  }),
});

/** How a company sends its payment reminders. */
export const companyReminders = v.object({
  // First delivery day ("YYYY-MM-DD") that gets reminders. Not set = reminders off.
  startDate: v.optional(v.string()),
  // The sender is `fromName <fromLocalPart@senderDomain>`.
  fromName: v.optional(v.string()),
  fromLocalPart: v.optional(v.string()),
  replyTo: v.optional(v.string()),
  // The token is in `companySecrets`.
  whatsapp: v.optional(
    v.object({
      phoneNumberId: v.string(),
      templateVencimiento: v.optional(v.string()),
      templateProximo: v.optional(v.string()),
      lang: v.optional(v.string()),
    }),
  ),
});

// The company a row belongs to. Every function reads and writes only the rows
// of the caller's company (see `convex/lib/access.ts`).
const companyId = v.id("companies");

export default defineSchema({
  ...authTables,

  companies: defineTable({
    name: v.string(),
    // IANA zone ("America/Cancun"): days and deadlines are in the company's time.
    timeZone: v.string(),
    // Added to WhatsApp numbers written without one ("52").
    phoneCountryCode: v.string(),
    // Line under the company name in reminder emails.
    tagline: v.optional(v.string()),
    // Shown in the app's header. The file is a PNG or a JPEG that passed the
    // rules of `lib/logo.ts`, at the size given here (see `companies.setLogo`).
    logo: v.optional(
      v.object({ storageId: v.id("_storage"), width: v.number(), height: v.number() }),
    ),
    // Where routes start (the warehouse).
    base: v.optional(locationObj),
    serviceArea: v.optional(serviceArea),
    // Email domain verified for this company in Resend. Never set from the
    // app: a company must not be able to send as another one's domain.
    senderDomain: v.optional(v.string()),
    reminders: v.optional(companyReminders),
    // Local day ("YYYY-MM-DD") of the last reminders run.
    remindersLastRunOn: v.optional(v.string()),
  }),

  // Apart from `companies` so no query returns them by accident.
  companySecrets: defineTable({
    companyId: v.id("companies"),
    whatsappToken: v.optional(v.string()),
  }).index("by_company", ["companyId"]),

  // Who can use the app: an email (of a Google account) with a role in one
  // company. An email is in at most one company.
  members: defineTable({
    companyId: v.id("companies"),
    // Trimmed and lowercased.
    email: v.string(),
    role: memberRole,
    addedBy: v.optional(v.id("users")),
  })
    .index("by_email", ["email"])
    .index("by_company", ["companyId"]),

  // A route the office planned for one driver or one salesperson. Whether a
  // stop is done is not stored: it's worked out from the deliveries (or the
  // visits) made after the route was created (see `convex/routes.ts`).
  routes: defineTable({
    companyId,
    // Who the route is for. Named from when only drivers had routes.
    driverId: v.id("users"),
    driverName: v.string(),
    // What is done at each stop: what that person's role does or, for someone
    // who both delivers and visits, what the office chose. Absent on routes
    // from before salespeople had them: deliveries.
    kind: v.optional(routeKind),
    // In visit order.
    stops: v.array(routeStop),
    // The base when the route was created.
    base: v.optional(locationObj),
    returnToBase: v.boolean(),
    // Its driver or salesperson stops seeing the route after this; a daily job deletes it later.
    expiresAt: v.number(),
  })
    .index("by_expires", ["expiresAt"])
    .index("by_company", ["companyId"])
    .index("by_company_driver", ["companyId", "driverId", "expiresAt"]),

  clients: defineTable({
    companyId,
    // Display name, uppercased and whitespace-collapsed.
    name: v.string(),
    // Accent/punctuation-insensitive key used to detect duplicates.
    normalizedName: v.string(),
    deliveryCount: v.number(),
    lastDeliveryAt: v.optional(v.number()),
    // Usual delivery location, shown to the driver to confirm or modify.
    location: v.optional(locationObj),
    // Payment reminders (office only: never returned to drivers nor to
    // salespeople, see `clients.list` and `clients.listForVisits`).
    email: v.optional(v.string()),
    // Digits only, with country code and no "+": "529871234567".
    whatsapp: v.optional(v.string()),
    // Days between the delivery and the payment deadline of a "credito" delivery.
    creditDays: v.optional(v.number()),
    notifyBy: v.optional(notifyChannel),
    // Added by a salesperson and never delivered to nor sold to yet: drivers
    // don't see it. Not set = a client.
    prospect: v.optional(v.boolean()),
    // What the office keeps about the client on its page (`clients.updateDetails`).
    // Office only, like the payment data: who to ask for and how to reach them.
    contactName: v.optional(v.string()),
    // Digits only, with country code and no "+", like `whatsapp`.
    phone: v.optional(v.string()),
    // As written: the saved `location` is what the maps use.
    address: v.optional(v.string()),
    notes: v.optional(v.string()),
  })
    .index("by_company_normalized", ["companyId", "normalizedName"]),

  vehicles: defineTable({
    companyId,
    name: v.string(),
    normalizedName: v.string(),
    // Removed vehicles are archived so past deliveries keep them.
    active: v.boolean(),
  })
    .index("by_company_normalized", ["companyId", "normalizedName"]),

  // One row per factura number, so the duplicate warning can find any number
  // of a delivery with several facturas (arrays can't be indexed).
  invoiceNumbers: defineTable({
    companyId,
    number: v.string(),
    deliveryId: v.id("deliveries"),
  }).index("by_company_number", ["companyId", "number"]),

  deliveries: defineTable({
    companyId,
    clientId: v.id("clients"),
    clientName: v.string(),
    // Every factura number joined with ", " (used for display and search).
    invoiceNumber: v.string(),
    invoices: v.optional(
      v.array(
        v.object({
          number: v.string(),
          photoId: v.id("_storage"),
          repeat: v.optional(invoiceRepeat),
          // The latest earlier delivery with the same number, if there was one.
          previousDeliveryId: v.optional(v.id("deliveries")),
        }),
      ),
    ),
    // Only deliveries from before several facturas were allowed.
    invoicePhotoId: v.optional(v.id("_storage")),
    receiverPhotoId: v.id("_storage"),
    // Only deliveries from before several photos of the goods were allowed.
    goodsPhotoId: v.optional(v.id("_storage")),
    goodsPhotoIds: v.optional(v.array(v.id("_storage"))),
    location: locationObj,
    locationSource: v.optional(locationSource),
    // GPS position of the driver taken in the background when they confirmed
    // the client's saved location, as proof they were there.
    driverPosition: v.optional(locationObj),
    vehicleId: v.optional(v.id("vehicles")),
    vehicleName: v.optional(v.string()),
    payment: v.optional(paymentType),
    // When an admin marked a "credito" delivery as paid.
    paidAt: v.optional(v.number()),
    // Reminders already sent for this delivery, as "<kind>:<channel>"
    // (e.g. "vencimiento:email"), so none is sent twice.
    reminded: v.optional(v.array(v.string())),
    status: deliveryStatus,
    // The driver's notes (optional).
    notes: v.string(),
    // What the client wrote happened, when they chose a problem. Only from
    // older app versions: now the client just picks the problem, right before
    // signing.
    clientNotes: v.optional(v.string()),
    // The client's finger-drawn signature (a trimmed transparent PNG), made on
    // a screen showing the facturas, payment and driver's notes it agrees to,
    // and confirming the status the client chose just above.
    // Saved in the same mutation as the rest, and nothing signed can be edited
    // afterwards: any future edit of those fields must remove it.
    // Required by the app; missing only on deliveries from before signatures.
    signature: v.optional(
      v.object({
        photoId: v.id("_storage"),
        signedAt: v.number(),
      }),
    ),
    driverId: v.id("users"),
    driverName: v.string(),
    // When the driver recorded it on the phone. Can be earlier than
    // _creationTime if it was saved without signal and uploaded later.
    deliveredAt: v.optional(v.number()),
    // Random id generated on the phone so a retried upload never creates the
    // same delivery twice.
    clientRequestId: v.optional(v.string()),
  })
    // These three are only read with an id that was already checked to be the
    // company's (a client or a vehicle), or to find a retried upload.
    .index("by_client", ["clientId", "deliveredAt"])
    .index("by_vehicle", ["vehicleId"])
    .index("by_client_request", ["clientRequestId"])
    .index("by_company_driver", ["companyId", "driverId", "deliveredAt"])
    .index("by_company_delivered", ["companyId", "deliveredAt"])
    .index("by_company_invoice", ["companyId", "invoiceNumber"]),

  // Log of every payment reminder sent (or that failed), shown to the admin.
  reminders: defineTable({
    companyId,
    clientId: v.id("clients"),
    kind: reminderKind,
    channel: reminderChannel,
    // Email address or WhatsApp number it was sent to.
    to: v.string(),
    // Payment deadline the message was about ("YYYY-MM-DD").
    dueDate: v.string(),
    deliveryIds: v.array(v.id("deliveries")),
    invoiceNumbers: v.array(v.string()),
    status: v.union(v.literal("enviado"), v.literal("error")),
    error: v.optional(v.string()),
  })
    .index("by_client", ["clientId"])
    .index("by_company", ["companyId"]),

  // A salesperson's visit to a client or prospect. It is created when they
  // confirm they arrived and then only gains facts: the departure ("Terminar visita"), the report
  // (who they saw and how it went) or a discard. A fact, once saved, never
  // changes; what the visit is at any moment (`visitStatus`) is worked out
  // from which facts it has.
  visits: defineTable({
    companyId,
    salespersonId: v.id("users"),
    salespersonName: v.string(),
    // When they confirmed the arrival on the phone. Can be earlier than
    // _creationTime if it was saved without signal and uploaded later.
    arrivedAt: v.number(),
    // GPS position taken on arriving. Only in visits from before the check-in
    // took the storefront photo instead.
    location: v.optional(locationObj),
    // When they tapped "Terminar visita", and where the phone was after it, as
    // proof they were there: the first thing the report asks for, and sent
    // with it. Missing when the departure was, or if it was invalid.
    leftAt: v.optional(v.number()),
    leftLocation: v.optional(locationObj),
    // Only ever `true`, and never with `leftAt`: they left without tapping
    // "Terminar visita", so nobody knows when.
    departureMissed: v.optional(v.boolean()),
    // When the salesperson discarded it (a tap by mistake, nobody there…).
    discardedAt: v.optional(v.number()),
    // Who they said they were visiting when they arrived; the report then
    // settles it (a new name becomes a prospect only then).
    clientId: v.optional(v.id("clients")),
    clientName: v.optional(v.string()),
    type: v.optional(visitType),
    // When they saved the report on the phone. Everything below is the report:
    // set together with this, and never changed afterwards. (Renaming or
    // merging the client does rewrite `clientId` and `clientName` above.)
    reportedAt: v.optional(v.number()),
    // The storefront or its sign, taken with the camera on arriving (in the
    // check-in), as proof they were there. It comes with the report.
    storefrontPhotoId: v.optional(v.id("_storage")),
    // The business card of who they spoke with, if they had one.
    cardPhotoId: v.optional(v.id("_storage")),
    contact: v.optional(
      v.object({
        name: v.string(),
        // Their job ("Dueño", "Compras"…).
        role: v.string(),
        // Digits only, with country code and no "+", like a client's.
        whatsapp: v.optional(v.string()),
      }),
    ),
    result: v.optional(visitResult),
    // Only with "pedido".
    orderAmount: v.optional(v.number()),
    // Only with "no_interesado".
    rejectionReason: v.optional(visitRejection),
    // What comes next and the day to do it ("YYYY-MM-DD", in the company's
    // time). Both set, except with "no_interesado".
    nextStep: v.optional(v.string()),
    followUpOn: v.optional(v.string()),
    // Random id generated on the phone on arriving: everything the phone later
    // sends about the visit carries it, so it always lands on the same row.
    clientRequestId: v.string(),
  })
    .index("by_company_arrived", ["companyId", "arrivedAt"])
    .index("by_company_salesperson", ["companyId", "salespersonId", "arrivedAt"])
    .index("by_company_request", ["companyId", "salespersonId", "clientRequestId"])
    // Only read with a client id that was already checked to be the company's.
    .index("by_client", ["clientId", "arrivedAt"])
    // Not read yet: for the lists of follow-ups due (of the company, of one
    // salesperson). Whoever reads them must skip the discarded visits.
    .index("by_company_followup", ["companyId", "followUpOn"])
    .index("by_company_salesperson_followup", ["companyId", "salespersonId", "followUpOn"]),
});
