import { useRef } from "react";

/** `value`, or the last one there was while it is loading again (undefined): a list doesn't blink when its filters change. */
export function useKeepPrevious<T>(value: T | undefined): T | undefined {
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  return value ?? last.current;
}
