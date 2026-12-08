import { Outlet } from "react-router-dom";
import type { Me } from "../lib/me";
import { useOnline } from "../lib/useOnline";
import { AppHeader, type Pending } from "./AppHeader";
import styles from "./FieldLayout.module.css";
import { CloudOffIcon } from "./Icons";

/**
 * The phone app of who works outside the office (a driver, a salesperson):
 * the header and, without signal, the notice that what they register is kept
 * on the phone. `pending` is what is waiting there to upload.
 */
export function FieldLayout({ me, pending }: { me: Me; pending: Pending }) {
  const online = useOnline();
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
