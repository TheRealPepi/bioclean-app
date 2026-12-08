import { FieldLayout } from "../../components/FieldLayout";
import type { Me } from "../../lib/me";
import { useOutbox } from "../../lib/OutboxProvider";

export function DriverLayout({ me }: { me: Me }) {
  // What would stay on this phone if they signed out now.
  const waiting = useOutbox()?.items.length ?? 0;
  return <FieldLayout me={me} pending={{ count: waiting, one: "entrega", many: "entregas" }} />;
}
