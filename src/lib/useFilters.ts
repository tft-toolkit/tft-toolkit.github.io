import { useLayoutEffect, useState } from 'react';
import { useNavigationType, useSearchParams } from 'react-router-dom';

export function useFilters() {
  const [params, setParams] = useSearchParams();
  const action = useNavigationType();
  const [filters, setFilters] = useState(params);

  useLayoutEffect(() => {
    if (action !== 'REPLACE') setFilters(params);
  }, [action, params]);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(filters);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setFilters(next);
    setParams(next, { replace: true });
  };

  return [filters, update] as const;
}
