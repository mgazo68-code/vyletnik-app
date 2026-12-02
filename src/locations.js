import { useCallback, useEffect, useState } from 'react';
import { getLocations } from './api';
import { loadCached, saveCached } from './cache';

/**
 * Seznam lokalit pro výběr: hned z mezipaměti, pak čerstvý ze serveru.
 * Vrací { locations, error, savedAt (data z mezipaměti = offline), reload }.
 */
export function useLocations() {
  const [locations, setLocations] = useState([]);
  const [error, setError] = useState(null);
  const [savedAt, setSavedAt] = useState(null);

  const reload = useCallback(() => {
    setError(null);
    (async () => {
      const cached = await loadCached('locations');
      if (cached) {
        setLocations(cached.data);
        setSavedAt(cached.savedAt);
      }
      try {
        const list = await getLocations();
        setLocations(list);
        setSavedAt(null);
        saveCached('locations', list);
      } catch (e) {
        if (!cached) setError(e.message);
      }
    })();
  }, []);

  useEffect(reload, [reload]);
  return { locations, error, savedAt, reload };
}
