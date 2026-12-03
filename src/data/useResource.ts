import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useSharedState } from "../state/useSharedState";
import { useIndexedDB } from "../browser/useIndexedDB";
import { deepEqual } from "../utils/deepEqual";
import { deepClone } from "../utils/deepClone";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Configuration options for the `useResource` hook.
 *
 * @template T The type of data returned by the fetcher.
 */
export interface ResourceConfig<T> {
  /** Resource identifier; the registry key is namespace:key, or key when namespace is empty. */
  key: string;
  /** Fetches data using the supplied cancellation signal; obsolete responses are ignored. */
  fetcher: (signal: AbortSignal) => Promise<T>;

  /** Enables the automatic stale-data fetch effect (default true); manual methods and persistence remain available. */
  enabled?: boolean;
  /** Value or initializer used when constructing a controller; does not replace an existing key's live state. */
  initialData?: T | (() => T);
  /** Persistence adapter (default "memory"). false also uses the shared in-memory registry without persistence. */
  cache?: "memory" | "shared" | "indexeddb" | false;
  /** Prefix for the registry key (default "default"); an empty string disables the prefix. */
  namespace?: string;
  /** Settings for shared/IndexedDB cache writes; configure IndexedDB separately with createIndexedDB. */
  persist?: {
    /** Top-level object fields omitted from persisted copies, not from live data. */
    exclude?: (keyof T)[];
    /** IndexedDB object store (default "resources"). */
    store?: string;
  };

  /** Milliseconds before data is considered stale (default 0); not a polling interval. */
  staleTime?: number;
  /** Milliseconds to retain an unused controller (default 300000); capacity eviction may remove it sooner. */
  gcTime?: number;

  /** Retry count (default 0), or a predicate receiving the failure and number of retries already scheduled. */
  retry?: number | ((error: unknown, attempt: number) => boolean);
  /** Delay in ms or callback with a zero-based retry index; defaults to capped exponential backoff plus jitter. */
  retryDelay?: number | ((attempt: number) => number);

  /** Reserved configuration field; currently unused. Data is not carried across key changes by this option. */
  keepPreviousData?: boolean;

  /** Reserved configuration field; currently no focus listener or automatic focus refetch is installed. */
  refetchOnFocus?: boolean;
  /** Reserved configuration field; currently no reconnect listener or automatic reconnect refetch is installed. */
  refetchOnReconnect?: boolean;

  /** Reserved configuration field; use the returned resource.select() method instead. */
  selector?: (data: T | undefined) => unknown;
  /** Reserved configuration field; pass a comparator to resource.select() instead. */
  equalityFn?: (a: unknown, b: unknown) => boolean;

  /** Called with accepted fetch data after queued mutation patches have been applied. */
  onSuccess?: (data: T) => void;
  /** Called for a fetch failure after retries are exhausted; not for cache-removal failures. */
  onError?: (error: Error) => void;
  /** Receives the resulting optimistic value, despite the parameter name patch. */
  onMutate?: (patch: unknown) => void;
  /** Called by the explicit refresh() method before fetching. */
  onRefresh?: () => void;
  /** Called by invalidate() before refetching a subscribed resource. */
  onInvalidate?: () => void;
  /** Called before scheduling a retry with a one-based attempt and state error or a generic Retry error. */
  onRetry?: (attempt: number, error: Error) => void;
}

/** Live controller snapshot; timestamps are milliseconds since the Unix epoch. */
export interface ResourceState<T> {
  /** Current fetched, initial, cached, or optimistically updated data. */
  data: T | undefined;
  /** Most recently stored fetch/persistence error, if any. */
  error: Error | undefined;
  /** loading means fetching without data; refreshing means fetching while data remains visible. */
  status: "idle" | "loading" | "success" | "refreshing" | "error";
  /** Last accepted fetch, direct set, or cache adoption; null before those operations and after reset. */
  updatedAt: number | null;
  /** Controller initialization time when initialData was supplied; otherwise null. Preserved by clear/reset. */
  createdAt: number | null;
  /** Retries scheduled for the current fetch sequence; a fresh fetch starts at zero. */
  retryCount: number;
}

/**
 * The state and methods returned by the `useResource` hook.
 *
 * @template T The type of data managed by the resource.
 */
