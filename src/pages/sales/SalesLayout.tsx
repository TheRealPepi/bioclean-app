import { FieldLayout } from "../../components/FieldLayout";
import { isWaiting } from "../../lib/localVisit";
import type { Me } from "../../lib/me";
import { useVisitsOutbox } from "../../lib/VisitsOutboxProvider";

export function SalesLayout({ me }: { me: Me }) {
  const outbox = useVisitsOutbox();
  // What would stay on this phone if they signed out now.
  const waiting =
    (outbox?.waiting.length ?? 0) + (outbox?.active && isWaiting(outbox.active) ? 1 : 0);
  return <FieldLayout me={me} pending={{ count: waiting, one: "visita", many: "visitas" }} />;
}
