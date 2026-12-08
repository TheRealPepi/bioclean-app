import { useState } from "react";
import { errorMessage } from "./errors";

/**
 * What a dialog's "Guardar" needs: `saving` while it runs and, if it failed,
 * the `error` to show. When it works it stays `saving`: the dialog closes, and
 * until it does the button can't be tapped again.
 */
export function useSave() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  }

  return { saving, error, run };
}