export interface Resource<T> extends ResourceState<T> {
  /** True only when status is loading, not during background refreshing. */
  loading: boolean;
  /** True when status is loading or refreshing. */
  fetching: boolean;
  /** Computed from updatedAt and this consumer's staleTime when read; does not schedule a render or fetch. */
  isStale: boolean;

  /** Manually fetches, calling onRefresh first. Normal fetch failures are stored in error. */
  refresh(): Promise<void>;
  /** Cancels pending work, marks data stale, and fetches immediately when subscribed, even if enabled is false. */
  invalidate(): void;
  /** Cancels pending work and clears live data/error to idle; leaves the persisted copy and createdAt unchanged. */
  reset(): void;
  /** Cancels pending work, discards queued mutations, sets live data, and writes through to the cache adapter. */
  set(value: T): void;
  /** Applies an updater to cloned live data and queues it for replay over the next accepted fetch result. */
  mutate(updater: (current: T | undefined) => T): void;
  /** Selects data during render; comparator defaults to deepEqual and can suppress data-only rerenders. */
  select<R>(selector: (data: T | undefined) => R, equalityFn?: (a: R, b: R) => boolean): R;

  /** @internal */
  __key: string;
}

type ConfigRef<T> = Omit<ResourceConfig<T>, "key" | "namespace" | "cache" | "staleTime" | "gcTime">;

