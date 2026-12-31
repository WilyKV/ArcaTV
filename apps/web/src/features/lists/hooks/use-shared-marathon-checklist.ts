import { MAX_SHARED_MARATHON_ITEMS } from '@arcatv/shared';
import { useEffect, useState } from 'react';

function readChecklist(storageKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null || raw.length > MAX_SHARED_MARATHON_ITEMS * 64) return new Set();
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values)) return new Set();
    return new Set(values.filter((value): value is string => typeof value === 'string').slice(0, MAX_SHARED_MARATHON_ITEMS));
  } catch {
    return new Set();
  }
}

export function useSharedMarathonChecklist(storageKey: string, itemKeys: readonly string[]) {
  const [checked, setChecked] = useState(() => readChecklist(storageKey));
  const [storageFailed, setStorageFailed] = useState(false);

  useEffect(() => {
    function sync(event: StorageEvent): void {
      if (event.key === storageKey || event.key === null) setChecked(readChecklist(storageKey));
    }

    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey]);

  function setWatched(itemKey: string, watched: boolean): void {
    const current = storageFailed ? checked : readChecklist(storageKey);
    const next = new Set(itemKeys.filter((key) => key === itemKey ? watched : current.has(key)));

    setChecked(next);
    try {
      if (next.size === 0) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify([...next]));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }

  return { checked, setWatched, storageFailed };
}
