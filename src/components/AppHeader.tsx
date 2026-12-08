import { useAuthActions } from "@convex-dev/auth/react";
import { NavLink } from "react-router-dom";
import { APP_NAME } from "../lib/brand";
import { ROLE_LABELS, type Me } from "../lib/me";
import { useOutbox } from "../lib/OutboxProvider";
import { useOnline } from "../lib/useOnline";
import styles from "./AppHeader.module.css";

type Tab = { to: string; label: string; end?: boolean };

/** What is saved on the phone and not uploaded yet, e.g. 2 "visitas". */
type Pending = { count: number; one: string; many: string };

export function AppHeader({
  me,
  tabs,
  pending,
}: {
  me: Me;
  tabs?: Tab[];
  /** Defaults to the driver's deliveries waiting to upload. */
  pending?: Pending;
}) {
  const { signOut } = useAuthActions();
  const online = useOnline();
  const deliveries = useOutbox()?.items.length ?? 0;
  const waiting = pending ?? { count: deliveries, one: "entrega", many: "entregas" };

  function handleSignOut() {
    // Signing out needs the server, and what is waiting on the phone only
    // uploads once this same person signs in again.
    if (!online) {
      alert("Necesitas señal para salir de la cuenta.");
      return;
    }
    if (
      waiting.count > 0 &&
      !confirm(
        `Tienes ${waiting.count} ${waiting.count === 1 ? waiting.one : waiting.many} sin subir. Se quedarán en este teléfono y se subirán cuando vuelvas a entrar con tu cuenta. ¿Salir de todos modos?`,
      )
    ) {
      return;
    }
    void signOut();
  }

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <div className={styles.top}>
          <div>
            <div className={styles.brand}>{me.company.name || APP_NAME}</div>
            <div className={styles.user}>
              {me.name.split(" ")[0]} · {ROLE_LABELS[me.memberRole]}
            </div>
          </div>
          <button type="button" className={styles.signOut} onClick={handleSignOut}>
            Salir
          </button>
        </div>
        {tabs && (
          <nav className={styles.tabs}>
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ""}`}
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}