type Subscription<T> = {
  listener: (nextState: ResourceState<T>, prevState: ResourceState<T>) => void;
  getConfig: () => ConfigRef<T>;
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

let registryMaxEntries = 200;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function configureResourceRegistry(options: { maxEntries?: number }) {
  if (options.maxEntries !== undefined) registryMaxEntries = options.maxEntries;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry = new Map<string, ResourceController<any>>();
let evictionScheduled = false;

function scheduleEviction() {
  if (registry.size <= registryMaxEntries || evictionScheduled) return;
  evictionScheduled = true;
  void Promise.resolve().then(() => {
    evictionScheduled = false;
    evictIfNecessary();
  });
}

function evictIfNecessary() {
  if (registry.size <= registryMaxEntries) return;

  for (const [key, ctrl] of registry.entries()) {
    if (ctrl.subscriberCount === 0) {
      registry.delete(key);
      ctrl.dispose();
      if (registry.size <= registryMaxEntries) break;
    }
  }
}

function getOrCreateController<T>(
  compositeKey: string,
  initialData?: T | (() => T)
): ResourceController<T> {
  if (!registry.has(compositeKey)) {
    registry.set(compositeKey, new ResourceController<T>(compositeKey, initialData));
  }
  return registry.get(compositeKey) as ResourceController<T>;
}

/** Test helper that disposes registered controllers and empties the registry; not exported by the package root. */
export function __resetResourceRegistryForTests() {
  for (const ctrl of registry.values()) {
    ctrl.dispose();
  }
  registry.clear();
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

function normalizeError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

class ResourceController<T> {
  key: string;
  state: ResourceState<T>;
  subscribers = new Set<Subscription<T>>();
  subscriberCount = 0;
  generation = 0;
  pendingMutations: Array<(current: T) => T> = [];
  gcTimer: ReturnType<typeof setTimeout> | null = null;
  retryTimer: ReturnType<typeof setTimeout> | null = null;
  abortController: AbortController | null = null;

  // Handlers registered by sub-controllers
  cacheWriter?: (value: T) => void;
  cacheClearer?: () => void | Promise<void>;
  private clearingCache = false;
  private cacheClearVersion = 0;
  cacheExcludes?: (keyof T)[];
  devFetcherString?: string;

  constructor(key: string, initialData?: T | (() => T)) {
    this.key = key;
    const resolvedInitial =
      typeof initialData === "function" ? (initialData as () => T)() : initialData;
    this.state = {
      data: resolvedInitial,
      error: undefined,
      status: "idle",
      updatedAt: null,
      createdAt: resolvedInitial !== undefined ? Date.now() : null,
      retryCount: 0,
    };
  }

  private notify(prevState: ResourceState<T>) {
    for (const sub of this.subscribers) {
      sub.listener(this.state, prevState);
    }
  }

  private getLatestConfig(): ConfigRef<T> | undefined {
    let last: ConfigRef<T> | undefined;
    for (const sub of this.subscribers) {
      last = sub.getConfig();
    }
    return last;
  }

  subscribe(sub: Subscription<T>, gcTime = 5 * 60 * 1000): () => void {
    if (this.gcTimer) {
      clearTimeout(this.gcTimer);
      this.gcTimer = null;
    }

    if (process.env.NODE_ENV !== "production") {
      const fetcherString = sub.getConfig().fetcher?.toString();
      if (this.devFetcherString && fetcherString && this.devFetcherString !== fetcherString) {
        console.warn(
          `useResource: Multiple components registered key "${this.key}" with different fetcher functions. ` +
            `This can lead to unpredictable data fetching. The first registered fetcher will be used.`
        );
      }
      if (!this.devFetcherString && fetcherString) {
        this.devFetcherString = fetcherString;
      }
    }

    this.subscribers.add(sub);
    this.subscriberCount++;
    scheduleEviction();

    return () => {
      if (!this.subscribers.delete(sub)) return;
      this.subscriberCount--;
      if (this.subscriberCount === 0) {
        this.scheduleGC(gcTime);
      }
    };
  }

  scheduleGC(gcTime: number) {
    if (this.gcTimer) clearTimeout(this.gcTimer);
    this.gcTimer = setTimeout(() => {
      this.gcTimer = null;
      if (this.subscriberCount > 0) return;
      if (registry.get(this.key) === this) {
        registry.delete(this.key);
      }
      this.dispose();
    }, gcTime);
  }

  /** Releases timers and pending work without deleting another controller's registry entry. */
  dispose() {
    if (this.gcTimer !== null) clearTimeout(this.gcTimer);
    this.gcTimer = null;
    this.cacheClearVersion++;
    this.clearingCache = false;
    this.cancelInFlight();
    this.pendingMutations = [];
    this.state = {
      ...this.state,
      status: this.state.data === undefined ? "idle" : "success",
      error: undefined,
      retryCount: 0,
    };
  }

  /** Clears persisted data and pending work without discarding mounted consumers' live state. */
  clear() {
    if (this.gcTimer !== null) clearTimeout(this.gcTimer);
    this.gcTimer = null;
    this.cancelInFlight();
    this.pendingMutations = [];
    this.clearingCache = true;
    const cacheClearVersion = ++this.cacheClearVersion;
    const generation = this.generation;
    // Keep existing data, timestamps, and settled state for backwards compatibility.
    // An aborted request cannot settle its own loading flags, so only settle those here.
    if (this.state.status === "loading" || this.state.status === "refreshing") {
      this.commit({
        status: this.state.data === undefined ? "idle" : "success",
        retryCount: 0,
      });
    }
    try {
      const removal = this.cacheClearer?.();
      void Promise.resolve(removal).then(
        () => {
          if (this.cacheClearVersion === cacheClearVersion) this.clearingCache = false;
        },
        (error: unknown) => {
          if (this.cacheClearVersion !== cacheClearVersion) return;
          this.clearingCache = false;
          if (this.generation === generation) {
            this.commit({ error: normalizeError(error), status: "error" });
          }
        }
      );
    } catch (error) {
      if (this.cacheClearVersion !== cacheClearVersion) return;
      this.clearingCache = false;
      if (this.generation === generation) {
        this.commit({ error: normalizeError(error), status: "error" });
      }
    }
  }

  commit(patch: Partial<ResourceState<T>>) {
    const prevState = this.state;
    this.state = { ...this.state, ...patch };
    this.notify(prevState);

    if (patch.data !== undefined && this.cacheWriter) {
      this.cacheWriter(this.stripForCache(patch.data));
    }
  }

  /** Returns the value as written to the persistent cache (with `persist.exclude` removed). */
  private stripForCache(data: T): T {
    if (!this.cacheExcludes || this.cacheExcludes.length === 0) return data;
    if (!data || typeof data !== "object" || Array.isArray(data)) return data;
    const copy = { ...data };
    for (const k of this.cacheExcludes) {
      delete copy[k];
    }
    return copy;
  }

  /**
   * True when `data` is just the cache copy of what we already hold (e.g. the echo of our own
   * write with `persist.exclude` fields stripped). Adopting it would delete those fields.
   */
  private isCacheEchoOfCurrent(data: T): boolean {
    return this.state.data !== undefined && deepEqual(this.stripForCache(this.state.data), data);
  }

  setFromCache(data: T) {
    if (this.clearingCache) return;
    // Only adopt cache if we haven't fetched fresher data
    if (
      this.state.updatedAt === null &&
      this.state.data !== data &&
      !this.isCacheEchoOfCurrent(data)
    ) {
      this.commit({ data, status: "success", error: undefined, updatedAt: Date.now() });
    }
  }

  forceAdoptCache(data: T) {
    if (this.clearingCache) return;
    if (!deepEqual(this.state.data, data) && !this.isCacheEchoOfCurrent(data)) {
      this.commit({ data, status: "success", error: undefined, updatedAt: Date.now() });
    }
  }

  async fetch(isRetry = false) {
    const config = this.getLatestConfig();
    if (!config || !config.fetcher) return;

    this.cancelInFlight();
    const myGen = this.generation;

    this.abortController = new AbortController();

    this.commit({
      status: this.state.data === undefined ? "loading" : "refreshing",
      error: undefined,
      // A fresh (non-retry) fetch gets a full retry budget again.
      ...(isRetry ? {} : { retryCount: 0 }),
    });

    try {
      const result = await config.fetcher(this.abortController.signal);
      if (myGen !== this.generation) return;

      const finalResult = this.applyPendingMutations(result);

      this.commit({
        data: finalResult,
        status: "success",
        error: undefined,
        updatedAt: Date.now(),
        retryCount: 0,
      });

      if (config.onSuccess) config.onSuccess(finalResult);
    } catch (err: unknown) {
      if (myGen !== this.generation) return;

      const normErr = normalizeError(err);
      if (normErr.name === "AbortError") return;

      if (this.shouldRetry(normErr, config)) {
        this.scheduleRetry(config);
        return;
      }

      this.commit({
        status: "error",
        error: normErr,
      });
      if (config.onError) config.onError(normErr);
    }
  }

  private applyPendingMutations(serverData: T): T {
    if (this.pendingMutations.length === 0) return serverData;
    let current = deepClone(serverData);
    for (const patch of this.pendingMutations) {
      current = patch(current);
    }
    this.pendingMutations = [];
    return current;
  }

  mutate(updater: (current: T | undefined) => T) {
    const config = this.getLatestConfig();
    const snap = deepClone(this.state.data);
    const next = updater(snap);

    this.pendingMutations.push(updater as (c: T) => T);
    this.commit({ data: next });

    if (config?.onMutate) config.onMutate(next);
  }

  /** Cancels queued retries and aborts/invalidates the current request; callers settle loading state. */
  private cancelInFlight() {
    this.generation++;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  set(value: T) {
    // Without this, a fetch already in flight would land afterwards and overwrite `value`.
    this.cancelInFlight();
    this.pendingMutations = [];
    this.commit({ data: value, updatedAt: Date.now(), status: "success", error: undefined });
  }

  /** Marks the data stale and, if any component is using it, refetches immediately. */
  invalidate() {
    const config = this.getLatestConfig();
    const wasFetching = this.state.status === "loading" || this.state.status === "refreshing";
    this.cancelInFlight();
    this.commit({
      updatedAt: 0, // forces stale
      // The cancelled request will never settle the status, so do it here.
      ...(wasFetching ? { status: this.state.data === undefined ? "idle" : "success" } : {}),
    } as Partial<ResourceState<T>>);
    if (config?.onInvalidate) config.onInvalidate();
    if (this.subscriberCount > 0) {
      void this.fetch();
    }
  }

  reset() {
    this.cancelInFlight();
    this.pendingMutations = [];
    this.commit({
      data: undefined,
      error: undefined,
      status: "idle",
      updatedAt: null,
      retryCount: 0,
    });
  }

  shouldRetry(err: Error, config: ConfigRef<T>): boolean {
    const retry = config.retry ?? 0;
    if (typeof retry === "function") {
      return retry(err, this.state.retryCount);
    }
    return this.state.retryCount < retry;
  }

  scheduleRetry(config: ConfigRef<T>) {
    const generation = this.generation;
    const attempt = this.state.retryCount;
    const delayFn =
      config.retryDelay ?? ((a) => Math.min(30_000, 2 ** a * 1000) + Math.random() * 250);
    const delay = typeof delayFn === "function" ? delayFn(attempt) : delayFn;

    this.commit({ retryCount: attempt + 1 });

    if (config.onRetry) {
      config.onRetry(attempt + 1, this.state.error || new Error("Retry"));
    }

    if (this.generation !== generation) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.generation !== generation) return;
      void this.fetch(true);
    }, delay);
  }
}

// ---------------------------------------------------------------------------
// Sub-controllers
// ---------------------------------------------------------------------------

function useResourceMemoryController<T>(ctrl: ResourceController<T>, enabled: boolean) {
  useEffect(() => {
    if (enabled) {
      // eslint-disable-next-line react-hooks/immutability
      ctrl.cacheWriter = undefined;
      // eslint-disable-next-line react-hooks/immutability
      ctrl.cacheClearer = undefined;
    }
  }, [ctrl, enabled]);
  return ctrl.state;
}

function useResourceSharedController<T>(
  ctrl: ResourceController<T>,
  enabled: boolean,
  initialData?: T
) {
  const [sharedState, setSharedState] = useSharedState<T | undefined>(
    `useResource:${ctrl.key}`,
    initialData,
    { enabled }
  );

  useEffect(() => {
    if (enabled) {
      // eslint-disable-next-line react-hooks/immutability
      ctrl.cacheWriter = setSharedState;
      // eslint-disable-next-line react-hooks/immutability
      ctrl.cacheClearer = () => setSharedState(undefined);
    }
  }, [ctrl, setSharedState, enabled]);

  const isInitialRead = useRef(true);
  useEffect(() => {
    if (enabled && sharedState !== undefined) {
      if (isInitialRead.current) {
        isInitialRead.current = false;
        ctrl.setFromCache(sharedState);
      } else {
        ctrl.forceAdoptCache(sharedState);
      }
    }
  }, [sharedState, enabled, ctrl]);

  return ctrl.state;
}

function useResourceIndexedDBController<T>(
  ctrl: ResourceController<T>,
  enabled: boolean,
  storeName: string
) {
  const [idbState, setIdbState, meta] = useIndexedDB<T | undefined>(
    storeName,
    ctrl.key,
    undefined,
    { enabled }
  );

  useEffect(() => {
    if (enabled) {
      // eslint-disable-next-line react-hooks/immutability
      ctrl.cacheWriter = setIdbState;
      // eslint-disable-next-line react-hooks/immutability
      ctrl.cacheClearer = meta.remove;
    }
  }, [ctrl, setIdbState, meta.remove, enabled]);

  const isInitialRead = useRef(true);
  useEffect(() => {
    if (enabled && meta.status === "ready" && idbState !== undefined) {
      if (isInitialRead.current) {
        isInitialRead.current = false;
        ctrl.setFromCache(idbState);
      } else {
        ctrl.forceAdoptCache(idbState);
      }
    }
  }, [idbState, meta.status, enabled, ctrl]);

  useEffect(() => {
    if (enabled && meta.error) {
      ctrl.commit({ error: meta.error, status: "error" });
    }
  }, [meta.error, enabled, ctrl]);

  return ctrl.state;
}

// ---------------------------------------------------------------------------
// Hook implementation
// ---------------------------------------------------------------------------

/**
 * Shares keyed data, fetch state, optimistic updates, and optional shared/IndexedDB persistence.
 * Automatically fetches stale data when the mount/configuration effect runs; polling, focus refetch,
 * and reconnect refetch are not implemented. Same-key consumers must agree on data type and cache options;
 * controller fetches/callbacks use the latest subscribed consumer's configuration.
 * The registry has a soft limit of 200 entries. Capacity eviction runs after subscription effects
 * settle and only removes controllers with no subscribers; active controllers are retained.
 * Static clear() preserves mounted consumers' displayed data, clears persistence, and cancels
 * pending work without detaching their controller. Use reset() to explicitly empty live data.
 * Unused entries are removed; clearAll() applies the same behavior to every key.
 * SSR uses an isolated controller with resolved initialData, idle status, and no browser effects.
 * A normal client mount may reuse an existing controller. createdAt is set when initialData is supplied.
 *
 * @template T The type of data managed by the resource.
 * @param config Configuration options for the resource, including the unique key and fetcher function.
 * @returns The current state of the resource, along with methods to refresh, mutate, and invalidate it.
 */
export function useResource<T>(config: ResourceConfig<T>): Resource<T> {
  const isServer = typeof window === "undefined";
  const {
    key,
    namespace = "default",
    cache = "memory",
    staleTime = 0,
    gcTime = 5 * 60 * 1000,
  } = config;
  const compositeKey = namespace ? `${namespace}:${key}` : key;
  const enabled = config.enabled !== false;

  const cacheRef = useRef(cache);
  if (process.env.NODE_ENV !== "production" && cacheRef.current !== cache) {
    console.warn(
      `useResource: "cache" changed from "${cacheRef.current}" to "${cache}" for key "${compositeKey}". ` +
        `Switching cache backends does not migrate existing data.`
    );
  }
  cacheRef.current = cache;

  const configRef = useRef<ConfigRef<T>>(config);
  configRef.current = config;

  const ctrlRef = useRef<ResourceController<T>>();
  if (!isServer && (!ctrlRef.current || ctrlRef.current.key !== compositeKey)) {
    ctrlRef.current = getOrCreateController<T>(compositeKey, config.initialData);
  }

  const [, forceUpdate] = useState(0);

  // Selector memoization tracking
  type SelectorEntry = {
    selector: (data: T | undefined) => unknown;
    equalityFn: (a: unknown, b: unknown) => boolean;
    result: unknown;
  };
  const selectorsRef = useRef<SelectorEntry[]>([]);
  selectorsRef.current = []; // clear on each render to only track active selectors

  // Track if non-data fields were read
  const readNonDataFieldsRef = useRef(false);
  readNonDataFieldsRef.current = false;

  useEffect(() => {
    if (isServer || !ctrlRef.current) return;
    const ctrl = ctrlRef.current;
    ctrl.cacheExcludes = configRef.current.persist?.exclude;

    const sub: Subscription<T> = {
      listener: (nextState, prevState) => {
        let shouldUpdate = true;

        const isFetchingPrev = prevState.status === "loading" || prevState.status === "refreshing";
        const isFetchingNext = nextState.status === "loading" || nextState.status === "refreshing";
        const isStalePrev =
          prevState.updatedAt === null || Date.now() - prevState.updatedAt >= staleTime;
        const isStaleNext =
          nextState.updatedAt === null || Date.now() - nextState.updatedAt >= staleTime;

        const nonDataChanged =
          nextState.status !== prevState.status ||
          nextState.error !== prevState.error ||
          isFetchingNext !== isFetchingPrev ||
          isStaleNext !== isStalePrev;

        if (!nonDataChanged && !readNonDataFieldsRef.current && selectorsRef.current.length > 0) {
          let allSame = true;
          for (const s of selectorsRef.current) {
            const newResult = s.selector(nextState.data);
            if (!s.equalityFn(s.result, newResult)) {
              allSame = false;
              break;
            }
          }
          if (allSame) {
            shouldUpdate = false;
          }
        }

        if (shouldUpdate) {
          forceUpdate((n) => n + 1);
        }
      },
      getConfig: () => configRef.current,
    };
    return ctrl.subscribe(sub, gcTime);
  }, [compositeKey, gcTime, staleTime, isServer]);

  const mockCtrl = useMemo(
    () => new ResourceController<T>(compositeKey, config.initialData),
    [compositeKey, config.initialData]
  );
  const activeCtrl = isServer ? mockCtrl : ctrlRef.current!;

  useResourceMemoryController(activeCtrl, cache === "memory" || cache === false);
  useResourceSharedController(activeCtrl, cache === "shared", config.initialData as T);
  useResourceIndexedDBController(
    activeCtrl,
    cache === "indexeddb",
    config.persist?.store ?? "resources"
  );

  const triggerFetch = useCallback(() => {
    if (!isServer && enabled && activeCtrl) {
      const { status, updatedAt } = activeCtrl.state;
      if (status === "loading" || status === "refreshing") {
        return; // Piggyback on in-flight fetch
      }
      const isStale = updatedAt === null || Date.now() - updatedAt >= staleTime;
      if (isStale) {
        activeCtrl.fetch();
      }
    }
  }, [isServer, enabled, activeCtrl, staleTime]);

  useEffect(() => {
    if (enabled) {
      triggerFetch();
    }
  }, [triggerFetch, enabled]);

  const api = useMemo<Resource<T>>(() => {
    const base = {
      refresh: async () => {
        if (configRef.current.onRefresh) configRef.current.onRefresh();
        await activeCtrl.fetch();
      },
      invalidate: () => activeCtrl.invalidate(),
      reset: () => activeCtrl.reset(),
      set: (value: T) => activeCtrl.set(value),
      mutate: (updater: (current: T | undefined) => T) => activeCtrl.mutate(updater),
      select: <R>(selector: (data: T | undefined) => R, equalityFn = deepEqual): R => {
        const result = selector(activeCtrl.state.data);
        selectorsRef.current.push({ selector, equalityFn, result });
        return result;
      },
      __key: compositeKey,
    };

    // Use property getters to detect if the user reads non-data fields.
    // If they only read .select(), we can optimize re-renders.
    Object.defineProperties(base, {
      data: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.data;
        },
      },
      error: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.error;
        },
      },
      status: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.status;
        },
      },
      updatedAt: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.updatedAt;
        },
      },
      createdAt: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.createdAt;
        },
      },
      retryCount: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.retryCount;
        },
      },
      loading: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.status === "loading";
        },
      },
      fetching: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return activeCtrl.state.status === "loading" || activeCtrl.state.status === "refreshing";
        },
      },
      isStale: {
        get: () => {
          readNonDataFieldsRef.current = true;
          return (
            activeCtrl.state.updatedAt === null ||
            // eslint-disable-next-line react-hooks/purity
            Date.now() - activeCtrl.state.updatedAt >= staleTime
          );
        },
      },
    });

    return base as Resource<T>;
  }, [activeCtrl, compositeKey, staleTime]);

  return api;
}

