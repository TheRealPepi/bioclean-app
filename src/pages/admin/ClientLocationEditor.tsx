import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { AddressSearch } from "../../components/AddressSearch";
import { RouteMap, type MapClient } from "../../components/RouteMap";
import { CenteredSpinner } from "../../components/Spinner";
import { errorMessage } from "../../lib/errors";
import type { AdminClient } from "./ClientDialogs";
import styles from "./ClientPage.module.css";

type Point = { lat: number; lng: number };

// The map draws no route here. Always the same array: the map redraws its pins when it changes.
const NO_CLIENTS: MapClient[] = [];

/**
 * Where a client is, set by the office: found by address or by clicking the
 * map, and adjusted by dragging the pin. It is the location drivers are shown
 * to confirm, and the one routes use.
 */
export function ClientLocationEditor({
  client,
  onDone,
}: {
  client: Pick<AdminClient, "_id" | "name" | "location">;
  onDone: () => void;
}) {
  const settings = useQuery(api.settings.get);
  const setLocation = useMutation(api.clients.setLocation);
  const saved = client.location ? { lat: client.location.lat, lng: client.location.lng } : null;
  const [draft, setDraft] = useState<Point | null>(saved);
  const [focus, setFocus] = useState<Point | null>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The map reads the company's area only when it is created.
  if (settings === undefined) return <CenteredSpinner />;

  async function save() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      await setLocation({ clientId: client._id, location: draft });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  }

  return (
    <div className={styles.locationEditor}>
      <p className={styles.hint}>
        {draft
          ? "Arrastra el pin, haz clic en el punto exacto o busca la dirección."
          : "Busca la dirección o haz clic en el mapa donde está el cliente."}
      </p>
      <AddressSearch
        onSelect={(place) => {
          setDraft(place.location);
          setFocus(place.location);
        }}
        autoFocus={!draft}
        bounds={settings.serviceArea?.bounds}
      />
      <div className={styles.mapFrame}>
        <RouteMap
          label={`Mapa para ubicar a ${client.name}`}
          defaultCenter={settings.serviceArea?.center}
          base={null}
          stops={NO_CLIENTS}
          others={NO_CLIENTS}
          returnToBase={false}
          picking
          focus={focus}
          draft={draft}
          draftLabel=""
          onToggle={() => {}}
          onPick={setDraft}
        />
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!draft || saving}
          onClick={() => void save()}
        >
          Guardar ubicación
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDone} disabled={saving}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
