// @ts-nocheck
import {
  useMutation,
  useQuery
} from '@tanstack/react-query';
import type {
  DataTag,
  DefinedInitialDataOptions,
  DefinedUseQueryResult,
  MutationFunction,
  QueryClient,
  QueryFunction,
  QueryKey,
  UndefinedInitialDataOptions,
  UseMutationOptions,
  UseMutationResult,
  UseQueryOptions,
  UseQueryResult
} from '@tanstack/react-query';

import type {
  AcceptPartnerInvite200,
  AcceptPartnerInviteBody,
  AddFoodEntryBody,
  AddSessionSetBody,
  AnalyseDescriptionBody,
  CheckCredentialsBody,
  CoopWorkoutPreset,
  CreateCoopPresetBody,
  CreateExerciseBody,
  CreateFoodBody,
  CreatePresignedUpload200,
  CreatePresignedUploadBody,
  CreateWorkoutBody,
  DailyLog,
  DeclinePartnerInvite200,
  DeclinePartnerInviteBody,
  DeleteCoopPreset200,
  Error,
  Exercise,
  Food,
  FoodEntry,
  GetDailyLogParams,
  GetMobileAuthMe200,
  GetMobileAuthMe401,
  GetPartner200,
  GetPartnerDailyLog200,
  GetPartnerDailyLogParams,
  GetSuggestedFoods200Item,
  GetSuggestedFoodsParams,
  InvitePartner200,
  InvitePartnerBody,
  ListFoodsParams,
  ListSessionsParams,
  ListWeightLogsParams,
  MobileLogin200,
  MobileLogin400,
  MobileLogin401,
  MobileLogin500,
  MobileLoginBody,
  MobileSignup201,
  MobileSignup400,
  MobileSignup409,
  MobileSignup500,
  MobileSignupBody,
  PartnerInviteConflict,
  PublicUser,
  RemovePartner200,
  RemovePartnerBody,
  ScanLabelBody,
  SetLog,
  SignupWebBody,
  StartSessionBody,
  Success,
  UpdateExerciseBody,
  UpdateFoodBody,
  UpdateFoodEntryBody,
  UpdatePartnerPermissions200,
  UpdatePartnerPermissionsBody,
  UpdatePartnerSessionSetBody,
  UpdateSessionBody,
  UpdateSessionSetBody,
  UpdateSettingsBody,
  UpdateWorkoutBody,
  UpsertWeightLogBody,
  UserSettings,
  WeightLog,
  WorkoutSession,
  WorkoutSessionHistory,
  WorkoutSessionWithPartner,
  WorkoutTemplate
} from './schemas';

import { customFetch } from '../customFetch';
import type { ErrorType , BodyType } from '../customFetch';


type SecondParameter<T extends (...args: never) => unknown> = Parameters<T>[1];


const getHeaders = (...sources: (RequestInit['headers'] | Record<string, string | number | boolean | bigint | readonly string[] | undefined>)[]) => {
  const seen = new Set<string>();
  const layers: [string, string | readonly string[]][][] = [];
  for (const source of sources.reverse()) {
    if (!source) continue;
    const entries = source instanceof Headers
      ? source.entries()
      : Symbol.iterator in source
        ? Array.from(source as Iterable<Iterable<string>>, (entry) => Array.from(entry) as [string, string])
        : Object.entries<string | number | boolean | bigint | readonly string[] | undefined>(source);
    const layer: [string, string | readonly string[]][] = [];
    for (const [name, value] of entries) {
      if (value !== undefined && !seen.has(name.toLowerCase())) layer.push([name, typeof value === 'object' ? value : String(value)]);
    }
    for (const [name] of layer) seen.add(name.toLowerCase());
    layers.push(layer);
  }
  return Object.fromEntries(layers.reverse().flat()) as Extract<RequestInit['headers'], Record<string, unknown>>;
};

const createEventStream = (() => {
  const failedAttempts = new globalThis.WeakMap<object, number>();
  return globalThis.Object.assign(<T>(
  initialResponse: Response,
  fetchFn: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init: RequestInit,
  sseOptions?: {
    retryDelay?: number | undefined;
    maxRetryDelay?: number | undefined;
    reconnect?: boolean | undefined;
    shouldRetry?: ((response: Response, attempt: number) => boolean) | undefined;
    onRetry?: ((error: unknown, attempt: number) => void) | undefined;
    onOpen?: ((response: Response) => void) | undefined;
    onDisconnect?: ((error?: unknown) => void) | undefined;
  },
  reviver?: (key: string, value: unknown) => unknown,
  isNoContentStatus?: (status: number) => boolean,
  parseModes:
    | 'json'
    | 'text'
    | 'auto'
    | Partial<Record<string, 'json' | 'text' | 'auto'>> = 'json',
  transformEvent?: (data: T) => T,
): AsyncIterable<T> => ({
  async *[Symbol.asyncIterator]() {
    const g = globalThis as unknown as {
      TextDecoder: new () => {
        decode(input?: Uint8Array, options?: { stream?: boolean }): string;
      };
      TextEncoder: new () => {
        encode(input?: string): Uint8Array;
      };
      setTimeout: (cb: () => void, ms: number) => unknown;
      clearTimeout: (id: unknown) => void;
    };
    const MAX_SSE_BUFFER_SIZE = 16 * 1024 * 1024;
    const signal =
      (
        init as {
          signal?: {
            readonly aborted: boolean;
            addEventListener(
              type: 'abort',
              listener: () => void,
              options?: { once?: boolean },
            ): void;
            removeEventListener(type: 'abort', listener: () => void): void;
          } | null;
        }
      ).signal ?? undefined;
    const initialStatus = initialResponse.status;
    const statusKey = String(initialStatus);
    const parseMode =
      typeof parseModes === 'string'
        ? parseModes
        : (parseModes[statusKey] ??
          parseModes[`${statusKey.charAt(0)}XX`] ??
          'auto');
    const method = (init.method ?? 'GET').toUpperCase();
    // A stream body is consumed by the first request and cannot be resent.
    const hasStreamBody =
      typeof (init.body as { getReader?: unknown } | null | undefined)
        ?.getReader === 'function';
    const canReconnect =
      !hasStreamBody &&
      (sseOptions?.reconnect ?? (method !== 'POST' && method !== 'PATCH'));
    // Timers treat delays above 2^31 - 1 ms as 1 ms.
    const maxDelay = Math.min(
      2147483647,
      Math.max(0, sseOptions?.maxRetryDelay ?? 30000),
    );
    let baseDelay = Math.max(0, sseOptions?.retryDelay ?? 3000);
    let currentDelay = Math.min(baseDelay, maxDelay);
    let lastEventId = '';
    let lastEventIdBuffer = '';
    let hasServerEventId = false;
    let hasServerEventIdBuffer = false;
    let res: Response | undefined = initialResponse;
    let isInitial = true;
    let attempt = failedAttempts.get(initialResponse) ?? 0;
    const shouldRetry =
      sseOptions?.shouldRetry ??
      ((response: Response) =>
        !(response.status >= 400 && response.status < 500) ||
        response.status === 408 ||
        response.status === 429);
    const notifyRetry = (error: unknown) => {
      sseOptions?.onRetry?.(error, attempt);
    };

    const cancelBody = (response: Response) => {
      const body = (
        response as { body?: { cancel?(): Promise<unknown> } | null }
      ).body;
      void body?.cancel?.().catch(() => {});
    };

    if (signal?.aborted) {
      cancelBody(res);
      return;
    }

    const waitDelay = (ms: number) =>
      new globalThis.Promise<boolean>((resolve) => {
        if (signal?.aborted) {
          resolve(false);
          return;
        }
        const onAbort = () => {
          g.clearTimeout(timer);
          resolve(false);
        };
        const timer = g.setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve(true);
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
      });

    const mergeLastEventId = (
      headers: RequestInit['headers'],
      id: string,
    ): NonNullable<RequestInit['headers']> => {
      const entries: [string, string][] = [];
      if (headers) {
        const raw =
          headers instanceof Headers
            ? headers.entries()
            : Symbol.iterator in headers
              ? Array.from(
                  headers as Iterable<Iterable<string>>,
                  (entry) => Array.from(entry) as [string, string],
                )
              : globalThis.Object.entries(headers as Record<string, string>);
        for (const [k, v] of raw) {
          if (k.toLowerCase() !== 'last-event-id') entries.push([k, v]);
        }
      }
      if (id) {
        const encodedId = Array.from(
          new g.TextEncoder().encode(id),
          (byte) => String.fromCharCode(byte),
        ).join('');
        entries.push(['Last-Event-ID', encodedId]);
      }
      return globalThis.Object.fromEntries(entries) as NonNullable<RequestInit['headers']>;
    };

    while (!signal?.aborted) {
      if (!res) {
        if (!canReconnect) return;
        const shouldContinue = await waitDelay(currentDelay);
        if (!shouldContinue || signal?.aborted) return;
        const reconnectInit: RequestInit =
          lastEventId || hasServerEventId
            ? { ...init, headers: mergeLastEventId(init.headers, lastEventId) }
            : init;
        try {
          res = await fetchFn(url, reconnectInit);
        } catch (err) {
          if (signal?.aborted) return;
          if (
            (err as { orvalSseFatal?: unknown } | null)?.orvalSseFatal === true
          ) {
            throw err;
          }
          currentDelay = Math.min(currentDelay * 2, maxDelay);
          attempt++;
          notifyRetry(err);
          continue;
        }
        // An abort that lands while the reconnect is in flight ends the
        // stream without consulting the retry callbacks.
        if (signal?.aborted) {
          cancelBody(res);
          return;
        }
      }

      const wasInitial = isInitial;
      isInitial = false;
      if (res.status === 204 || isNoContentStatus?.(res.status)) {
        cancelBody(res);
        return;
      }
      if (!res.ok) {
        const failed = res;
        res = undefined;
        let retry = false;
        try {
          if (!wasInitial) {
            attempt++;
            retry = shouldRetry(failed, attempt);
          }
        } finally {
          cancelBody(failed);
        }
        if (!retry || signal?.aborted) return;
        currentDelay = Math.min(currentDelay * 2, maxDelay);
        notifyRetry(failed);
        continue;
      }
      if (!wasInitial && res.status !== initialStatus) {
        cancelBody(res);
        return;
      }

      const mediaType =
        res.headers
          .get('content-type')
          ?.split(';', 1)[0]
          ?.trim()
          .toLowerCase() ?? '';
      if (mediaType !== 'text/event-stream') {
        cancelBody(res);
        return;
      }

      const body = (
        res as {
          body?: {
            getReader(): {
              read(): Promise<{ done: boolean; value?: Uint8Array }>;
              cancel(): Promise<unknown>;
              releaseLock(): void;
            };
          } | null;
        }
      ).body;
      if (!body) {
        if (!wasInitial) currentDelay = Math.min(currentDelay * 2, maxDelay);
        if (canReconnect) {
          attempt++;
          notifyRetry(res);
        }
        res = undefined;
        continue;
      }
      const openedResponse = res;
      res = undefined;

      lastEventIdBuffer = lastEventId;
      hasServerEventIdBuffer = hasServerEventId;
      const reader = body.getReader();
      const decoder = new g.TextDecoder();
      let lineParts: string[] = [];
      let lineLength = 0;
      let isFirstChunk = true;
      let skipLeadingLf = false;
      let dataLines: string[] = [];
      let dataLength = 0;
      let eventType = '';
      let receivedEvent = false;
      let receivedRetry = false;
      let streamDone = false;
      let isFatal = false;
      let readFailed = false;
      let readError: unknown;

      const onAbortRead = () => {
        void reader.cancel().catch(() => {});
      };
      signal?.addEventListener('abort', onAbortRead, { once: true });

      const dispatchEvent = (): { data: string; event: string } | undefined => {
        if (hasServerEventIdBuffer) {
          lastEventId = lastEventIdBuffer;
          hasServerEventId = true;
        }
        const type = eventType || 'message';
        eventType = '';
        if (dataLines.length === 0) return undefined;
        const data = dataLines.join('\n');
        dataLines = [];
        dataLength = 0;
        if (data === '' && parseMode === 'json') return undefined;
        return { data, event: type };
      };

      const processLine = (
        line: string,
      ): { data: string; event: string } | undefined => {
        if (line === '') return dispatchEvent();
        if (line.startsWith(':')) return undefined;
        const colonIdx = line.indexOf(':');
        const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
        let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'data') {
          dataLength += (dataLines.length > 0 ? 1 : 0) + value.length;
          if (dataLength > MAX_SSE_BUFFER_SIZE) {
            isFatal = true;
            throw new globalThis.Error('SSE event data buffer limit exceeded');
          }
          dataLines.push(value);
        } else if (field === 'event') {
          eventType = value;
        } else if (field === 'id') {
          if (!value.includes('\0')) {
            lastEventIdBuffer = value;
            hasServerEventIdBuffer = true;
          }
        } else if (field === 'retry') {
          if (/^\d+$/.test(value)) {
            baseDelay = Number(value);
            currentDelay = Math.min(baseDelay, maxDelay);
            receivedRetry = true;
          }
        }
        return undefined;
      };

      try {
        if (sseOptions?.onOpen) {
          try {
            sseOptions.onOpen(openedResponse);
          } catch (err) {
            isFatal = true;
            throw err;
          }
        }
        while (!signal?.aborted) {
          const { done, value } = await reader.read();
          if (signal?.aborted) return;
          if (done) {
            streamDone = true;
            break;
          }
          let text = decoder.decode(value, { stream: true });
          if (text.length === 0) continue;
          if (isFirstChunk) {
            isFirstChunk = false;
            if (text.startsWith('\uFEFF')) text = text.slice(1);
            if (text.length === 0) continue;
          }
          let start = 0;
          if (skipLeadingLf) {
            skipLeadingLf = false;
            if (text.charCodeAt(0) === 10) start = 1;
          }
          for (let i = start; i < text.length; i++) {
            const code = text.charCodeAt(i);
            if (code === 13 || code === 10) {
              if (lineLength + (i - start) > MAX_SSE_BUFFER_SIZE) {
                isFatal = true;
                throw new globalThis.Error('SSE line buffer limit exceeded');
              }
              if (i > start) lineParts.push(text.slice(start, i));
              const line =
                lineParts.length === 0
                  ? ''
                  : lineParts.length === 1
                    ? (lineParts[0] ?? '')
                    : lineParts.join('');
              lineParts = [];
              lineLength = 0;
              if (code === 13) {
                if (i + 1 < text.length) {
                  if (text.charCodeAt(i + 1) === 10) i++;
                } else {
                  skipLeadingLf = true;
                }
              }
              start = i + 1;
              const event = processLine(line);
              if (event) {
                receivedEvent = true;
                currentDelay = Math.min(baseDelay, maxDelay);
                attempt = 0;
                let parsed: T;
                if (parseMode === 'text') {
                  parsed = event.data as T;
                } else {
                  // The reviver only runs once the text is valid JSON, so
                  // an error after it was called is fatal even in auto mode.
                  let reviverCalled = false;
                  try {
                    parsed = JSON.parse(
                      event.data,
                      reviver
                        ? function (this: unknown, key: string, value: unknown) {
                            reviverCalled = true;
                            return reviver.call(this, key, value);
                          }
                        : undefined,
                    ) as T;
                  } catch (err) {
                    if (parseMode === 'auto' && !reviverCalled) {
                      parsed = event.data as T;
                    } else {
                      isFatal = true;
                      throw err;
                    }
                  }
                }
                if (transformEvent) {
                  try {
                    parsed = transformEvent(parsed);
                  } catch (err) {
                    isFatal = true;
                    throw err;
                  }
                }
                yield parsed;
                if (signal?.aborted) return;
              }
            }
          }
          if (start < text.length) {
            lineLength += text.length - start;
            if (lineLength > MAX_SSE_BUFFER_SIZE) {
              isFatal = true;
              throw new globalThis.Error('SSE line buffer limit exceeded');
            }
            lineParts.push(start === 0 ? text : text.slice(start));
          }
        }
      } catch (err) {
        if (isFatal) throw err;
        if (signal?.aborted) return;
        if (!canReconnect) throw err;
        readFailed = true;
        readError = err;
      } finally {
        signal?.removeEventListener('abort', onAbortRead);
        // Not awaited: a teed or cloned body settles its cancel only once
        // the sibling is cancelled too, which would hold back the error.
        if (!streamDone) void reader.cancel().catch(() => {});
        reader.releaseLock();
      }

      if (signal?.aborted) return;
      if (!wasInitial && !receivedEvent && !receivedRetry) {
        currentDelay = Math.min(currentDelay * 2, maxDelay);
      }
      if (!canReconnect) return;
      sseOptions?.onDisconnect?.(readFailed ? readError : undefined);
      if (signal?.aborted) return;
      if (readFailed) {
        attempt++;
        notifyRetry(readError);
      }
    }
  },
}), {
  connect: async (
    fetchFn: (url: string, init?: RequestInit) => Promise<Response>,
    url: string,
    init: RequestInit,
    sseOptions?: {
      retryDelay?: number | undefined;
      maxRetryDelay?: number | undefined;
      retryInitial?: boolean | undefined;
      shouldRetry?: ((response: Response, attempt: number) => boolean) | undefined;
      onRetry?: ((error: unknown, attempt: number) => void) | undefined;
    },
  ): Promise<Response> => {
    // A stream body is consumed by the first request and cannot be resent.
    if (
      !sseOptions?.retryInitial ||
      typeof (init.body as { getReader?: unknown } | null | undefined)
        ?.getReader === 'function'
    ) {
      return fetchFn(url, init);
    }
    const g = globalThis as unknown as {
      setTimeout: (cb: () => void, ms: number) => unknown;
      clearTimeout: (id: unknown) => void;
    };
    const signal =
      (
        init as {
          signal?: {
            readonly aborted: boolean;
            readonly reason?: unknown;
            addEventListener(
              type: 'abort',
              listener: () => void,
              options?: { once?: boolean },
            ): void;
            removeEventListener(type: 'abort', listener: () => void): void;
          } | null;
        }
      ).signal ?? undefined;
    const shouldRetry =
      sseOptions.shouldRetry ??
      ((response: Response) =>
        !(response.status >= 400 && response.status < 500) ||
        response.status === 408 ||
        response.status === 429);
    const maxDelay = Math.min(
      2147483647,
      Math.max(0, sseOptions.maxRetryDelay ?? 30000),
    );
    let delay = Math.min(Math.max(0, sseOptions.retryDelay ?? 3000), maxDelay);
    for (let attempt = 1; ; attempt++) {
      let failure: unknown;
      let res: Response | undefined;
      try {
        res = await fetchFn(url, init);
      } catch (err) {
        if (
          signal?.aborted ||
          (err as { orvalSseFatal?: unknown } | null)?.orvalSseFatal === true
        ) {
          throw err;
        }
        failure = err;
      }
      if (res) {
        if (res.ok) {
          if (attempt > 1) failedAttempts.set(res, attempt - 1);
          return res;
        }
        if (signal?.aborted) return res;
        const cancelFailed = (response: Response) => {
          void (
            response as { body?: { cancel?(): Promise<unknown> } | null }
          ).body?.cancel?.().catch(() => {});
        };
        let retry: boolean;
        try {
          retry = shouldRetry(res, attempt);
        } catch (err) {
          cancelFailed(res);
          throw err;
        }
        // A declined response is returned unread, for the caller to decode.
        if (!retry || signal?.aborted) return res;
        failure = res;
        cancelFailed(res);
      }
      sseOptions.onRetry?.(failure, attempt);
      const waited = await new globalThis.Promise<boolean>((resolve) => {
        if (signal?.aborted) {
          resolve(false);
          return;
        }
        const onAbort = () => {
          g.clearTimeout(timer);
          resolve(false);
        };
        const timer = g.setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve(true);
        }, delay);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      if (!waited) throw signal?.reason;
      delay = Math.min(delay * 2, maxDelay);
    }
  },
});
})();


