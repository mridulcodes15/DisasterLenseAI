import { useState, useEffect, useCallback } from 'react';

export function useApi<T>(apiFunc: () => Promise<T>, dependencies: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await apiFunc();
      setData(result);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An unknown error occurred';
      setError(msg);
      console.warn('API call failed:', msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, [apiFunc]);

  useEffect(() => {
    let active = true;

    fetchData().then((result) => {
      if (!active && result) {
        // cleaned up
      }
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies);

  return { data, loading, error, setData, refetch: fetchData };
}
