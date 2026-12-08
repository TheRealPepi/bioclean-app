/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as clients from "../clients.js";
import type * as companies from "../companies.js";
import type * as crons from "../crons.js";
import type * as deliveries from "../deliveries.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_clientStatus from "../lib/clientStatus.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_due from "../lib/due.js";
import type * as lib_geo from "../lib/geo.js";
import type * as lib_logo from "../lib/logo.js";
import type * as lib_reminderEmail from "../lib/reminderEmail.js";
import type * as lib_routes from "../lib/routes.js";
import type * as lib_rows from "../lib/rows.js";
import type * as lib_sender from "../lib/sender.js";
import type * as lib_text from "../lib/text.js";
import type * as lib_visits from "../lib/visits.js";
import type * as members from "../members.js";
import type * as reminders from "../reminders.js";
import type * as routes from "../routes.js";
import type * as settings from "../settings.js";
import type * as users from "../users.js";
import type * as vehicles from "../vehicles.js";
import type * as visits from "../visits.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  clients: typeof clients;
  companies: typeof companies;
  crons: typeof crons;
  deliveries: typeof deliveries;
  http: typeof http;
  "lib/access": typeof lib_access;
  "lib/clientStatus": typeof lib_clientStatus;
  "lib/dates": typeof lib_dates;
  "lib/due": typeof lib_due;
  "lib/geo": typeof lib_geo;
  "lib/logo": typeof lib_logo;
  "lib/reminderEmail": typeof lib_reminderEmail;
  "lib/routes": typeof lib_routes;
  "lib/rows": typeof lib_rows;
  "lib/sender": typeof lib_sender;
  "lib/text": typeof lib_text;
  "lib/visits": typeof lib_visits;
  members: typeof members;
  reminders: typeof reminders;
  routes: typeof routes;
  settings: typeof settings;
  users: typeof users;
  vehicles: typeof vehicles;
  visits: typeof visits;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
