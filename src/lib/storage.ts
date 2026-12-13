import { useCallback, useEffect, useState } from 'react';
import type { Comp } from '../types';

const KEY = 'tft-toolkit:my-comps';

function read(): Comp[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function useMyComps() {
  const [comps, setComps] = useState<Comp[]>(read);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === KEY && setComps(read());
    const onLocal = () => setComps(read());
    window.addEventListener('storage', onStorage);
    window.addEventListener('tft-my-comps', onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('tft-my-comps', onLocal);
    };
  }, []);

  const save = useCallback((next: Comp[]) => {
    localStorage.setItem(KEY, JSON.stringify(next));
    setComps(next);
    window.dispatchEvent(new Event('tft-my-comps'));
  }, []);

  const upsert = useCallback((c: Comp) => {
    const cur = read();
    const i = cur.findIndex((x) => x.id === c.id);
    if (i >= 0) cur[i] = c;
    else cur.unshift(c);
    save(cur);
  }, [save]);

  const remove = useCallback((id: string) => save(read().filter((c) => c.id !== id)), [save]);

  return { comps, upsert, remove, replaceAll: save };
}

const FAV_KEY = 'tft-toolkit:favorites';

function readFav(): Comp[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function useFavorites() {
  const [favs, setFavs] = useState<Comp[]>(readFav);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === FAV_KEY && setFavs(readFav());
    const onLocal = () => setFavs(readFav());
    window.addEventListener('storage', onStorage);
    window.addEventListener('tft-favorites', onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('tft-favorites', onLocal);
    };
  }, []);

  const save = useCallback((next: Comp[]) => {
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
    setFavs(next);
    window.dispatchEvent(new Event('tft-favorites'));
  }, []);

  const isFav = useCallback((id: string) => favs.some((c) => c.id === id), [favs]);
  const toggle = useCallback(
    (c: Comp) => {
      const cur = readFav();
      save(cur.some((x) => x.id === c.id) ? cur.filter((x) => x.id !== c.id) : [{ ...c }, ...cur]);
    },
    [save],
  );

  return { favs, isFav, toggle, replaceAll: save };
}