const withQueryKey = <T extends object, K>(query: T, queryKey: K): T & { queryKey: K } => {
  const result = { queryKey } as T & { queryKey: K };
  for (const key of Object.keys(query)) {
    // The explicit queryKey always wins, matching the previous
    // `{ ...query, queryKey }` spread where it was set last.
    if (key === 'queryKey') continue;
    Object.defineProperty(result, key, {
      enumerable: true,
      configurable: true,
      get: () => (query as Record<string, unknown>)[key],
    });
  }
  return result;
};

export const getListFoodsUrl = (params?: ListFoodsParams,) => {
  const normalizedParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {

    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  });

  const stringifiedParams = normalizedParams.toString();

  return stringifiedParams.length > 0 ? `/api/foods?${stringifiedParams}` : `/api/foods`
}

/**
 * @summary List foods (shared library + user's custom), max 100
 */
export const listFoods = async (params?: ListFoodsParams, options?: Parameters<typeof customFetch>[1]): Promise<Food[]> => {

  return customFetch<Food[]>(getListFoodsUrl(params),
  {
    ...options,
    method: 'GET'


  }
);}





export const getListFoodsQueryKey = (params?: ListFoodsParams,) => {
    const queryKey = [
    `/api/foods`, ...(params ? [params] : [])
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof listFoods>>, ErrorType<Error>>;
    }


export const getListFoodsQueryOptions = <TData = Awaited<ReturnType<typeof listFoods>>, TError = ErrorType<Error>>(params?: ListFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listFoods>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getListFoodsQueryKey(params);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof listFoods>>> = ({ signal }) => listFoods(params, { signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof listFoods>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listFoods>>, TError> }
}

export type ListFoodsQueryResult = NonNullable<Awaited<ReturnType<typeof listFoods>>>
export type ListFoodsQueryError = ErrorType<Error>


/** @summary List foods (shared library + user's custom), max 100 */
export function useListFoods<TData = Awaited<ReturnType<typeof listFoods>>, TError = ErrorType<Error>>(
 params: undefined |  ListFoodsParams, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof listFoods>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listFoods>>,
          TError,
          Awaited<ReturnType<typeof listFoods>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listFoods>>, TError> }
/** @summary List foods (shared library + user's custom), max 100 */
export function useListFoods<TData = Awaited<ReturnType<typeof listFoods>>, TError = ErrorType<Error>>(
 params?: ListFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listFoods>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listFoods>>,
          TError,
          Awaited<ReturnType<typeof listFoods>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listFoods>>, TError> }
/** @summary List foods (shared library + user's custom), max 100 */
export function useListFoods<TData = Awaited<ReturnType<typeof listFoods>>, TError = ErrorType<Error>>(
 params?: ListFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listFoods>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listFoods>>, TError> }
/** @summary List foods (shared library + user's custom), max 100 */
export function useListFoods<TData = Awaited<ReturnType<typeof listFoods>>, TError = ErrorType<Error>>(
 params?: ListFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listFoods>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listFoods>>, TError> } {

  const queryOptions = getListFoodsQueryOptions(params,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listFoods>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getCreateFoodUrl = () => {




  return `/api/foods`
}

/**
 * @summary Create a custom food
 */
export const createFood = async (createFoodBody: CreateFoodBody, options?: Parameters<typeof customFetch>[1]): Promise<Food> => {

  return customFetch<Food>(getCreateFoodUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createFoodBody)
  }
);}





export const getCreateFoodMutationKey = () => ['createFood'] as const;

export const getCreateFoodMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createFood>>, TError,CreateFoodMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof createFood>>, TError,CreateFoodMutationVariables, TContext> => {

const mutationKey = getCreateFoodMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof createFood>>, CreateFoodMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  createFood(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type CreateFoodMutationResult = NonNullable<Awaited<ReturnType<typeof createFood>>>
    export type CreateFoodMutationBody = BodyType<CreateFoodBody>
    export type CreateFoodMutationError = ErrorType<Error>
    export type CreateFoodMutationVariables = {data: BodyType<CreateFoodBody>}

    /** @summary Create a custom food */
export const useCreateFood = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createFood>>, TError,CreateFoodMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof createFood>>,
        TError,
        CreateFoodMutationVariables,
        TContext
      > => {
      return useMutation(getCreateFoodMutationOptions(options), queryClient);
    }

export const getGetSuggestedFoodsUrl = (params?: GetSuggestedFoodsParams,) => {
  const normalizedParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {

    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  });

  const stringifiedParams = normalizedParams.toString();

  return stringifiedParams.length > 0 ? `/api/foods/suggested?${stringifiedParams}` : `/api/foods/suggested`
}

/**
 * @summary Rank the caller's most-logged foods in a recent window
 */
export const getSuggestedFoods = async (params?: GetSuggestedFoodsParams, options?: Parameters<typeof customFetch>[1]): Promise<GetSuggestedFoods200Item[]> => {

  return customFetch<GetSuggestedFoods200Item[]>(getGetSuggestedFoodsUrl(params),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetSuggestedFoodsQueryKey = (params?: GetSuggestedFoodsParams,) => {
    const queryKey = [
    `/api/foods/suggested`, ...(params ? [params] : [])
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, ErrorType<Error>>;
    }


export const getGetSuggestedFoodsQueryOptions = <TData = Awaited<ReturnType<typeof getSuggestedFoods>>, TError = ErrorType<Error>>(params?: GetSuggestedFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSuggestedFoods>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetSuggestedFoodsQueryKey(params);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getSuggestedFoods>>> = ({ signal }) => getSuggestedFoods(params, { signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getSuggestedFoods>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, TError> }
}

export type GetSuggestedFoodsQueryResult = NonNullable<Awaited<ReturnType<typeof getSuggestedFoods>>>
export type GetSuggestedFoodsQueryError = ErrorType<Error>


/** @summary Rank the caller's most-logged foods in a recent window */
export function useGetSuggestedFoods<TData = Awaited<ReturnType<typeof getSuggestedFoods>>, TError = ErrorType<Error>>(
 params: undefined |  GetSuggestedFoodsParams, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSuggestedFoods>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSuggestedFoods>>,
          TError,
          Awaited<ReturnType<typeof getSuggestedFoods>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, TError> }
/** @summary Rank the caller's most-logged foods in a recent window */
export function useGetSuggestedFoods<TData = Awaited<ReturnType<typeof getSuggestedFoods>>, TError = ErrorType<Error>>(
 params?: GetSuggestedFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSuggestedFoods>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSuggestedFoods>>,
          TError,
          Awaited<ReturnType<typeof getSuggestedFoods>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, TError> }
/** @summary Rank the caller's most-logged foods in a recent window */
export function useGetSuggestedFoods<TData = Awaited<ReturnType<typeof getSuggestedFoods>>, TError = ErrorType<Error>>(
 params?: GetSuggestedFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSuggestedFoods>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, TError> }
/** @summary Rank the caller's most-logged foods in a recent window */
export function useGetSuggestedFoods<TData = Awaited<ReturnType<typeof getSuggestedFoods>>, TError = ErrorType<Error>>(
 params?: GetSuggestedFoodsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSuggestedFoods>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, TError> } {

  const queryOptions = getGetSuggestedFoodsQueryOptions(params,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSuggestedFoods>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getUpdateFoodUrl = (id: string,) => {




  return `/api/foods/${id}`
}

/**
 * @summary Update a food (incl. presets)
 */
export const updateFood = async (id: string,
    updateFoodBody: UpdateFoodBody, options?: Parameters<typeof customFetch>[1]): Promise<Food> => {

  return customFetch<Food>(getUpdateFoodUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateFoodBody)
  }
);}





export const getUpdateFoodMutationKey = () => ['updateFood'] as const;

export const getUpdateFoodMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateFood>>, TError,UpdateFoodMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateFood>>, TError,UpdateFoodMutationVariables, TContext> => {

const mutationKey = getUpdateFoodMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateFood>>, UpdateFoodMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updateFood(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateFoodMutationResult = NonNullable<Awaited<ReturnType<typeof updateFood>>>
    export type UpdateFoodMutationBody = BodyType<UpdateFoodBody>
    export type UpdateFoodMutationError = ErrorType<Error>
    export type UpdateFoodMutationVariables = {id: string;data: BodyType<UpdateFoodBody>}

    /** @summary Update a food (incl. presets) */
export const useUpdateFood = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateFood>>, TError,UpdateFoodMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateFood>>,
        TError,
        UpdateFoodMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateFoodMutationOptions(options), queryClient);
    }

export const getDeleteFoodUrl = (id: string,) => {




  return `/api/foods/${id}`
}

/**
 * @summary Delete a food
 */
export const deleteFood = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<Success> => {

  return customFetch<Success>(getDeleteFoodUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeleteFoodMutationKey = () => ['deleteFood'] as const;

export const getDeleteFoodMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteFood>>, TError,DeleteFoodMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deleteFood>>, TError,DeleteFoodMutationVariables, TContext> => {

const mutationKey = getDeleteFoodMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deleteFood>>, DeleteFoodMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deleteFood(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeleteFoodMutationResult = NonNullable<Awaited<ReturnType<typeof deleteFood>>>

    export type DeleteFoodMutationError = ErrorType<Error>
    export type DeleteFoodMutationVariables = {id: string}

    /** @summary Delete a food */
export const useDeleteFood = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteFood>>, TError,DeleteFoodMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deleteFood>>,
        TError,
        DeleteFoodMutationVariables,
        TContext
      > => {
      return useMutation(getDeleteFoodMutationOptions(options), queryClient);
    }

export const getGetDailyLogUrl = (params?: GetDailyLogParams,) => {
  const normalizedParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {

    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  });

  const stringifiedParams = normalizedParams.toString();

  return stringifiedParams.length > 0 ? `/api/daily-log?${stringifiedParams}` : `/api/daily-log`
}

/**
 * @summary Get (or create) the food log for a date
 */
export const getDailyLog = async (params?: GetDailyLogParams, options?: Parameters<typeof customFetch>[1]): Promise<DailyLog> => {

  return customFetch<DailyLog>(getGetDailyLogUrl(params),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetDailyLogQueryKey = (params?: GetDailyLogParams,) => {
    const queryKey = [
    `/api/daily-log`, ...(params ? [params] : [])
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getDailyLog>>, ErrorType<Error>>;
    }


export const getGetDailyLogQueryOptions = <TData = Awaited<ReturnType<typeof getDailyLog>>, TError = ErrorType<Error>>(params?: GetDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getDailyLog>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetDailyLogQueryKey(params);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getDailyLog>>> = ({ signal }) => getDailyLog(params, { signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getDailyLog>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getDailyLog>>, TError> }
}

export type GetDailyLogQueryResult = NonNullable<Awaited<ReturnType<typeof getDailyLog>>>
export type GetDailyLogQueryError = ErrorType<Error>


/** @summary Get (or create) the food log for a date */
export function useGetDailyLog<TData = Awaited<ReturnType<typeof getDailyLog>>, TError = ErrorType<Error>>(
 params: undefined |  GetDailyLogParams, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getDailyLog>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getDailyLog>>,
          TError,
          Awaited<ReturnType<typeof getDailyLog>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getDailyLog>>, TError> }
/** @summary Get (or create) the food log for a date */
export function useGetDailyLog<TData = Awaited<ReturnType<typeof getDailyLog>>, TError = ErrorType<Error>>(
 params?: GetDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getDailyLog>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getDailyLog>>,
          TError,
          Awaited<ReturnType<typeof getDailyLog>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getDailyLog>>, TError> }
/** @summary Get (or create) the food log for a date */
export function useGetDailyLog<TData = Awaited<ReturnType<typeof getDailyLog>>, TError = ErrorType<Error>>(
 params?: GetDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getDailyLog>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getDailyLog>>, TError> }
/** @summary Get (or create) the food log for a date */
export function useGetDailyLog<TData = Awaited<ReturnType<typeof getDailyLog>>, TError = ErrorType<Error>>(
 params?: GetDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getDailyLog>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getDailyLog>>, TError> } {

  const queryOptions = getGetDailyLogQueryOptions(params,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getDailyLog>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getAddFoodEntryUrl = () => {




  return `/api/daily-log`
}

/**
 * @summary Add a food entry to a day
 */
export const addFoodEntry = async (addFoodEntryBody: AddFoodEntryBody, options?: Parameters<typeof customFetch>[1]): Promise<FoodEntry> => {

  return customFetch<FoodEntry>(getAddFoodEntryUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(addFoodEntryBody)
  }
);}





export const getAddFoodEntryMutationKey = () => ['addFoodEntry'] as const;

export const getAddFoodEntryMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof addFoodEntry>>, TError,AddFoodEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof addFoodEntry>>, TError,AddFoodEntryMutationVariables, TContext> => {

const mutationKey = getAddFoodEntryMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof addFoodEntry>>, AddFoodEntryMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  addFoodEntry(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type AddFoodEntryMutationResult = NonNullable<Awaited<ReturnType<typeof addFoodEntry>>>
    export type AddFoodEntryMutationBody = BodyType<AddFoodEntryBody>
    export type AddFoodEntryMutationError = ErrorType<Error>
    export type AddFoodEntryMutationVariables = {data: BodyType<AddFoodEntryBody>}

    /** @summary Add a food entry to a day */
export const useAddFoodEntry = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof addFoodEntry>>, TError,AddFoodEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof addFoodEntry>>,
        TError,
        AddFoodEntryMutationVariables,
        TContext
      > => {
      return useMutation(getAddFoodEntryMutationOptions(options), queryClient);
    }

export const getGetPartnerDailyLogUrl = (params?: GetPartnerDailyLogParams,) => {
  const normalizedParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {

    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  });

  const stringifiedParams = normalizedParams.toString();

  return stringifiedParams.length > 0 ? `/api/daily-log/partner?${stringifiedParams}` : `/api/daily-log/partner`
}

/**
 * @summary Get the accepted partner's food log for a date
 */
export const getPartnerDailyLog = async (params?: GetPartnerDailyLogParams, options?: Parameters<typeof customFetch>[1]): Promise<GetPartnerDailyLog200> => {

  return customFetch<GetPartnerDailyLog200>(getGetPartnerDailyLogUrl(params),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetPartnerDailyLogQueryKey = (params?: GetPartnerDailyLogParams,) => {
    const queryKey = [
    `/api/daily-log/partner`, ...(params ? [params] : [])
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, ErrorType<Error>>;
    }


export const getGetPartnerDailyLogQueryOptions = <TData = Awaited<ReturnType<typeof getPartnerDailyLog>>, TError = ErrorType<Error>>(params?: GetPartnerDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartnerDailyLog>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetPartnerDailyLogQueryKey(params);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getPartnerDailyLog>>> = ({ signal }) => getPartnerDailyLog(params, { signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getPartnerDailyLog>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, TError> }
}

export type GetPartnerDailyLogQueryResult = NonNullable<Awaited<ReturnType<typeof getPartnerDailyLog>>>
export type GetPartnerDailyLogQueryError = ErrorType<Error>


/** @summary Get the accepted partner's food log for a date */
export function useGetPartnerDailyLog<TData = Awaited<ReturnType<typeof getPartnerDailyLog>>, TError = ErrorType<Error>>(
 params: undefined |  GetPartnerDailyLogParams, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartnerDailyLog>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getPartnerDailyLog>>,
          TError,
          Awaited<ReturnType<typeof getPartnerDailyLog>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, TError> }
/** @summary Get the accepted partner's food log for a date */
export function useGetPartnerDailyLog<TData = Awaited<ReturnType<typeof getPartnerDailyLog>>, TError = ErrorType<Error>>(
 params?: GetPartnerDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartnerDailyLog>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getPartnerDailyLog>>,
          TError,
          Awaited<ReturnType<typeof getPartnerDailyLog>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, TError> }
/** @summary Get the accepted partner's food log for a date */
export function useGetPartnerDailyLog<TData = Awaited<ReturnType<typeof getPartnerDailyLog>>, TError = ErrorType<Error>>(
 params?: GetPartnerDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartnerDailyLog>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, TError> }
/** @summary Get the accepted partner's food log for a date */
export function useGetPartnerDailyLog<TData = Awaited<ReturnType<typeof getPartnerDailyLog>>, TError = ErrorType<Error>>(
 params?: GetPartnerDailyLogParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartnerDailyLog>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, TError> } {

  const queryOptions = getGetPartnerDailyLogQueryOptions(params,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartnerDailyLog>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getDeletePartnerDailyLogEntryUrl = (id: string,) => {




  return `/api/daily-log/partner/${id}`
}

/**
 * @summary Remove one entry from the accepted partner's food log
 */
export const deletePartnerDailyLogEntry = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<Success> => {

  return customFetch<Success>(getDeletePartnerDailyLogEntryUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeletePartnerDailyLogEntryMutationKey = () => ['deletePartnerDailyLogEntry'] as const;

export const getDeletePartnerDailyLogEntryMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deletePartnerDailyLogEntry>>, TError,DeletePartnerDailyLogEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deletePartnerDailyLogEntry>>, TError,DeletePartnerDailyLogEntryMutationVariables, TContext> => {

const mutationKey = getDeletePartnerDailyLogEntryMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deletePartnerDailyLogEntry>>, DeletePartnerDailyLogEntryMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deletePartnerDailyLogEntry(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeletePartnerDailyLogEntryMutationResult = NonNullable<Awaited<ReturnType<typeof deletePartnerDailyLogEntry>>>

    export type DeletePartnerDailyLogEntryMutationError = ErrorType<Error>
    export type DeletePartnerDailyLogEntryMutationVariables = {id: string}

    /** @summary Remove one entry from the accepted partner's food log */
export const useDeletePartnerDailyLogEntry = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deletePartnerDailyLogEntry>>, TError,DeletePartnerDailyLogEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deletePartnerDailyLogEntry>>,
        TError,
        DeletePartnerDailyLogEntryMutationVariables,
        TContext
      > => {
      return useMutation(getDeletePartnerDailyLogEntryMutationOptions(options), queryClient);
    }

export const getUpdateFoodEntryUrl = (id: string,) => {




  return `/api/daily-log/${id}`
}

/**
 * @summary Update a food entry's multiplier/amount
 */
export const updateFoodEntry = async (id: string,
    updateFoodEntryBody: UpdateFoodEntryBody, options?: Parameters<typeof customFetch>[1]): Promise<FoodEntry> => {

  return customFetch<FoodEntry>(getUpdateFoodEntryUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateFoodEntryBody)
  }
);}





export const getUpdateFoodEntryMutationKey = () => ['updateFoodEntry'] as const;

export const getUpdateFoodEntryMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateFoodEntry>>, TError,UpdateFoodEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateFoodEntry>>, TError,UpdateFoodEntryMutationVariables, TContext> => {

const mutationKey = getUpdateFoodEntryMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateFoodEntry>>, UpdateFoodEntryMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updateFoodEntry(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateFoodEntryMutationResult = NonNullable<Awaited<ReturnType<typeof updateFoodEntry>>>
    export type UpdateFoodEntryMutationBody = BodyType<UpdateFoodEntryBody>
    export type UpdateFoodEntryMutationError = ErrorType<Error>
    export type UpdateFoodEntryMutationVariables = {id: string;data: BodyType<UpdateFoodEntryBody>}

    /** @summary Update a food entry's multiplier/amount */
export const useUpdateFoodEntry = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateFoodEntry>>, TError,UpdateFoodEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateFoodEntry>>,
        TError,
        UpdateFoodEntryMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateFoodEntryMutationOptions(options), queryClient);
    }

export const getDeleteFoodEntryUrl = (id: string,) => {




  return `/api/daily-log/${id}`
}

/**
 * @summary Delete a food entry
 */
export const deleteFoodEntry = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<Success> => {

  return customFetch<Success>(getDeleteFoodEntryUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeleteFoodEntryMutationKey = () => ['deleteFoodEntry'] as const;

export const getDeleteFoodEntryMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteFoodEntry>>, TError,DeleteFoodEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deleteFoodEntry>>, TError,DeleteFoodEntryMutationVariables, TContext> => {

const mutationKey = getDeleteFoodEntryMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deleteFoodEntry>>, DeleteFoodEntryMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deleteFoodEntry(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeleteFoodEntryMutationResult = NonNullable<Awaited<ReturnType<typeof deleteFoodEntry>>>

    export type DeleteFoodEntryMutationError = ErrorType<Error>
    export type DeleteFoodEntryMutationVariables = {id: string}

    /** @summary Delete a food entry */
export const useDeleteFoodEntry = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteFoodEntry>>, TError,DeleteFoodEntryMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deleteFoodEntry>>,
        TError,
        DeleteFoodEntryMutationVariables,
        TContext
      > => {
      return useMutation(getDeleteFoodEntryMutationOptions(options), queryClient);
    }

export const getGetSettingsUrl = () => {




  return `/api/settings`
}

/**
 * @summary Get (or create) user settings
 */
export const getSettings = async ( options?: Parameters<typeof customFetch>[1]): Promise<UserSettings> => {

  return customFetch<UserSettings>(getGetSettingsUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetSettingsQueryKey = () => {
    const queryKey = [
    `/api/settings`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getSettings>>, ErrorType<Error>>;
    }


export const getGetSettingsQueryOptions = <TData = Awaited<ReturnType<typeof getSettings>>, TError = ErrorType<Error>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSettings>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetSettingsQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getSettings>>> = ({ signal }) => getSettings({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getSettings>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSettings>>, TError> }
}

export type GetSettingsQueryResult = NonNullable<Awaited<ReturnType<typeof getSettings>>>
export type GetSettingsQueryError = ErrorType<Error>


/** @summary Get (or create) user settings */
export function useGetSettings<TData = Awaited<ReturnType<typeof getSettings>>, TError = ErrorType<Error>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSettings>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSettings>>,
          TError,
          Awaited<ReturnType<typeof getSettings>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSettings>>, TError> }
/** @summary Get (or create) user settings */
export function useGetSettings<TData = Awaited<ReturnType<typeof getSettings>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSettings>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSettings>>,
          TError,
          Awaited<ReturnType<typeof getSettings>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSettings>>, TError> }
/** @summary Get (or create) user settings */
export function useGetSettings<TData = Awaited<ReturnType<typeof getSettings>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSettings>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSettings>>, TError> }
/** @summary Get (or create) user settings */
export function useGetSettings<TData = Awaited<ReturnType<typeof getSettings>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSettings>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSettings>>, TError> } {

  const queryOptions = getGetSettingsQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSettings>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getUpdateSettingsUrl = () => {




  return `/api/settings`
}

/**
 * @summary Update user settings
 */
export const updateSettings = async (updateSettingsBody: UpdateSettingsBody, options?: Parameters<typeof customFetch>[1]): Promise<UserSettings> => {

  return customFetch<UserSettings>(getUpdateSettingsUrl(),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateSettingsBody)
  }
);}





export const getUpdateSettingsMutationKey = () => ['updateSettings'] as const;

export const getUpdateSettingsMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateSettings>>, TError,UpdateSettingsMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateSettings>>, TError,UpdateSettingsMutationVariables, TContext> => {

const mutationKey = getUpdateSettingsMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateSettings>>, UpdateSettingsMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  updateSettings(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateSettingsMutationResult = NonNullable<Awaited<ReturnType<typeof updateSettings>>>
    export type UpdateSettingsMutationBody = BodyType<UpdateSettingsBody>
    export type UpdateSettingsMutationError = ErrorType<Error>
    export type UpdateSettingsMutationVariables = {data: BodyType<UpdateSettingsBody>}

    /** @summary Update user settings */
export const useUpdateSettings = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateSettings>>, TError,UpdateSettingsMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateSettings>>,
        TError,
        UpdateSettingsMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateSettingsMutationOptions(options), queryClient);
    }

export const getGetPartnerUrl = () => {




  return `/api/partner`
}

/**
 * @summary Get the caller's partnership, or null
 */
export const getPartner = async ( options?: Parameters<typeof customFetch>[1]): Promise<GetPartner200> => {

  return customFetch<GetPartner200>(getGetPartnerUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetPartnerQueryKey = () => {
    const queryKey = [
    `/api/partner`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getPartner>>, ErrorType<Error>>;
    }


export const getGetPartnerQueryOptions = <TData = Awaited<ReturnType<typeof getPartner>>, TError = ErrorType<Error>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartner>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetPartnerQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getPartner>>> = ({ signal }) => getPartner({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getPartner>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartner>>, TError> }
}

export type GetPartnerQueryResult = NonNullable<Awaited<ReturnType<typeof getPartner>>>
export type GetPartnerQueryError = ErrorType<Error>


/** @summary Get the caller's partnership, or null */
export function useGetPartner<TData = Awaited<ReturnType<typeof getPartner>>, TError = ErrorType<Error>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartner>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getPartner>>,
          TError,
          Awaited<ReturnType<typeof getPartner>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartner>>, TError> }
/** @summary Get the caller's partnership, or null */
export function useGetPartner<TData = Awaited<ReturnType<typeof getPartner>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartner>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getPartner>>,
          TError,
          Awaited<ReturnType<typeof getPartner>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartner>>, TError> }
/** @summary Get the caller's partnership, or null */
export function useGetPartner<TData = Awaited<ReturnType<typeof getPartner>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartner>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartner>>, TError> }
/** @summary Get the caller's partnership, or null */
export function useGetPartner<TData = Awaited<ReturnType<typeof getPartner>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getPartner>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartner>>, TError> } {

  const queryOptions = getGetPartnerQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getPartner>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getInvitePartnerUrl = () => {




  return `/api/partner`
}

/**
 * @summary Invite a partner by email
 */
export const invitePartner = async (invitePartnerBody: InvitePartnerBody, options?: Parameters<typeof customFetch>[1]): Promise<InvitePartner200> => {

  return customFetch<InvitePartner200>(getInvitePartnerUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(invitePartnerBody)
  }
);}





export const getInvitePartnerMutationKey = () => ['invitePartner'] as const;

export const getInvitePartnerMutationOptions = <TError = ErrorType<Error | PartnerInviteConflict>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof invitePartner>>, TError,InvitePartnerMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof invitePartner>>, TError,InvitePartnerMutationVariables, TContext> => {

const mutationKey = getInvitePartnerMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof invitePartner>>, InvitePartnerMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  invitePartner(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type InvitePartnerMutationResult = NonNullable<Awaited<ReturnType<typeof invitePartner>>>
    export type InvitePartnerMutationBody = BodyType<InvitePartnerBody>
    export type InvitePartnerMutationError = ErrorType<Error | PartnerInviteConflict>
    export type InvitePartnerMutationVariables = {data: BodyType<InvitePartnerBody>}

    /** @summary Invite a partner by email */
export const useInvitePartner = <TError = ErrorType<Error | PartnerInviteConflict>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof invitePartner>>, TError,InvitePartnerMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof invitePartner>>,
        TError,
        InvitePartnerMutationVariables,
        TContext
      > => {
      return useMutation(getInvitePartnerMutationOptions(options), queryClient);
    }

export const getAcceptPartnerInviteUrl = () => {




  return `/api/partner/accept`
}

/**
 * @summary Accept an incoming partner invite
 */
export const acceptPartnerInvite = async (acceptPartnerInviteBody: AcceptPartnerInviteBody, options?: Parameters<typeof customFetch>[1]): Promise<AcceptPartnerInvite200> => {

  return customFetch<AcceptPartnerInvite200>(getAcceptPartnerInviteUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(acceptPartnerInviteBody)
  }
);}





export const getAcceptPartnerInviteMutationKey = () => ['acceptPartnerInvite'] as const;

export const getAcceptPartnerInviteMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof acceptPartnerInvite>>, TError,AcceptPartnerInviteMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof acceptPartnerInvite>>, TError,AcceptPartnerInviteMutationVariables, TContext> => {

const mutationKey = getAcceptPartnerInviteMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof acceptPartnerInvite>>, AcceptPartnerInviteMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  acceptPartnerInvite(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type AcceptPartnerInviteMutationResult = NonNullable<Awaited<ReturnType<typeof acceptPartnerInvite>>>
    export type AcceptPartnerInviteMutationBody = BodyType<AcceptPartnerInviteBody>
    export type AcceptPartnerInviteMutationError = ErrorType<Error>
    export type AcceptPartnerInviteMutationVariables = {data: BodyType<AcceptPartnerInviteBody>}

    /** @summary Accept an incoming partner invite */
export const useAcceptPartnerInvite = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof acceptPartnerInvite>>, TError,AcceptPartnerInviteMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof acceptPartnerInvite>>,
        TError,
        AcceptPartnerInviteMutationVariables,
        TContext
      > => {
      return useMutation(getAcceptPartnerInviteMutationOptions(options), queryClient);
    }

export const getDeclinePartnerInviteUrl = () => {




  return `/api/partner/decline`
}

/**
 * @summary Decline an incoming partner invite
 */
export const declinePartnerInvite = async (declinePartnerInviteBody: DeclinePartnerInviteBody, options?: Parameters<typeof customFetch>[1]): Promise<DeclinePartnerInvite200> => {

  return customFetch<DeclinePartnerInvite200>(getDeclinePartnerInviteUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(declinePartnerInviteBody)
  }
);}





export const getDeclinePartnerInviteMutationKey = () => ['declinePartnerInvite'] as const;

export const getDeclinePartnerInviteMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof declinePartnerInvite>>, TError,DeclinePartnerInviteMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof declinePartnerInvite>>, TError,DeclinePartnerInviteMutationVariables, TContext> => {

const mutationKey = getDeclinePartnerInviteMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof declinePartnerInvite>>, DeclinePartnerInviteMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  declinePartnerInvite(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeclinePartnerInviteMutationResult = NonNullable<Awaited<ReturnType<typeof declinePartnerInvite>>>
    export type DeclinePartnerInviteMutationBody = BodyType<DeclinePartnerInviteBody>
    export type DeclinePartnerInviteMutationError = ErrorType<Error>
    export type DeclinePartnerInviteMutationVariables = {data: BodyType<DeclinePartnerInviteBody>}

    /** @summary Decline an incoming partner invite */
export const useDeclinePartnerInvite = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof declinePartnerInvite>>, TError,DeclinePartnerInviteMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof declinePartnerInvite>>,
        TError,
        DeclinePartnerInviteMutationVariables,
        TContext
      > => {
      return useMutation(getDeclinePartnerInviteMutationOptions(options), queryClient);
    }

export const getUpdatePartnerPermissionsUrl = () => {




  return `/api/partner/permissions`
}

/**
 * @summary Set whether the partner may edit the caller's library
 */
export const updatePartnerPermissions = async (updatePartnerPermissionsBody: UpdatePartnerPermissionsBody, options?: Parameters<typeof customFetch>[1]): Promise<UpdatePartnerPermissions200> => {

  return customFetch<UpdatePartnerPermissions200>(getUpdatePartnerPermissionsUrl(),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updatePartnerPermissionsBody)
  }
);}





export const getUpdatePartnerPermissionsMutationKey = () => ['updatePartnerPermissions'] as const;

export const getUpdatePartnerPermissionsMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updatePartnerPermissions>>, TError,UpdatePartnerPermissionsMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updatePartnerPermissions>>, TError,UpdatePartnerPermissionsMutationVariables, TContext> => {

const mutationKey = getUpdatePartnerPermissionsMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updatePartnerPermissions>>, UpdatePartnerPermissionsMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  updatePartnerPermissions(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdatePartnerPermissionsMutationResult = NonNullable<Awaited<ReturnType<typeof updatePartnerPermissions>>>
    export type UpdatePartnerPermissionsMutationBody = BodyType<UpdatePartnerPermissionsBody>
    export type UpdatePartnerPermissionsMutationError = ErrorType<Error>
    export type UpdatePartnerPermissionsMutationVariables = {data: BodyType<UpdatePartnerPermissionsBody>}

    /** @summary Set whether the partner may edit the caller's library */
export const useUpdatePartnerPermissions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updatePartnerPermissions>>, TError,UpdatePartnerPermissionsMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updatePartnerPermissions>>,
        TError,
        UpdatePartnerPermissionsMutationVariables,
        TContext
      > => {
      return useMutation(getUpdatePartnerPermissionsMutationOptions(options), queryClient);
    }

export const getRemovePartnerUrl = () => {




  return `/api/partner/remove`
}

/**
 * @summary Remove an accepted partner or cancel an outgoing invite
 */
export const removePartner = async (removePartnerBody: RemovePartnerBody, options?: Parameters<typeof customFetch>[1]): Promise<RemovePartner200> => {

  return customFetch<RemovePartner200>(getRemovePartnerUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(removePartnerBody)
  }
);}





export const getRemovePartnerMutationKey = () => ['removePartner'] as const;

export const getRemovePartnerMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof removePartner>>, TError,RemovePartnerMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof removePartner>>, TError,RemovePartnerMutationVariables, TContext> => {

const mutationKey = getRemovePartnerMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof removePartner>>, RemovePartnerMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  removePartner(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type RemovePartnerMutationResult = NonNullable<Awaited<ReturnType<typeof removePartner>>>
    export type RemovePartnerMutationBody = BodyType<RemovePartnerBody>
    export type RemovePartnerMutationError = ErrorType<Error>
    export type RemovePartnerMutationVariables = {data: BodyType<RemovePartnerBody>}

    /** @summary Remove an accepted partner or cancel an outgoing invite */
export const useRemovePartner = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof removePartner>>, TError,RemovePartnerMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof removePartner>>,
        TError,
        RemovePartnerMutationVariables,
        TContext
      > => {
      return useMutation(getRemovePartnerMutationOptions(options), queryClient);
    }

export const getListWeightLogsUrl = (params?: ListWeightLogsParams,) => {
  const normalizedParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {

    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  });

  const stringifiedParams = normalizedParams.toString();

  return stringifiedParams.length > 0 ? `/api/weight-log?${stringifiedParams}` : `/api/weight-log`
}

/**
 * @summary List weight logs, newest first
 */
export const listWeightLogs = async (params?: ListWeightLogsParams, options?: Parameters<typeof customFetch>[1]): Promise<WeightLog[]> => {

  return customFetch<WeightLog[]>(getListWeightLogsUrl(params),
  {
    ...options,
    method: 'GET'


  }
);}





export const getListWeightLogsQueryKey = (params?: ListWeightLogsParams,) => {
    const queryKey = [
    `/api/weight-log`, ...(params ? [params] : [])
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof listWeightLogs>>, ErrorType<Error>>;
    }


export const getListWeightLogsQueryOptions = <TData = Awaited<ReturnType<typeof listWeightLogs>>, TError = ErrorType<Error>>(params?: ListWeightLogsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWeightLogs>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getListWeightLogsQueryKey(params);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof listWeightLogs>>> = ({ signal }) => listWeightLogs(params, { signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof listWeightLogs>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWeightLogs>>, TError> }
}

export type ListWeightLogsQueryResult = NonNullable<Awaited<ReturnType<typeof listWeightLogs>>>
export type ListWeightLogsQueryError = ErrorType<Error>


/** @summary List weight logs, newest first */
export function useListWeightLogs<TData = Awaited<ReturnType<typeof listWeightLogs>>, TError = ErrorType<Error>>(
 params: undefined |  ListWeightLogsParams, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWeightLogs>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listWeightLogs>>,
          TError,
          Awaited<ReturnType<typeof listWeightLogs>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWeightLogs>>, TError> }
/** @summary List weight logs, newest first */
export function useListWeightLogs<TData = Awaited<ReturnType<typeof listWeightLogs>>, TError = ErrorType<Error>>(
 params?: ListWeightLogsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWeightLogs>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listWeightLogs>>,
          TError,
          Awaited<ReturnType<typeof listWeightLogs>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWeightLogs>>, TError> }
/** @summary List weight logs, newest first */
export function useListWeightLogs<TData = Awaited<ReturnType<typeof listWeightLogs>>, TError = ErrorType<Error>>(
 params?: ListWeightLogsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWeightLogs>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWeightLogs>>, TError> }
/** @summary List weight logs, newest first */
export function useListWeightLogs<TData = Awaited<ReturnType<typeof listWeightLogs>>, TError = ErrorType<Error>>(
 params?: ListWeightLogsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWeightLogs>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWeightLogs>>, TError> } {

  const queryOptions = getListWeightLogsQueryOptions(params,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWeightLogs>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getUpsertWeightLogUrl = () => {




  return `/api/weight-log`
}

/**
 * @summary Record weight for a date
 */
export const upsertWeightLog = async (upsertWeightLogBody: UpsertWeightLogBody, options?: Parameters<typeof customFetch>[1]): Promise<WeightLog> => {

  return customFetch<WeightLog>(getUpsertWeightLogUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(upsertWeightLogBody)
  }
);}





export const getUpsertWeightLogMutationKey = () => ['upsertWeightLog'] as const;

export const getUpsertWeightLogMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof upsertWeightLog>>, TError,UpsertWeightLogMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof upsertWeightLog>>, TError,UpsertWeightLogMutationVariables, TContext> => {

const mutationKey = getUpsertWeightLogMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof upsertWeightLog>>, UpsertWeightLogMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  upsertWeightLog(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpsertWeightLogMutationResult = NonNullable<Awaited<ReturnType<typeof upsertWeightLog>>>
    export type UpsertWeightLogMutationBody = BodyType<UpsertWeightLogBody>
    export type UpsertWeightLogMutationError = ErrorType<Error>
    export type UpsertWeightLogMutationVariables = {data: BodyType<UpsertWeightLogBody>}

    /** @summary Record weight for a date */
export const useUpsertWeightLog = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof upsertWeightLog>>, TError,UpsertWeightLogMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof upsertWeightLog>>,
        TError,
        UpsertWeightLogMutationVariables,
        TContext
      > => {
      return useMutation(getUpsertWeightLogMutationOptions(options), queryClient);
    }

export const getListExercisesUrl = () => {




  return `/api/exercises`
}

/**
 * @summary List exercises (library + custom)
 */
export const listExercises = async ( options?: Parameters<typeof customFetch>[1]): Promise<Exercise[]> => {

  return customFetch<Exercise[]>(getListExercisesUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getListExercisesQueryKey = () => {
    const queryKey = [
    `/api/exercises`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof listExercises>>, ErrorType<Error>>;
    }


export const getListExercisesQueryOptions = <TData = Awaited<ReturnType<typeof listExercises>>, TError = ErrorType<Error>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listExercises>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getListExercisesQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof listExercises>>> = ({ signal }) => listExercises({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof listExercises>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listExercises>>, TError> }
}

export type ListExercisesQueryResult = NonNullable<Awaited<ReturnType<typeof listExercises>>>
export type ListExercisesQueryError = ErrorType<Error>


/** @summary List exercises (library + custom) */
export function useListExercises<TData = Awaited<ReturnType<typeof listExercises>>, TError = ErrorType<Error>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof listExercises>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listExercises>>,
          TError,
          Awaited<ReturnType<typeof listExercises>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listExercises>>, TError> }
/** @summary List exercises (library + custom) */
export function useListExercises<TData = Awaited<ReturnType<typeof listExercises>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listExercises>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listExercises>>,
          TError,
          Awaited<ReturnType<typeof listExercises>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listExercises>>, TError> }
/** @summary List exercises (library + custom) */
export function useListExercises<TData = Awaited<ReturnType<typeof listExercises>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listExercises>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listExercises>>, TError> }
/** @summary List exercises (library + custom) */
export function useListExercises<TData = Awaited<ReturnType<typeof listExercises>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listExercises>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listExercises>>, TError> } {

  const queryOptions = getListExercisesQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listExercises>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getCreateExerciseUrl = () => {




  return `/api/exercises`
}

/**
 * @summary Create a custom exercise
 */
export const createExercise = async (createExerciseBody: CreateExerciseBody, options?: Parameters<typeof customFetch>[1]): Promise<Exercise> => {

  return customFetch<Exercise>(getCreateExerciseUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createExerciseBody)
  }
);}





export const getCreateExerciseMutationKey = () => ['createExercise'] as const;

export const getCreateExerciseMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createExercise>>, TError,CreateExerciseMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof createExercise>>, TError,CreateExerciseMutationVariables, TContext> => {

const mutationKey = getCreateExerciseMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof createExercise>>, CreateExerciseMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  createExercise(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type CreateExerciseMutationResult = NonNullable<Awaited<ReturnType<typeof createExercise>>>
    export type CreateExerciseMutationBody = BodyType<CreateExerciseBody>
    export type CreateExerciseMutationError = ErrorType<Error>
    export type CreateExerciseMutationVariables = {data: BodyType<CreateExerciseBody>}

    /** @summary Create a custom exercise */
export const useCreateExercise = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createExercise>>, TError,CreateExerciseMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof createExercise>>,
        TError,
        CreateExerciseMutationVariables,
        TContext
      > => {
      return useMutation(getCreateExerciseMutationOptions(options), queryClient);
    }

export const getUpdateExerciseUrl = (id: string,) => {




  return `/api/exercises/${id}`
}

/**
 * @summary Update an exercise (incl. restSeconds)
 */
export const updateExercise = async (id: string,
    updateExerciseBody: UpdateExerciseBody, options?: Parameters<typeof customFetch>[1]): Promise<Exercise> => {

  return customFetch<Exercise>(getUpdateExerciseUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateExerciseBody)
  }
);}





export const getUpdateExerciseMutationKey = () => ['updateExercise'] as const;

export const getUpdateExerciseMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateExercise>>, TError,UpdateExerciseMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateExercise>>, TError,UpdateExerciseMutationVariables, TContext> => {

const mutationKey = getUpdateExerciseMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateExercise>>, UpdateExerciseMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updateExercise(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateExerciseMutationResult = NonNullable<Awaited<ReturnType<typeof updateExercise>>>
    export type UpdateExerciseMutationBody = BodyType<UpdateExerciseBody>
    export type UpdateExerciseMutationError = ErrorType<Error>
    export type UpdateExerciseMutationVariables = {id: string;data: BodyType<UpdateExerciseBody>}

    /** @summary Update an exercise (incl. restSeconds) */
export const useUpdateExercise = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateExercise>>, TError,UpdateExerciseMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateExercise>>,
        TError,
        UpdateExerciseMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateExerciseMutationOptions(options), queryClient);
    }

export const getDeleteExerciseUrl = (id: string,) => {




  return `/api/exercises/${id}`
}

/**
 * @summary Delete an exercise
 */
export const deleteExercise = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<Success> => {

  return customFetch<Success>(getDeleteExerciseUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeleteExerciseMutationKey = () => ['deleteExercise'] as const;

export const getDeleteExerciseMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteExercise>>, TError,DeleteExerciseMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deleteExercise>>, TError,DeleteExerciseMutationVariables, TContext> => {

const mutationKey = getDeleteExerciseMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deleteExercise>>, DeleteExerciseMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deleteExercise(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeleteExerciseMutationResult = NonNullable<Awaited<ReturnType<typeof deleteExercise>>>

    export type DeleteExerciseMutationError = ErrorType<Error>
    export type DeleteExerciseMutationVariables = {id: string}

    /** @summary Delete an exercise */
export const useDeleteExercise = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteExercise>>, TError,DeleteExerciseMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deleteExercise>>,
        TError,
        DeleteExerciseMutationVariables,
        TContext
      > => {
      return useMutation(getDeleteExerciseMutationOptions(options), queryClient);
    }

export const getListWorkoutsUrl = () => {




  return `/api/workouts`
}

/**
 * @summary List workout templates
 */
export const listWorkouts = async ( options?: Parameters<typeof customFetch>[1]): Promise<WorkoutTemplate[]> => {

  return customFetch<WorkoutTemplate[]>(getListWorkoutsUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getListWorkoutsQueryKey = () => {
    const queryKey = [
    `/api/workouts`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof listWorkouts>>, ErrorType<Error>>;
    }


export const getListWorkoutsQueryOptions = <TData = Awaited<ReturnType<typeof listWorkouts>>, TError = ErrorType<Error>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWorkouts>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getListWorkoutsQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof listWorkouts>>> = ({ signal }) => listWorkouts({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof listWorkouts>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWorkouts>>, TError> }
}

export type ListWorkoutsQueryResult = NonNullable<Awaited<ReturnType<typeof listWorkouts>>>
export type ListWorkoutsQueryError = ErrorType<Error>


/** @summary List workout templates */
export function useListWorkouts<TData = Awaited<ReturnType<typeof listWorkouts>>, TError = ErrorType<Error>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWorkouts>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listWorkouts>>,
          TError,
          Awaited<ReturnType<typeof listWorkouts>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWorkouts>>, TError> }
/** @summary List workout templates */
export function useListWorkouts<TData = Awaited<ReturnType<typeof listWorkouts>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWorkouts>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listWorkouts>>,
          TError,
          Awaited<ReturnType<typeof listWorkouts>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWorkouts>>, TError> }
/** @summary List workout templates */
export function useListWorkouts<TData = Awaited<ReturnType<typeof listWorkouts>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWorkouts>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWorkouts>>, TError> }
/** @summary List workout templates */
export function useListWorkouts<TData = Awaited<ReturnType<typeof listWorkouts>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listWorkouts>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWorkouts>>, TError> } {

  const queryOptions = getListWorkoutsQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listWorkouts>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getCreateWorkoutUrl = () => {




  return `/api/workouts`
}

/**
 * @summary Create a workout template
 */
export const createWorkout = async (createWorkoutBody: CreateWorkoutBody, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutTemplate> => {

  return customFetch<WorkoutTemplate>(getCreateWorkoutUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createWorkoutBody)
  }
);}





export const getCreateWorkoutMutationKey = () => ['createWorkout'] as const;

export const getCreateWorkoutMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createWorkout>>, TError,CreateWorkoutMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof createWorkout>>, TError,CreateWorkoutMutationVariables, TContext> => {

const mutationKey = getCreateWorkoutMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof createWorkout>>, CreateWorkoutMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  createWorkout(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type CreateWorkoutMutationResult = NonNullable<Awaited<ReturnType<typeof createWorkout>>>
    export type CreateWorkoutMutationBody = BodyType<CreateWorkoutBody>
    export type CreateWorkoutMutationError = ErrorType<Error>
    export type CreateWorkoutMutationVariables = {data: BodyType<CreateWorkoutBody>}

    /** @summary Create a workout template */
export const useCreateWorkout = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createWorkout>>, TError,CreateWorkoutMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof createWorkout>>,
        TError,
        CreateWorkoutMutationVariables,
        TContext
      > => {
      return useMutation(getCreateWorkoutMutationOptions(options), queryClient);
    }

export const getGetWorkoutUrl = (id: string,) => {




  return `/api/workouts/${id}`
}

/**
 * @summary Get a workout template
 */
export const getWorkout = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutTemplate> => {

  return customFetch<WorkoutTemplate>(getGetWorkoutUrl(id),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetWorkoutQueryKey = (id: string,) => {
    const queryKey = [
    `/api/workouts/${id}`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getWorkout>>, ErrorType<Error>>;
    }


export const getGetWorkoutQueryOptions = <TData = Awaited<ReturnType<typeof getWorkout>>, TError = ErrorType<Error>>(id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkout>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetWorkoutQueryKey(id);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getWorkout>>> = ({ signal }) => getWorkout(id, { signal, ...requestOptions });





   return  { queryKey, queryFn, enabled: id !== null && id !== undefined, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getWorkout>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getWorkout>>, TError> }
}

export type GetWorkoutQueryResult = NonNullable<Awaited<ReturnType<typeof getWorkout>>>
export type GetWorkoutQueryError = ErrorType<Error>


/** @summary Get a workout template */
export function useGetWorkout<TData = Awaited<ReturnType<typeof getWorkout>>, TError = ErrorType<Error>>(
 id: string, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkout>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkout>>,
          TError,
          Awaited<ReturnType<typeof getWorkout>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getWorkout>>, TError> }
/** @summary Get a workout template */
export function useGetWorkout<TData = Awaited<ReturnType<typeof getWorkout>>, TError = ErrorType<Error>>(
 id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkout>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getWorkout>>,
          TError,
          Awaited<ReturnType<typeof getWorkout>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getWorkout>>, TError> }
/** @summary Get a workout template */
export function useGetWorkout<TData = Awaited<ReturnType<typeof getWorkout>>, TError = ErrorType<Error>>(
 id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkout>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getWorkout>>, TError> }
/** @summary Get a workout template */
export function useGetWorkout<TData = Awaited<ReturnType<typeof getWorkout>>, TError = ErrorType<Error>>(
 id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getWorkout>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getWorkout>>, TError> } {

  const queryOptions = getGetWorkoutQueryOptions(id,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getWorkout>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getUpdateWorkoutUrl = (id: string,) => {




  return `/api/workouts/${id}`
}

/**
 * @summary Replace a workout template's name/exercises
 */
export const updateWorkout = async (id: string,
    updateWorkoutBody: UpdateWorkoutBody, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutTemplate> => {

  return customFetch<WorkoutTemplate>(getUpdateWorkoutUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateWorkoutBody)
  }
);}





export const getUpdateWorkoutMutationKey = () => ['updateWorkout'] as const;

export const getUpdateWorkoutMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateWorkout>>, TError,UpdateWorkoutMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateWorkout>>, TError,UpdateWorkoutMutationVariables, TContext> => {

const mutationKey = getUpdateWorkoutMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateWorkout>>, UpdateWorkoutMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updateWorkout(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateWorkoutMutationResult = NonNullable<Awaited<ReturnType<typeof updateWorkout>>>
    export type UpdateWorkoutMutationBody = BodyType<UpdateWorkoutBody>
    export type UpdateWorkoutMutationError = ErrorType<Error>
    export type UpdateWorkoutMutationVariables = {id: string;data: BodyType<UpdateWorkoutBody>}

    /** @summary Replace a workout template's name/exercises */
export const useUpdateWorkout = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateWorkout>>, TError,UpdateWorkoutMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateWorkout>>,
        TError,
        UpdateWorkoutMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateWorkoutMutationOptions(options), queryClient);
    }

export const getDeleteWorkoutUrl = (id: string,) => {




  return `/api/workouts/${id}`
}

/**
 * @summary Delete a workout template
 */
export const deleteWorkout = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<Success> => {

  return customFetch<Success>(getDeleteWorkoutUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeleteWorkoutMutationKey = () => ['deleteWorkout'] as const;

export const getDeleteWorkoutMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteWorkout>>, TError,DeleteWorkoutMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deleteWorkout>>, TError,DeleteWorkoutMutationVariables, TContext> => {

const mutationKey = getDeleteWorkoutMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deleteWorkout>>, DeleteWorkoutMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deleteWorkout(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeleteWorkoutMutationResult = NonNullable<Awaited<ReturnType<typeof deleteWorkout>>>

    export type DeleteWorkoutMutationError = ErrorType<Error>
    export type DeleteWorkoutMutationVariables = {id: string}

    /** @summary Delete a workout template */
export const useDeleteWorkout = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteWorkout>>, TError,DeleteWorkoutMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deleteWorkout>>,
        TError,
        DeleteWorkoutMutationVariables,
        TContext
      > => {
      return useMutation(getDeleteWorkoutMutationOptions(options), queryClient);
    }

export const getListSessionsUrl = (params?: ListSessionsParams,) => {
  const normalizedParams = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {

    if (value !== undefined) {
      normalizedParams.append(key, value === null ? 'null' : String(value))
    }
  });

  const stringifiedParams = normalizedParams.toString();

  return stringifiedParams.length > 0 ? `/api/sessions?${stringifiedParams}` : `/api/sessions`
}

/**
 * @summary List finished workout sessions (history)
 */
export const listSessions = async (params?: ListSessionsParams, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutSessionHistory[]> => {

  return customFetch<WorkoutSessionHistory[]>(getListSessionsUrl(params),
  {
    ...options,
    method: 'GET'


  }
);}





export const getListSessionsQueryKey = (params?: ListSessionsParams,) => {
    const queryKey = [
    `/api/sessions`, ...(params ? [params] : [])
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof listSessions>>, ErrorType<Error>>;
    }


export const getListSessionsQueryOptions = <TData = Awaited<ReturnType<typeof listSessions>>, TError = ErrorType<Error>>(params?: ListSessionsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listSessions>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getListSessionsQueryKey(params);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof listSessions>>> = ({ signal }) => listSessions(params, { signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof listSessions>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listSessions>>, TError> }
}

export type ListSessionsQueryResult = NonNullable<Awaited<ReturnType<typeof listSessions>>>
export type ListSessionsQueryError = ErrorType<Error>


/** @summary List finished workout sessions (history) */
export function useListSessions<TData = Awaited<ReturnType<typeof listSessions>>, TError = ErrorType<Error>>(
 params: undefined |  ListSessionsParams, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof listSessions>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listSessions>>,
          TError,
          Awaited<ReturnType<typeof listSessions>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listSessions>>, TError> }
/** @summary List finished workout sessions (history) */
export function useListSessions<TData = Awaited<ReturnType<typeof listSessions>>, TError = ErrorType<Error>>(
 params?: ListSessionsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listSessions>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listSessions>>,
          TError,
          Awaited<ReturnType<typeof listSessions>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listSessions>>, TError> }
/** @summary List finished workout sessions (history) */
export function useListSessions<TData = Awaited<ReturnType<typeof listSessions>>, TError = ErrorType<Error>>(
 params?: ListSessionsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listSessions>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listSessions>>, TError> }
/** @summary List finished workout sessions (history) */
export function useListSessions<TData = Awaited<ReturnType<typeof listSessions>>, TError = ErrorType<Error>>(
 params?: ListSessionsParams, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listSessions>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listSessions>>, TError> } {

  const queryOptions = getListSessionsQueryOptions(params,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listSessions>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getStartSessionUrl = () => {




  return `/api/sessions`
}

/**
 * @summary Start a workout session (optionally from a template)
 */
export const startSession = async (startSessionBody: StartSessionBody, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutSession> => {

  return customFetch<WorkoutSession>(getStartSessionUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(startSessionBody)
  }
);}





export const getStartSessionMutationKey = () => ['startSession'] as const;

export const getStartSessionMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof startSession>>, TError,StartSessionMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof startSession>>, TError,StartSessionMutationVariables, TContext> => {

const mutationKey = getStartSessionMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof startSession>>, StartSessionMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  startSession(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type StartSessionMutationResult = NonNullable<Awaited<ReturnType<typeof startSession>>>
    export type StartSessionMutationBody = BodyType<StartSessionBody>
    export type StartSessionMutationError = ErrorType<Error>
    export type StartSessionMutationVariables = {data: BodyType<StartSessionBody>}

    /** @summary Start a workout session (optionally from a template) */
export const useStartSession = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof startSession>>, TError,StartSessionMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof startSession>>,
        TError,
        StartSessionMutationVariables,
        TContext
      > => {
      return useMutation(getStartSessionMutationOptions(options), queryClient);
    }

export const getGetActiveSessionUrl = () => {




  return `/api/sessions/active`
}

/**
 * @summary Get the caller's unfinished workout session
 */
export const getActiveSession = async ( options?: Parameters<typeof customFetch>[1]): Promise<WorkoutSession | null> => {

  return customFetch<WorkoutSession | null>(getGetActiveSessionUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetActiveSessionQueryKey = () => {
    const queryKey = [
    `/api/sessions/active`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getActiveSession>>, ErrorType<Error>>;
    }


export const getGetActiveSessionQueryOptions = <TData = Awaited<ReturnType<typeof getActiveSession>>, TError = ErrorType<Error>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getActiveSession>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetActiveSessionQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getActiveSession>>> = ({ signal }) => getActiveSession({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getActiveSession>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getActiveSession>>, TError> }
}

export type GetActiveSessionQueryResult = NonNullable<Awaited<ReturnType<typeof getActiveSession>>>
export type GetActiveSessionQueryError = ErrorType<Error>


/** @summary Get the caller's unfinished workout session */
export function useGetActiveSession<TData = Awaited<ReturnType<typeof getActiveSession>>, TError = ErrorType<Error>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getActiveSession>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getActiveSession>>,
          TError,
          Awaited<ReturnType<typeof getActiveSession>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getActiveSession>>, TError> }
/** @summary Get the caller's unfinished workout session */
export function useGetActiveSession<TData = Awaited<ReturnType<typeof getActiveSession>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getActiveSession>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getActiveSession>>,
          TError,
          Awaited<ReturnType<typeof getActiveSession>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getActiveSession>>, TError> }
/** @summary Get the caller's unfinished workout session */
export function useGetActiveSession<TData = Awaited<ReturnType<typeof getActiveSession>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getActiveSession>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getActiveSession>>, TError> }
/** @summary Get the caller's unfinished workout session */
export function useGetActiveSession<TData = Awaited<ReturnType<typeof getActiveSession>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getActiveSession>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getActiveSession>>, TError> } {

  const queryOptions = getGetActiveSessionQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getActiveSession>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getGetSessionUrl = (id: string,) => {




  return `/api/sessions/${id}`
}

/**
 * @summary Get a workout session
 */
export const getSession = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutSessionWithPartner> => {

  return customFetch<WorkoutSessionWithPartner>(getGetSessionUrl(id),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetSessionQueryKey = (id: string,) => {
    const queryKey = [
    `/api/sessions/${id}`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getSession>>, ErrorType<Error>>;
    }


export const getGetSessionQueryOptions = <TData = Awaited<ReturnType<typeof getSession>>, TError = ErrorType<Error>>(id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSession>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetSessionQueryKey(id);



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getSession>>> = ({ signal }) => getSession(id, { signal, ...requestOptions });





   return  { queryKey, queryFn, enabled: id !== null && id !== undefined, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getSession>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSession>>, TError> }
}

export type GetSessionQueryResult = NonNullable<Awaited<ReturnType<typeof getSession>>>
export type GetSessionQueryError = ErrorType<Error>


/** @summary Get a workout session */
export function useGetSession<TData = Awaited<ReturnType<typeof getSession>>, TError = ErrorType<Error>>(
 id: string, options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSession>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSession>>,
          TError,
          Awaited<ReturnType<typeof getSession>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSession>>, TError> }
/** @summary Get a workout session */
export function useGetSession<TData = Awaited<ReturnType<typeof getSession>>, TError = ErrorType<Error>>(
 id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSession>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getSession>>,
          TError,
          Awaited<ReturnType<typeof getSession>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSession>>, TError> }
/** @summary Get a workout session */
export function useGetSession<TData = Awaited<ReturnType<typeof getSession>>, TError = ErrorType<Error>>(
 id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSession>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSession>>, TError> }
/** @summary Get a workout session */
export function useGetSession<TData = Awaited<ReturnType<typeof getSession>>, TError = ErrorType<Error>>(
 id: string, options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getSession>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSession>>, TError> } {

  const queryOptions = getGetSessionQueryOptions(id,options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getSession>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getUpdateSessionUrl = (id: string,) => {




  return `/api/sessions/${id}`
}

/**
 * @summary Update/finish a session and bulk-update sets
 */
export const updateSession = async (id: string,
    updateSessionBody: UpdateSessionBody, options?: Parameters<typeof customFetch>[1]): Promise<WorkoutSession> => {

  return customFetch<WorkoutSession>(getUpdateSessionUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateSessionBody)
  }
);}





export const getUpdateSessionMutationKey = () => ['updateSession'] as const;

export const getUpdateSessionMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateSession>>, TError,UpdateSessionMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateSession>>, TError,UpdateSessionMutationVariables, TContext> => {

const mutationKey = getUpdateSessionMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateSession>>, UpdateSessionMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updateSession(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateSessionMutationResult = NonNullable<Awaited<ReturnType<typeof updateSession>>>
    export type UpdateSessionMutationBody = BodyType<UpdateSessionBody>
    export type UpdateSessionMutationError = ErrorType<Error>
    export type UpdateSessionMutationVariables = {id: string;data: BodyType<UpdateSessionBody>}

    /** @summary Update/finish a session and bulk-update sets */
export const useUpdateSession = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateSession>>, TError,UpdateSessionMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateSession>>,
        TError,
        UpdateSessionMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateSessionMutationOptions(options), queryClient);
    }

export const getDeleteSessionUrl = (id: string,) => {




  return `/api/sessions/${id}`
}

/**
 * @summary Delete a session
 */
export const deleteSession = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<Success> => {

  return customFetch<Success>(getDeleteSessionUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeleteSessionMutationKey = () => ['deleteSession'] as const;

export const getDeleteSessionMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteSession>>, TError,DeleteSessionMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deleteSession>>, TError,DeleteSessionMutationVariables, TContext> => {

const mutationKey = getDeleteSessionMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deleteSession>>, DeleteSessionMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deleteSession(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeleteSessionMutationResult = NonNullable<Awaited<ReturnType<typeof deleteSession>>>

    export type DeleteSessionMutationError = ErrorType<Error>
    export type DeleteSessionMutationVariables = {id: string}

    /** @summary Delete a session */
export const useDeleteSession = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteSession>>, TError,DeleteSessionMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deleteSession>>,
        TError,
        DeleteSessionMutationVariables,
        TContext
      > => {
      return useMutation(getDeleteSessionMutationOptions(options), queryClient);
    }

export const getAddSessionSetUrl = (id: string,) => {




  return `/api/sessions/${id}/sets`
}

/**
 * @summary Add a set to a session
 */
export const addSessionSet = async (id: string,
    addSessionSetBody: AddSessionSetBody, options?: Parameters<typeof customFetch>[1]): Promise<SetLog> => {

  return customFetch<SetLog>(getAddSessionSetUrl(id),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(addSessionSetBody)
  }
);}





export const getAddSessionSetMutationKey = () => ['addSessionSet'] as const;

export const getAddSessionSetMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof addSessionSet>>, TError,AddSessionSetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof addSessionSet>>, TError,AddSessionSetMutationVariables, TContext> => {

const mutationKey = getAddSessionSetMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof addSessionSet>>, AddSessionSetMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  addSessionSet(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type AddSessionSetMutationResult = NonNullable<Awaited<ReturnType<typeof addSessionSet>>>
    export type AddSessionSetMutationBody = BodyType<AddSessionSetBody>
    export type AddSessionSetMutationError = ErrorType<Error>
    export type AddSessionSetMutationVariables = {id: string;data: BodyType<AddSessionSetBody>}

    /** @summary Add a set to a session */
export const useAddSessionSet = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof addSessionSet>>, TError,AddSessionSetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof addSessionSet>>,
        TError,
        AddSessionSetMutationVariables,
        TContext
      > => {
      return useMutation(getAddSessionSetMutationOptions(options), queryClient);
    }

export const getUpdateSessionSetUrl = (id: string,) => {




  return `/api/sessions/${id}/sets`
}

/**
 * @summary Update a single set
 */
export const updateSessionSet = async (id: string,
    updateSessionSetBody: UpdateSessionSetBody, options?: Parameters<typeof customFetch>[1]): Promise<SetLog> => {

  return customFetch<SetLog>(getUpdateSessionSetUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updateSessionSetBody)
  }
);}





export const getUpdateSessionSetMutationKey = () => ['updateSessionSet'] as const;

export const getUpdateSessionSetMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateSessionSet>>, TError,UpdateSessionSetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updateSessionSet>>, TError,UpdateSessionSetMutationVariables, TContext> => {

const mutationKey = getUpdateSessionSetMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updateSessionSet>>, UpdateSessionSetMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updateSessionSet(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdateSessionSetMutationResult = NonNullable<Awaited<ReturnType<typeof updateSessionSet>>>
    export type UpdateSessionSetMutationBody = BodyType<UpdateSessionSetBody>
    export type UpdateSessionSetMutationError = ErrorType<Error>
    export type UpdateSessionSetMutationVariables = {id: string;data: BodyType<UpdateSessionSetBody>}

    /** @summary Update a single set */
export const useUpdateSessionSet = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updateSessionSet>>, TError,UpdateSessionSetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updateSessionSet>>,
        TError,
        UpdateSessionSetMutationVariables,
        TContext
      > => {
      return useMutation(getUpdateSessionSetMutationOptions(options), queryClient);
    }

export const getUpdatePartnerSessionSetUrl = (id: string,) => {




  return `/api/sessions/${id}/partner/sets`
}

/**
 * @summary Update the accepted partner's set weight and reps and mirror them to the caller twin
 */
export const updatePartnerSessionSet = async (id: string,
    updatePartnerSessionSetBody: UpdatePartnerSessionSetBody, options?: Parameters<typeof customFetch>[1]): Promise<SetLog> => {

  return customFetch<SetLog>(getUpdatePartnerSessionSetUrl(id),
  {
    ...options,
    method: 'PUT',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(updatePartnerSessionSetBody)
  }
);}





export const getUpdatePartnerSessionSetMutationKey = () => ['updatePartnerSessionSet'] as const;

export const getUpdatePartnerSessionSetMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updatePartnerSessionSet>>, TError,UpdatePartnerSessionSetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof updatePartnerSessionSet>>, TError,UpdatePartnerSessionSetMutationVariables, TContext> => {

const mutationKey = getUpdatePartnerSessionSetMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof updatePartnerSessionSet>>, UpdatePartnerSessionSetMutationVariables> = (props) => {
          const {id,data} = props ?? {};

          return  updatePartnerSessionSet(id,data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type UpdatePartnerSessionSetMutationResult = NonNullable<Awaited<ReturnType<typeof updatePartnerSessionSet>>>
    export type UpdatePartnerSessionSetMutationBody = BodyType<UpdatePartnerSessionSetBody>
    export type UpdatePartnerSessionSetMutationError = ErrorType<Error>
    export type UpdatePartnerSessionSetMutationVariables = {id: string;data: BodyType<UpdatePartnerSessionSetBody>}

    /** @summary Update the accepted partner's set weight and reps and mirror them to the caller twin */
export const useUpdatePartnerSessionSet = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof updatePartnerSessionSet>>, TError,UpdatePartnerSessionSetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof updatePartnerSessionSet>>,
        TError,
        UpdatePartnerSessionSetMutationVariables,
        TContext
      > => {
      return useMutation(getUpdatePartnerSessionSetMutationOptions(options), queryClient);
    }

export const getScanLabelUrl = () => {




  return `/api/scan-label`
}

/**
 * @summary AI nutrition label extraction from a photo (Server-Sent Events stream)
 */
export const scanLabel = async (scanLabelBody: ScanLabelBody, options?: Parameters<typeof customFetch>[1] & { retryDelay?: number; maxRetryDelay?: number; reconnect?: boolean; retryInitial?: boolean; shouldRetry?: (response: Response, attempt: number) => boolean; onRetry?: (error: unknown, attempt: number) => void; onOpen?: (response: Response) => void; onDisconnect?: (error?: unknown) => void }): Promise<AsyncIterable<string>> => {
    const formData = new FormData();
formData.append(`image`, scanLabelBody.image);
if(scanLabelBody.frontImage !== undefined) {
 formData.append(`frontImage`, scanLabelBody.frontImage);
 }

  const { retryDelay: _sseRetryDelay, maxRetryDelay: _sseMaxRetryDelay, reconnect: _sseReconnect, retryInitial: _sseRetryInitial, shouldRetry: _sseShouldRetry, onRetry: _sseOnRetry, onOpen: _sseOnOpen, onDisconnect: _sseOnDisconnect, ..._sseFetchOptions } = options ?? {};
  const _sseRetryOptions = { retryDelay: _sseRetryDelay, maxRetryDelay: _sseMaxRetryDelay, reconnect: _sseReconnect, retryInitial: _sseRetryInitial, shouldRetry: _sseShouldRetry, onRetry: _sseOnRetry, onOpen: _sseOnOpen, onDisconnect: _sseOnDisconnect };
  const _sseFetch = async (url: string, init?: globalThis.RequestInit): Promise<Response> => {
    const _sseResponse = await customFetch<Response>(url, (init ?? {}) as unknown as NonNullable<Parameters<typeof customFetch>[1]>);
    if (
      typeof (_sseResponse as { status?: unknown } | null)?.status !== 'number' ||
      typeof (_sseResponse as { headers?: { get?: unknown } } | null)?.headers?.get !== 'function' ||
      typeof (_sseResponse as { text?: unknown } | null)?.text !== 'function' ||
      (_sseResponse as { bodyUsed?: unknown } | null)?.bodyUsed === true ||
      (_sseResponse as { body?: { locked?: unknown } | null } | null)?.body?.locked === true
    ) {
      throw globalThis.Object.assign(new globalThis.TypeError("customFetch must resolve to the raw Response for a text/event-stream operation"), { orvalSseFatal: true });
    }
    return _sseResponse;
  };
  const _sseUrl = getScanLabelUrl();
  const requestInit: { body?: unknown } & NonNullable<Parameters<typeof customFetch>[1]> = {
    ..._sseFetchOptions,
    method: 'POST',
    headers: getHeaders({ Accept: 'text/event-stream' }, _sseFetchOptions?.headers),
    body: formData
  };
  const _sseInit = requestInit as unknown as globalThis.RequestInit;
  const res = await createEventStream.connect(_sseFetch, _sseUrl, _sseInit, _sseRetryOptions);
  if (!res.ok) {
    const errorBody = [204, 205, 304].includes(res.status) ? null : await res.text();
    const errorMediaType = res.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
    const isJsonError = errorMediaType === 'application/json' || errorMediaType.endsWith('+json') || errorMediaType === 'application/x-ndjson' || errorMediaType === 'application/nd-json';
    let errorData: unknown = {};
    if (errorBody) {
      if (isJsonError) {
        try {
          errorData = JSON.parse(errorBody);
        } catch {
          errorData = errorBody;
        }
      } else {
        errorData = errorBody;
      }
    }
    const err: globalThis.Error & {info?: unknown, status?: number} = new globalThis.Error();
    err.status = res.status;
    err.info = errorData;
    throw err;
  }
  const _sseStream = createEventStream<string>(res, _sseFetch, _sseUrl, _sseInit, _sseRetryOptions, undefined, undefined, 'text');
  return _sseStream;
}




export const getAnalyseDescriptionUrl = () => {




  return `/api/analyse-description`
}

/**
 * @summary AI nutrition estimate from a text description (Server-Sent Events stream)
 */
export const analyseDescription = async (analyseDescriptionBody: AnalyseDescriptionBody, options?: Parameters<typeof customFetch>[1] & { retryDelay?: number; maxRetryDelay?: number; reconnect?: boolean; retryInitial?: boolean; shouldRetry?: (response: Response, attempt: number) => boolean; onRetry?: (error: unknown, attempt: number) => void; onOpen?: (response: Response) => void; onDisconnect?: (error?: unknown) => void }): Promise<AsyncIterable<string>> => {

  const { retryDelay: _sseRetryDelay, maxRetryDelay: _sseMaxRetryDelay, reconnect: _sseReconnect, retryInitial: _sseRetryInitial, shouldRetry: _sseShouldRetry, onRetry: _sseOnRetry, onOpen: _sseOnOpen, onDisconnect: _sseOnDisconnect, ..._sseFetchOptions } = options ?? {};
  const _sseRetryOptions = { retryDelay: _sseRetryDelay, maxRetryDelay: _sseMaxRetryDelay, reconnect: _sseReconnect, retryInitial: _sseRetryInitial, shouldRetry: _sseShouldRetry, onRetry: _sseOnRetry, onOpen: _sseOnOpen, onDisconnect: _sseOnDisconnect };
  const _sseFetch = async (url: string, init?: globalThis.RequestInit): Promise<Response> => {
    const _sseResponse = await customFetch<Response>(url, (init ?? {}) as unknown as NonNullable<Parameters<typeof customFetch>[1]>);
    if (
      typeof (_sseResponse as { status?: unknown } | null)?.status !== 'number' ||
      typeof (_sseResponse as { headers?: { get?: unknown } } | null)?.headers?.get !== 'function' ||
      typeof (_sseResponse as { text?: unknown } | null)?.text !== 'function' ||
      (_sseResponse as { bodyUsed?: unknown } | null)?.bodyUsed === true ||
      (_sseResponse as { body?: { locked?: unknown } | null } | null)?.body?.locked === true
    ) {
      throw globalThis.Object.assign(new globalThis.TypeError("customFetch must resolve to the raw Response for a text/event-stream operation"), { orvalSseFatal: true });
    }
    return _sseResponse;
  };
  const _sseUrl = getAnalyseDescriptionUrl();
  const requestInit: { body?: unknown } & NonNullable<Parameters<typeof customFetch>[1]> = {
    ..._sseFetchOptions,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json',Accept: 'text/event-stream' }, _sseFetchOptions?.headers),
    body: JSON.stringify(analyseDescriptionBody)
  };
  const _sseInit = requestInit as unknown as globalThis.RequestInit;
  const res = await createEventStream.connect(_sseFetch, _sseUrl, _sseInit, _sseRetryOptions);
  if (!res.ok) {
    const errorBody = [204, 205, 304].includes(res.status) ? null : await res.text();
    const errorMediaType = res.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
    const isJsonError = errorMediaType === 'application/json' || errorMediaType.endsWith('+json') || errorMediaType === 'application/x-ndjson' || errorMediaType === 'application/nd-json';
    let errorData: unknown = {};
    if (errorBody) {
      if (isJsonError) {
        try {
          errorData = JSON.parse(errorBody);
        } catch {
          errorData = errorBody;
        }
      } else {
        errorData = errorBody;
      }
    }
    const err: globalThis.Error & {info?: unknown, status?: number} = new globalThis.Error();
    err.status = res.status;
    err.info = errorData;
    throw err;
  }
  const _sseStream = createEventStream<string>(res, _sseFetch, _sseUrl, _sseInit, _sseRetryOptions, undefined, undefined, 'text');
  return _sseStream;
}




export const getCreatePresignedUploadUrl = () => {




  return `/api/upload/presigned`
}

/**
 * @summary Get a presigned upload URL for cloud storage
 */
export const createPresignedUpload = async (createPresignedUploadBody: CreatePresignedUploadBody, options?: Parameters<typeof customFetch>[1]): Promise<CreatePresignedUpload200> => {

  return customFetch<CreatePresignedUpload200>(getCreatePresignedUploadUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createPresignedUploadBody)
  }
);}





export const getCreatePresignedUploadMutationKey = () => ['createPresignedUpload'] as const;

export const getCreatePresignedUploadMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createPresignedUpload>>, TError,CreatePresignedUploadMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof createPresignedUpload>>, TError,CreatePresignedUploadMutationVariables, TContext> => {

const mutationKey = getCreatePresignedUploadMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof createPresignedUpload>>, CreatePresignedUploadMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  createPresignedUpload(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type CreatePresignedUploadMutationResult = NonNullable<Awaited<ReturnType<typeof createPresignedUpload>>>
    export type CreatePresignedUploadMutationBody = BodyType<CreatePresignedUploadBody>
    export type CreatePresignedUploadMutationError = ErrorType<Error>
    export type CreatePresignedUploadMutationVariables = {data: BodyType<CreatePresignedUploadBody>}

    /** @summary Get a presigned upload URL for cloud storage */
export const useCreatePresignedUpload = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createPresignedUpload>>, TError,CreatePresignedUploadMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof createPresignedUpload>>,
        TError,
        CreatePresignedUploadMutationVariables,
        TContext
      > => {
      return useMutation(getCreatePresignedUploadMutationOptions(options), queryClient);
    }

export const getSignupWebUrl = () => {




  return `/api/signup`
}

/**
 * @summary Create an email/password account (web; mobile should use /api/mobile-auth/signup)
 */
export const signupWeb = async (signupWebBody: SignupWebBody, options?: Parameters<typeof customFetch>[1]): Promise<PublicUser> => {

  return customFetch<PublicUser>(getSignupWebUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(signupWebBody)
  }
);}





export const getSignupWebMutationKey = () => ['signupWeb'] as const;

export const getSignupWebMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof signupWeb>>, TError,SignupWebMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof signupWeb>>, TError,SignupWebMutationVariables, TContext> => {

const mutationKey = getSignupWebMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof signupWeb>>, SignupWebMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  signupWeb(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type SignupWebMutationResult = NonNullable<Awaited<ReturnType<typeof signupWeb>>>
    export type SignupWebMutationBody = BodyType<SignupWebBody>
    export type SignupWebMutationError = ErrorType<Error>
    export type SignupWebMutationVariables = {data: BodyType<SignupWebBody>}

    /** @summary Create an email/password account (web; mobile should use /api/mobile-auth/signup) */
export const useSignupWeb = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof signupWeb>>, TError,SignupWebMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof signupWeb>>,
        TError,
        SignupWebMutationVariables,
        TContext
      > => {
      return useMutation(getSignupWebMutationOptions(options), queryClient);
    }

export const getCheckCredentialsUrl = () => {




  return `/api/auth/login`
}

/**
 * @summary Validate email/password (no session issued; mobile should use /api/mobile-auth/login)
 */
export const checkCredentials = async (checkCredentialsBody: CheckCredentialsBody, options?: Parameters<typeof customFetch>[1]): Promise<PublicUser> => {

  return customFetch<PublicUser>(getCheckCredentialsUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(checkCredentialsBody)
  }
);}





export const getCheckCredentialsMutationKey = () => ['checkCredentials'] as const;

export const getCheckCredentialsMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof checkCredentials>>, TError,CheckCredentialsMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof checkCredentials>>, TError,CheckCredentialsMutationVariables, TContext> => {

const mutationKey = getCheckCredentialsMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof checkCredentials>>, CheckCredentialsMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  checkCredentials(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type CheckCredentialsMutationResult = NonNullable<Awaited<ReturnType<typeof checkCredentials>>>
    export type CheckCredentialsMutationBody = BodyType<CheckCredentialsBody>
    export type CheckCredentialsMutationError = ErrorType<Error>
    export type CheckCredentialsMutationVariables = {data: BodyType<CheckCredentialsBody>}

    /** @summary Validate email/password (no session issued; mobile should use /api/mobile-auth/login) */
export const useCheckCredentials = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof checkCredentials>>, TError,CheckCredentialsMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof checkCredentials>>,
        TError,
        CheckCredentialsMutationVariables,
        TContext
      > => {
      return useMutation(getCheckCredentialsMutationOptions(options), queryClient);
    }

export const getMobileSignupUrl = () => {




  return `/api/mobile-auth/signup`
}

/**
 * @summary Create an account and return a bearer token.
 */
export const mobileSignup = async (mobileSignupBody: MobileSignupBody, options?: Parameters<typeof customFetch>[1]): Promise<MobileSignup201> => {

  return customFetch<MobileSignup201>(getMobileSignupUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(mobileSignupBody)
  }
);}





export const getMobileSignupMutationKey = () => ['mobileSignup'] as const;

export const getMobileSignupMutationOptions = <TError = ErrorType<MobileSignup400 | MobileSignup409 | MobileSignup500>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof mobileSignup>>, TError,MobileSignupMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof mobileSignup>>, TError,MobileSignupMutationVariables, TContext> => {

const mutationKey = getMobileSignupMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof mobileSignup>>, MobileSignupMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  mobileSignup(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type MobileSignupMutationResult = NonNullable<Awaited<ReturnType<typeof mobileSignup>>>
    export type MobileSignupMutationBody = BodyType<MobileSignupBody>
    export type MobileSignupMutationError = ErrorType<MobileSignup400 | MobileSignup409 | MobileSignup500>
    export type MobileSignupMutationVariables = {data: BodyType<MobileSignupBody>}

    /** @summary Create an account and return a bearer token. */
export const useMobileSignup = <TError = ErrorType<MobileSignup400 | MobileSignup409 | MobileSignup500>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof mobileSignup>>, TError,MobileSignupMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof mobileSignup>>,
        TError,
        MobileSignupMutationVariables,
        TContext
      > => {
      return useMutation(getMobileSignupMutationOptions(options), queryClient);
    }

export const getMobileLoginUrl = () => {




  return `/api/mobile-auth/login`
}

/**
 * @summary Exchange credentials for a bearer token.
 */
export const mobileLogin = async (mobileLoginBody: MobileLoginBody, options?: Parameters<typeof customFetch>[1]): Promise<MobileLogin200> => {

  return customFetch<MobileLogin200>(getMobileLoginUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(mobileLoginBody)
  }
);}





export const getMobileLoginMutationKey = () => ['mobileLogin'] as const;

export const getMobileLoginMutationOptions = <TError = ErrorType<MobileLogin400 | MobileLogin401 | MobileLogin500>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof mobileLogin>>, TError,MobileLoginMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof mobileLogin>>, TError,MobileLoginMutationVariables, TContext> => {

const mutationKey = getMobileLoginMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof mobileLogin>>, MobileLoginMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  mobileLogin(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type MobileLoginMutationResult = NonNullable<Awaited<ReturnType<typeof mobileLogin>>>
    export type MobileLoginMutationBody = BodyType<MobileLoginBody>
    export type MobileLoginMutationError = ErrorType<MobileLogin400 | MobileLogin401 | MobileLogin500>
    export type MobileLoginMutationVariables = {data: BodyType<MobileLoginBody>}

    /** @summary Exchange credentials for a bearer token. */
export const useMobileLogin = <TError = ErrorType<MobileLogin400 | MobileLogin401 | MobileLogin500>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof mobileLogin>>, TError,MobileLoginMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof mobileLogin>>,
        TError,
        MobileLoginMutationVariables,
        TContext
      > => {
      return useMutation(getMobileLoginMutationOptions(options), queryClient);
    }

export const getGetMobileAuthMeUrl = () => {




  return `/api/mobile-auth/me`
}

/**
 * @summary The user for the supplied bearer token.
 */
export const getMobileAuthMe = async ( options?: Parameters<typeof customFetch>[1]): Promise<GetMobileAuthMe200> => {

  return customFetch<GetMobileAuthMe200>(getGetMobileAuthMeUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getGetMobileAuthMeQueryKey = () => {
    const queryKey = [
    `/api/mobile-auth/me`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, ErrorType<GetMobileAuthMe401>>;
    }


export const getGetMobileAuthMeQueryOptions = <TData = Awaited<ReturnType<typeof getMobileAuthMe>>, TError = ErrorType<GetMobileAuthMe401>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getMobileAuthMe>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getGetMobileAuthMeQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof getMobileAuthMe>>> = ({ signal }) => getMobileAuthMe({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof getMobileAuthMe>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, TError> }
}

export type GetMobileAuthMeQueryResult = NonNullable<Awaited<ReturnType<typeof getMobileAuthMe>>>
export type GetMobileAuthMeQueryError = ErrorType<GetMobileAuthMe401>


/** @summary The user for the supplied bearer token. */
export function useGetMobileAuthMe<TData = Awaited<ReturnType<typeof getMobileAuthMe>>, TError = ErrorType<GetMobileAuthMe401>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof getMobileAuthMe>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof getMobileAuthMe>>,
          TError,
          Awaited<ReturnType<typeof getMobileAuthMe>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, TError> }
/** @summary The user for the supplied bearer token. */
export function useGetMobileAuthMe<TData = Awaited<ReturnType<typeof getMobileAuthMe>>, TError = ErrorType<GetMobileAuthMe401>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getMobileAuthMe>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof getMobileAuthMe>>,
          TError,
          Awaited<ReturnType<typeof getMobileAuthMe>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, TError> }
/** @summary The user for the supplied bearer token. */
export function useGetMobileAuthMe<TData = Awaited<ReturnType<typeof getMobileAuthMe>>, TError = ErrorType<GetMobileAuthMe401>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getMobileAuthMe>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, TError> }
/** @summary The user for the supplied bearer token. */
export function useGetMobileAuthMe<TData = Awaited<ReturnType<typeof getMobileAuthMe>>, TError = ErrorType<GetMobileAuthMe401>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof getMobileAuthMe>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, TError> } {

  const queryOptions = getGetMobileAuthMeQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof getMobileAuthMe>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getListCoopPresetsUrl = () => {




  return `/api/coop-presets`
}

/**
 * @summary List the accepted pair's shared co-op workout presets
 */
export const listCoopPresets = async ( options?: Parameters<typeof customFetch>[1]): Promise<CoopWorkoutPreset[]> => {

  return customFetch<CoopWorkoutPreset[]>(getListCoopPresetsUrl(),
  {
    ...options,
    method: 'GET'


  }
);}





export const getListCoopPresetsQueryKey = () => {
    const queryKey = [
    `/api/coop-presets`
    ] as const;
    return queryKey as DataTag<typeof queryKey, Awaited<ReturnType<typeof listCoopPresets>>, ErrorType<Error>>;
    }


export const getListCoopPresetsQueryOptions = <TData = Awaited<ReturnType<typeof listCoopPresets>>, TError = ErrorType<Error>>( options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listCoopPresets>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
) => {

const {query: queryOptions, request: requestOptions} = options ?? {};

  const queryKey =  queryOptions?.queryKey ?? getListCoopPresetsQueryKey();



    const queryFn: QueryFunction<Awaited<ReturnType<typeof listCoopPresets>>> = ({ signal }) => listCoopPresets({ signal, ...requestOptions });





   return  { queryKey, queryFn, ...queryOptions} as UseQueryOptions<Awaited<ReturnType<typeof listCoopPresets>>, TError, TData> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listCoopPresets>>, TError> }
}

export type ListCoopPresetsQueryResult = NonNullable<Awaited<ReturnType<typeof listCoopPresets>>>
export type ListCoopPresetsQueryError = ErrorType<Error>


/** @summary List the accepted pair's shared co-op workout presets */
export function useListCoopPresets<TData = Awaited<ReturnType<typeof listCoopPresets>>, TError = ErrorType<Error>>(
  options: { query:Partial<UseQueryOptions<Awaited<ReturnType<typeof listCoopPresets>>, TError, TData>> & Pick<
        DefinedInitialDataOptions<
          Awaited<ReturnType<typeof listCoopPresets>>,
          TError,
          Awaited<ReturnType<typeof listCoopPresets>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  DefinedUseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listCoopPresets>>, TError> }
/** @summary List the accepted pair's shared co-op workout presets */
export function useListCoopPresets<TData = Awaited<ReturnType<typeof listCoopPresets>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listCoopPresets>>, TError, TData>> & Pick<
        UndefinedInitialDataOptions<
          Awaited<ReturnType<typeof listCoopPresets>>,
          TError,
          Awaited<ReturnType<typeof listCoopPresets>>
        > , 'initialData'
      >, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listCoopPresets>>, TError> }
/** @summary List the accepted pair's shared co-op workout presets */
export function useListCoopPresets<TData = Awaited<ReturnType<typeof listCoopPresets>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listCoopPresets>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
  ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listCoopPresets>>, TError> }
/** @summary List the accepted pair's shared co-op workout presets */
export function useListCoopPresets<TData = Awaited<ReturnType<typeof listCoopPresets>>, TError = ErrorType<Error>>(
  options?: { query?:Partial<UseQueryOptions<Awaited<ReturnType<typeof listCoopPresets>>, TError, TData>>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient
 ):  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listCoopPresets>>, TError> } {

  const queryOptions = getListCoopPresetsQueryOptions(options)

  const query = useQuery(queryOptions, queryClient) as  UseQueryResult<TData, TError> & { queryKey: DataTag<QueryKey, Awaited<ReturnType<typeof listCoopPresets>>, TError> };

  return withQueryKey(query, queryOptions.queryKey);
}







export const getCreateCoopPresetUrl = () => {




  return `/api/coop-presets`
}

/**
 * @summary Save a finished co-op session as a shared preset
 */
export const createCoopPreset = async (createCoopPresetBody: CreateCoopPresetBody, options?: Parameters<typeof customFetch>[1]): Promise<CoopWorkoutPreset> => {

  return customFetch<CoopWorkoutPreset>(getCreateCoopPresetUrl(),
  {
    ...options,
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }, options?.headers),
    body: JSON.stringify(createCoopPresetBody)
  }
);}





export const getCreateCoopPresetMutationKey = () => ['createCoopPreset'] as const;

export const getCreateCoopPresetMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createCoopPreset>>, TError,CreateCoopPresetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof createCoopPreset>>, TError,CreateCoopPresetMutationVariables, TContext> => {

const mutationKey = getCreateCoopPresetMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof createCoopPreset>>, CreateCoopPresetMutationVariables> = (props) => {
          const {data} = props ?? {};

          return  createCoopPreset(data,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type CreateCoopPresetMutationResult = NonNullable<Awaited<ReturnType<typeof createCoopPreset>>>
    export type CreateCoopPresetMutationBody = BodyType<CreateCoopPresetBody>
    export type CreateCoopPresetMutationError = ErrorType<Error>
    export type CreateCoopPresetMutationVariables = {data: BodyType<CreateCoopPresetBody>}

    /** @summary Save a finished co-op session as a shared preset */
export const useCreateCoopPreset = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof createCoopPreset>>, TError,CreateCoopPresetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof createCoopPreset>>,
        TError,
        CreateCoopPresetMutationVariables,
        TContext
      > => {
      return useMutation(getCreateCoopPresetMutationOptions(options), queryClient);
    }

export const getDeleteCoopPresetUrl = (id: string,) => {




  return `/api/coop-presets/${id}`
}

/**
 * @summary Delete one shared co-op workout preset
 */
export const deleteCoopPreset = async (id: string, options?: Parameters<typeof customFetch>[1]): Promise<DeleteCoopPreset200> => {

  return customFetch<DeleteCoopPreset200>(getDeleteCoopPresetUrl(id),
  {
    ...options,
    method: 'DELETE'


  }
);}





export const getDeleteCoopPresetMutationKey = () => ['deleteCoopPreset'] as const;

export const getDeleteCoopPresetMutationOptions = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteCoopPreset>>, TError,DeleteCoopPresetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
): UseMutationOptions<Awaited<ReturnType<typeof deleteCoopPreset>>, TError,DeleteCoopPresetMutationVariables, TContext> => {

const mutationKey = getDeleteCoopPresetMutationKey();
const {mutation: mutationOptions, request: requestOptions} = options ?
      options.mutation && 'mutationKey' in options.mutation && options.mutation.mutationKey ?
      options
      : {...options, mutation: {...options.mutation, mutationKey}}
      : {mutation: { mutationKey, }, request: undefined};




      const mutationFn: MutationFunction<Awaited<ReturnType<typeof deleteCoopPreset>>, DeleteCoopPresetMutationVariables> = (props) => {
          const {id} = props ?? {};

          return  deleteCoopPreset(id,requestOptions)
        }






  return  { mutationFn, ...mutationOptions }}

    export type DeleteCoopPresetMutationResult = NonNullable<Awaited<ReturnType<typeof deleteCoopPreset>>>

    export type DeleteCoopPresetMutationError = ErrorType<Error>
    export type DeleteCoopPresetMutationVariables = {id: string}

    /** @summary Delete one shared co-op workout preset */
export const useDeleteCoopPreset = <TError = ErrorType<Error>,
    TContext = unknown>(options?: { mutation?:UseMutationOptions<Awaited<ReturnType<typeof deleteCoopPreset>>, TError,DeleteCoopPresetMutationVariables, TContext>, request?: SecondParameter<typeof customFetch>}
 , queryClient?: QueryClient): UseMutationResult<
        Awaited<ReturnType<typeof deleteCoopPreset>>,
        TError,
        DeleteCoopPresetMutationVariables,
        TContext
      > => {
      return useMutation(getDeleteCoopPresetMutationOptions(options), queryClient);
    }

