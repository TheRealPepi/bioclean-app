import { Outlet } from "react-router-dom";
import { pendingWords } from "../lib/fieldHome";
import { isWaiting } from "../lib/localVisit";
import type { FieldWork, Me } from "../lib/me";
import { useOutbox } from "../lib/OutboxProvider";
import { useOnline } from "../lib/useOnline";
import { useVisitsOutbox } from "../lib/VisitsOutboxProvider";
import { AppHeader } from "./AppHeader";
import styles from "./FieldLayout.module.css";
import { CloudOffIcon } from "./Icons";

/**
 * The phone app of who works outside the office (a driver, a salesperson, or
 * who does both: `work`): the header and, without signal, the notice that
 * what they register is kept on the phone.
 */
export function FieldLayout({ me, work }: { me: Me; work: FieldWork }) {
  const online = useOnline();
  // What would stay on this phone if they signed out now. Each is only there
  // for who does that work.
  const deliveries = useOutbox();
  const visits = useVisitsOutbox();
  const waiting =
    (deliveries?.items.length ?? 0) +
    (visits?.waiting.length ?? 0) +
    (visits?.active && isWaiting(visits.active) ? 1 : 0);
  const pending = { count: waiting, ...pendingWords(work) };
  return (
    <>
      <AppHeader me={me} pending={pending} />
      {!online && (
        <div className={styles.offline} role="status">
          <CloudOffIcon size={18} />
          Sin señal · tus {pending.many} se guardan en el teléfono
        </div>
      )}
      <main>
        <Outlet />
      </main>
    </>
  );
}
