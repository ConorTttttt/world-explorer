import { useCallback, useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Shared store backing every useStorage call.
 *
 * Each hook call used to keep its own useState copy that was only read from
 * AsyncStorage on mount. Tab screens stay mounted, so marking a country on the
 * Map tab never reached the Analytics tab's copy — the two drifted apart until
 * the app restarted. Keeping one value per key and notifying every subscriber
 * means all screens reading a key always agree.
 */
const cache = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();

/** Keys whose initial AsyncStorage read has finished. */
const loadedKeys = new Set<string>();
/** In-flight reads, so N mounted screens trigger one read, not N. */
const pendingReads = new Map<string, Promise<void>>();

function subscribe(key: string, onChange: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(onChange);
  return () => {
    set!.delete(onChange);
  };
}

function emit(key: string): void {
  listeners.get(key)?.forEach(fn => fn());
}

/**
 * Seeds the cache on first use and returns a referentially stable value.
 * Callers pass fresh literals (`[]`, `{}`) as initialValue, so returning that
 * argument directly would hand useSyncExternalStore a new reference on every
 * render and spin forever.
 */
function getOrSeed<T>(key: string, initialValue: T): T {
  if (!cache.has(key)) cache.set(key, initialValue);
  return cache.get(key) as T;
}

function write<T>(key: string, next: T): void {
  cache.set(key, next);
  emit(key);
  AsyncStorage.setItem(key, JSON.stringify(next)).catch(console.error);
}

/**
 * Re-reads the given keys from AsyncStorage into the shared cache and notifies
 * every subscriber. Anything that writes to AsyncStorage directly rather than
 * through a useStorage setter — the web-app import — has to call this, or
 * mounted screens keep rendering the pre-write cache.
 */
export async function refreshStorage(keys: string[]): Promise<void> {
  const pairs = await AsyncStorage.multiGet(keys);

  pairs.forEach(([key, value]) => {
    if (value !== null) {
      try {
        cache.set(key, JSON.parse(value));
      } catch (err) {
        console.error(err);
        return;
      }
    } else {
      // A selective replace can remove a key (for example old trip expenses).
      // Drop the cached value as well so mounted screens don't show stale data.
      cache.delete(key);
    }
    loadedKeys.add(key);
    emit(key);
  });
}

export function useStorage<T>(key: string, initialValue: T) {
  const storedValue = useSyncExternalStore(
    useCallback(onChange => subscribe(key, onChange), [key]),
    () => getOrSeed(key, initialValue)
  );

  const isLoaded = useSyncExternalStore(
    useCallback(onChange => subscribe(key, onChange), [key]),
    () => loadedKeys.has(key)
  );

  useEffect(() => {
    if (loadedKeys.has(key) || pendingReads.has(key)) return;

    const read = AsyncStorage.getItem(key)
      .then(item => {
        if (item !== null) cache.set(key, JSON.parse(item) as T);
      })
      .catch(console.error)
      .finally(() => {
        pendingReads.delete(key);
        loadedKeys.add(key);
        emit(key);
      });

    pendingReads.set(key, read);
  }, [key]);

  const setValue = useCallback(
    (value: T | ((prev: T) => T)) => {
      const apply = () => {
        const prev = getOrSeed(key, initialValue);
        write(key, typeof value === 'function' ? (value as (p: T) => T)(prev) : value);
      };

      // Until the first read lands, the cached value is just the empty seed —
      // writing it back would persist that over whatever is actually stored.
      // Queue behind the read so the update applies to the real data instead.
      const pending = pendingReads.get(key);
      if (pending) {
        pending.then(apply).catch(console.error);
        return;
      }

      apply();
    },
    // initialValue is only read when the key has never been seeded, so leaving
    // it out keeps the setter stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );

  return [storedValue, setValue, isLoaded] as const;
}
