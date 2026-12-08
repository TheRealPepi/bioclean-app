import { useQuery } from "convex/react";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { useEffect, useMemo } from "react";
import { readCache, writeCache } from "./offlineCache";

/**
 * `useQuery` that remembers its last result under `cacheKey` and returns it
 * while the live result isn't available (no signal, or still connecting).
 * With "skip" it asks nothing and returns nothing: for a query the user isn't
 * allowed to make, which would otherwise fail the whole screen.
 */
export function useCachedQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: Query["_args"] | "skip",
  cacheKey: string,
): FunctionReturnType<Query> | undefined {
  const skip = args === "skip";
  const live = useQuery(query, args);
  const cached = useMemo(
    () => (skip ? undefined : readCache<FunctionReturnType<Query>>(cacheKey)),
    [cacheKey, skip],
  );
  useEffect(() => {
    if (live !== undefined) writeCache(cacheKey, live);
  }, [live, cacheKey]);
  return live ?? cached;
}