// ---------------------------------------------------------------------------
// Composition & Static API
// ---------------------------------------------------------------------------

/**
 * Derives a memory-backed resource from the current data of other resources on each render.
 * Call the dependency hooks in the same component so their updates cause this selector to rerun.
 * Errors/loading from dependencies are not aggregated; the returned resource has its own state.
 * SSR starts with the derived value and idle status, using an isolated controller.
 * @param config - Composition key, named resource dependencies, selector, and optional comparator.
 * @param config.key - Registry key in the default namespace; choose a key distinct from source resources.
 * @param config.deps - Resources whose current data is passed to the selector.
 * @param config.selector - Derives data from dependency values, which may be undefined.
 * @param config.equalityFn - Comparator for effect-driven updates; defaults to deepEqual.
 * @returns A resource whose live data is updated after render when the derived result differs.
 */
export function useResourceCompose<TDeps extends Record<string, Resource<unknown>>, R>(config: {
  key: string;
  deps: TDeps;
  selector: (values: { [K in keyof TDeps]: TDeps[K]["data"] }) => R;
  equalityFn?: (a: R, b: R) => boolean;
}): Resource<R> {
  const depValues = {} as { [K in keyof TDeps]: TDeps[K]["data"] };
  for (const k in config.deps) {
    depValues[k] = config.deps[k].data;
  }

  // We run useResource with a dummy fetcher because compose re-evaluates synchronously on dep changes.
  // The spec says it reuses the standard controller subscribe path.
  // But since it has dependencies, we can just feed the computed data into it via .set().
  const derivedResult = config.selector(depValues);

  const resource = useResource<R>({
    key: config.key,
    fetcher: async () => derivedResult,
    initialData: derivedResult,
    cache: "memory",
  });

  // When dependencies change, update the controller data if equalityFn says it changed.
  const eq = config.equalityFn ?? deepEqual;
  useEffect(() => {
    if (!eq(resource.data as R, derivedResult)) {
      resource.set(derivedResult);
    }
  }, [derivedResult, resource, eq]);

  return resource;
}

/** Alias of useResourceCompose with the same configuration and return contract. */
useResource.compose = useResourceCompose;

/**
 * Clears a registered resource's persisted copy and cancels requests, retries, and queued mutations.
 * Mounted consumers retain live data, timestamps, and settled state on their shared controller.
 * Cancelled loading settles to success when data exists or idle otherwise; unused entries are removed.
 * No fetch is started by clear itself. Persistence-removal failures are stored in the resource error.
 * @param key - Internal registry key, e.g. "default:user:42"; an unknown key is a no-op.
 * @returns Nothing; asynchronous persistence removal is not awaited by this API.
 */
useResource.clear = function clear(key: string): void {
  const ctrl = registry.get(key);
  if (ctrl) {
    ctrl.clear();
    if (ctrl.subscriberCount === 0 && registry.get(key) === ctrl) {
      registry.delete(key);
    }
  }
};

/**
 * Applies clear() to a snapshot of all registered keys, preserving subscribed consumers' live data.
 * @returns Nothing; asynchronous persistence removal is not awaited by this API.
 */
useResource.clearAll = function clearAll(): void {
  for (const key of [...registry.keys()]) {
    useResource.clear(key);
  }
};
