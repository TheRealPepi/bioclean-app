import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { routeKind } from "../../../convex/lib/routes";
import { ClientListInfo } from "../../components/FieldHome";
import styles from "../../components/FieldHome.module.css";
import { CheckIcon } from "../../components/Icons";
import { InstallBanner } from "../../components/InstallBanner";
import { formatLongDate, isoDate } from "../../lib/dates";
import { doneToast, onPhone, type DoneState } from "../../lib/fieldHome";
import type { FieldWork, Me } from "../../lib/me";
import { useCachedQuery } from "../../lib/useCachedQuery";
import type { ClientListState } from "../../lib/useClientList";
import { useNow } from "../../lib/useNow";
import { useOnline } from "../../lib/useOnline";
import type { Vehicle } from "../../lib/useVehicleList";
import type { VisitClientListState } from "../../lib/useVisitClientList";
import {
  DeliveriesWaiting,
  DeliveryDraftCard,
  DeliveryRouteCard,
  NewDeliveryButton,
  TodaysDeliveries,
} from "../driver/DeliveryHome";
import {
  ActiveVisitCard,
  MyVisits,
  NewVisitButton,
  VisitRouteCard,
  VisitsWaiting,
} from "../sales/VisitHome";

/**
 * The day of who works on the phone: what they left halfway, the routes the
 * office planned for them, what is waiting to upload and what they did, with
 * the buttons to start a delivery or a visit. A driver sees the deliveries'
 * share, a salesperson the visits', and who does both sees both (`work`): the
 * two don't get in each other's way, so a delivery can be registered while a
 * visit is open.
 */
export function FieldHomePage({
  me,
  work,
  clientList,
  visitClientList,
  vehicles,
}: {
  me: Me;
  work: FieldWork;
  /** What a driver picks from; empty for who doesn't deliver. */
  clientList: ClientListState;
  vehicles: Vehicle[] | undefined;
  /** What a salesperson picks from; empty for who doesn't visit. */
  visitClientList: VisitClientListState;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const now = useNow(30_000);
  const today = isoDate(now);
  const both = work.deliver && work.visit;

  // Confirmation of what a wizard just saved.
  const [toast, setToast] = useState(() => doneToast(location.state as DoneState | null));
  useEffect(() => {
    if (!toast) return;
    if (location.state) navigate(".", { replace: true, state: null });
    const timer = setTimeout(() => setToast(null), toast.long ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [toast, location.state, navigate]);

  // Routes the office planned for them. Kept on the phone, and hidden here
  // once they expire (the server can't watch the clock) or if they are of
  // work that is no longer theirs (kept from before their role changed).
  const routes = useCachedQuery(api.routes.listMine, {}, `routes:${me._id}`);
  const activeRoutes = (routes ?? []).filter(
    (r) => r.expiresAt > now && (routeKind(r) === "visits" ? work.visit : work.deliver),
  );

  // The list they pick clients from: with the prospects for who visits. Who
  // does both needs both lists on the phone before leaving the signal.
  const picked = work.visit ? visitClientList : clientList;
  const lists = [...(work.deliver ? [clientList] : []), ...(work.visit ? [visitClientList] : [])];
  const onThePhone = lists.every((list) => list.clients !== undefined);
  const synced = lists.flatMap((list) => (list.syncedAt === undefined ? [] : [list.syncedAt]));

  return (
    <div className={`${styles.page} ${both ? styles.pageTwoButtons : ""}`}>
      <div className={styles.greeting}>
        <h1>Hola, {me.name.split(" ")[0]}</h1>
        <p>{formatLongDate(now)}</p>
        <ClientListInfo
          count={onThePhone ? picked.clients?.length : undefined}
          syncedAt={synced.length === lists.length ? Math.min(...synced) : undefined}
          online={online}
          today={today}
          describe={(count) =>
            onPhone(count, work.visit, work.deliver ? vehicles?.length : undefined)
          }
        />
      </div>

      <InstallBanner />

      {work.visit && <ActiveVisitCard />}
      {work.deliver && <DeliveryDraftCard me={me} />}

      {activeRoutes.map((route) =>
        routeKind(route) === "visits" ? (
          <VisitRouteCard key={route._id} route={route} named={both} />
        ) : (
          <DeliveryRouteCard key={route._id} me={me} route={route} named={both} />
        ),
      )}

      {work.deliver && <DeliveriesWaiting title={both ? "Entregas por subir" : undefined} />}
      {work.visit && <VisitsWaiting title={both ? "Visitas por subir" : undefined} />}

      {work.deliver && <TodaysDeliveries me={me} />}
      {work.visit && <MyVisits me={me} />}

      <div className={styles.fabs}>
        {work.visit && <NewVisitButton />}
        {work.deliver && <NewDeliveryButton />}
      </div>

      {toast && (
        <div className={styles.toast} role="status">
          <CheckIcon size={20} />
          {toast.text}
        </div>
      )}
    </div>
  );
}
