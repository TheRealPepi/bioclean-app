import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * The filters of a list live in its URL, so a list can be linked to and the
 * back button returns to it as it was. Returns the parameters and how to set
 * one (nothing, or "", takes it out); changing a filter doesn't add a step to
 * the browser's history.
 */
export function useParamUpdater() {
  const [params, setParams] = useSearchParams();
  const update = useCallback(
    (key: string, value: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [params, update] as const;
}
