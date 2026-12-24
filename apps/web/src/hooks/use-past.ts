import { useEffect, useState } from 'react';

/** setTimeout's longest wait; a moment further off is not watched. */
const LONGEST_TIMEOUT = 2 ** 31 - 1;

/** Whether the moment has gone by, turning true by itself when it does. */
export function usePast(at: number | null): boolean {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (at === null) return;
    const wait = at - Date.now();
    if (wait <= 0 || wait > LONGEST_TIMEOUT) return;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [at]);
  return at !== null && at <= Date.now();
}
