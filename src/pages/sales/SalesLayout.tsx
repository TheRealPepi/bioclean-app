import { Outlet } from "react-router-dom";
import { AppHeader } from "../../components/AppHeader";
import { CloudOffIcon } from "../../components/Icons";
import { isWaiting } from "../../lib/localVisit";
import type { Me } from "../../lib/me";
import { useOnline } from "../../lib/useOnline";
import { useVisitsOutbox } from "../../lib/VisitsOutboxProvider";
import styles from "../driver/DriverLayout.module.css";

export function SalesLayout({ me }: { me: Me }) {
  const online = useOnline();
  const outbox = useVisitsOutbox();
  // What would stay on this phone if they signed out now.
  const waiting =
    (outbox?.waiting.length ?? 0) + (outbox?.active && isWaiting(outbox.active) ? 1 : 0);
  return (
    <>
      <AppHeader me={me} pending={{ count: waiting, one: "visita", many: "visitas" }} />
      {!online && (
        <div className={styles.offline} role="status">
          <CloudOffIcon size={18} />
          Sin señal · tus visitas se guardan en el teléfono
        </div>
      )}
      <main>
        <Outlet />
      </main>
    </>
  );
}
