import { FlagClient } from '@flags/sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  API_URL,
  ApiError,
  type Flag,
  type FlagPatch,
  type Sandbox,
} from './api.ts';

const STORAGE_KEY = 'feature-flags.sandbox';

function stored(): Sandbox | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

// A free host can take up to a minute to wake, and its proxy may answer 5xx
// or drop the connection meanwhile. Retry those; give up at once on a 4xx.
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      const retryable = !(error instanceof ApiError) || error.status >= 500;
      if (!retryable || attempt >= 30) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

// Every visitor gets a project of their own, remembered in localStorage.
export function useSandbox() {
  const [sandbox, setSandbox] = useState<Sandbox | null>(null);
  const [flags, setFlagsState] = useState<Flag[]>([]);
  const [client, setClient] = useState<FlagClient | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  // saves run one at a time and need the newest version, hence the ref
  const flagsRef = useRef<Flag[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const saving = useRef(0);

  const setFlags = useCallback((update: (flags: Flag[]) => Flag[]) => {
    flagsRef.current = update(flagsRef.current);
    setFlagsState(flagsRef.current);
  }, []);

  const start = useCallback(
    async (fresh: boolean) => {
      setError(null);
      try {
        const [next, list] = await patiently(async () => {
          let next = fresh ? null : stored();
          let list: Flag[] | null = null;
          if (next) {
            // the stored project may have been purged
            list = await api.flags(next.adminKey).catch((cause) => {
              if (cause instanceof ApiError && cause.status === 401)
                return null;
              throw cause;
            });
          }
          if (!next || !list) {
            next = await api.createSandbox();
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            list = await api.flags(next.adminKey);
          }
          return [next, list] as const;
        });
        setFlags(() => list);
        setSandbox(next);
      } catch (cause) {
        setError((cause as Error).message);
      }
    },
    [setFlags],
  );

  useEffect(() => {
    void start(false);
  }, [start]);

  useEffect(() => {
    if (!sandbox) return;
    const flagClient = new FlagClient({
      url: API_URL,
      clientKey: sandbox.clientKey,
    });
    setClient(flagClient);
    const stop = flagClient.onChange(() => {
      setUpdatedAt(new Date());
      // picks up edits made in another tab; skipped while our own saves are in flight
      if (saving.current === 0) {
        api
          .flags(sandbox.adminKey)
          .then((list) => saving.current === 0 && setFlags(() => list))
          .catch(() => undefined);
      }
    });
    return () => {
      stop();
      flagClient.close();
    };
  }, [sandbox, setFlags]);

  const dismissError = useCallback(() => setError(null), []);

  const replace = useCallback(
    (flag: Flag) =>
      setFlags((list) => list.map((f) => (f.key === flag.key ? flag : f))),
    [setFlags],
  );

  const save = useCallback(
    (key: string, patch: FlagPatch) => {
      if (!sandbox) return;
      setFlags((list) =>
        list.map((f) => (f.key === key ? { ...f, ...patch } : f)),
      );
      saving.current += 1;
      queue.current = queue.current.then(async () => {
        const current = flagsRef.current.find((f) => f.key === key);
        try {
          if (current) {
            replace(
              await api.update(sandbox.adminKey, key, patch, current.version),
            );
          }
        } catch (cause) {
          if (cause instanceof ApiError && cause.status === 409) {
            replace(cause.body.current);
            setError(
              'That flag was changed somewhere else. Showing the latest.',
            );
          } else {
            setError((cause as Error).message);
            const list = await api.flags(sandbox.adminKey).catch(() => null);
            if (list) setFlags(() => list);
          }
        } finally {
          saving.current -= 1;
        }
      });
    },
    [sandbox, setFlags, replace],
  );

  const create = useCallback(
    async (key: string, name: string) => {
      if (!sandbox) return;
      try {
        const flag = await api.create(sandbox.adminKey, { key, name });
        setFlags((list) => [...list.filter((f) => f.key !== key), flag]);
      } catch (cause) {
        setError((cause as Error).message);
      }
    },
    [sandbox, setFlags],
  );

  const remove = useCallback(
    async (key: string) => {
      if (!sandbox) return;
      try {
        await api.remove(sandbox.adminKey, key);
        setFlags((list) => list.filter((f) => f.key !== key));
      } catch (cause) {
        setError((cause as Error).message);
      }
    },
    [sandbox, setFlags],
  );

  return {
    sandbox,
    flags,
    client,
    updatedAt,
    error,
    dismissError,
    reset: () => start(true),
    save,
    create,
    remove,
  };
}
