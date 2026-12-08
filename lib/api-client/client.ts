import {
  ApiErrorResponseSchema,
  type ErrorCode,
} from '../contracts/errors';
import type { CreateOrgInput, CreateOrgResponse } from '../contracts/orgs';
import type {
  AddMemberInput,
  AddMemberResponse,
  AdminOverviewResponse,
  AuditLogsQuery,
  AuditLogsResponse,
  CancelTokenInput,
  CancelTokenResponse,
  OrgReportsQuery,
  OrgReportsResponse,
  RecallTokenInput,
  RecallTokenResponse,
  UndoLastActionInput,
  UndoLastActionResponse,
} from '../contracts/p1';
import type { PublicTokenApiResponse } from '../contracts/public';
import type {
  AdvanceQueueInput,
  AdvanceQueueResponse,
} from '../contracts/queue';
import type {
  OpenSessionInput,
  OpenSessionResponse,
  SetSessionStatusInput,
  SetSessionStatusResponse,
} from '../contracts/sessions';
import type { SessionStateResponse } from '../contracts/state';
import type { IssueTokenInput, IssueTokenResponse } from '../contracts/tokens';

export class ApiClientError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: number;
  public readonly requestId: string | null;

  constructor(
    code: ErrorCode,
    httpStatus: number,
    message: string,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.requestId = requestId;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => string | null | Promise<string | null>;
  refreshAccessToken?: () => string | null | Promise<string | null>;
  networkRetryDelaysMs?: number[];
}

export interface RequestOptions {
  signal?: AbortSignal;
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}

function isTransientNetworkError(err: unknown): boolean {
  if (isAbortError(err)) return false;
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(
      err.message,
    );
  }
  return false;
}

function canSafelyRetryNetwork(method: 'GET' | 'POST', body: unknown): boolean {
  if (method === 'GET') return true;
  if (
    body &&
    typeof body === 'object' &&
    typeof (body as Record<string, unknown>).idempotencyKey === 'string' &&
    ((body as Record<string, unknown>).idempotencyKey as string).length > 0
  ) {
    return true;
  }
  return false;
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(new DOMException('The operation was aborted.', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

export interface HealthResponse {
  ok: boolean;
  timestamp: string;
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchFn =
    options.fetchImpl ??
    ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const retryDelays = options.networkRetryDelaysMs ?? [300, 750];

  async function request<TResponse>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    reqOptions?: RequestOptions,
  ): Promise<TResponse> {
    const performFetch = async (overrideToken?: string | null) => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };

      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const token =
        overrideToken !== undefined
          ? overrideToken
          : options.getAccessToken
            ? await options.getAccessToken()
            : null;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['X-Supabase-Auth'] = `Bearer ${token}`;
      }

      return fetchFn(`${baseUrl}${path}`, {
        method,
        headers,
        credentials: 'include',
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(reqOptions?.signal ? { signal: reqOptions.signal } : {}),
      });
    };

    const performFetchWithNetworkRetry = async (
      overrideToken?: string | null,
    ): Promise<Response> => {
      const maxRetries = canSafelyRetryNetwork(method, body)
        ? retryDelays.length
        : 0;
      let attempt = 0;
      for (;;) {
        try {
          return await performFetch(overrideToken);
        } catch (err) {
          if (isTransientNetworkError(err)) {
            if (attempt < maxRetries && !reqOptions?.signal?.aborted) {
              const delay = retryDelays[attempt] ?? 300;
              attempt += 1;
              await waitMs(delay, reqOptions?.signal);
              continue;
            }
            throw new ApiClientError(
              'INTERNAL',
              0,
              'Connection briefly interrupted. Please check your network and try again.',
              null,
            );
          }
          throw err;
        }
      }
    };

    let res = await performFetchWithNetworkRetry();

    if (res.status === 401 && options.refreshAccessToken) {
      const refreshedToken = await options.refreshAccessToken();
      if (refreshedToken) {
        res = await performFetchWithNetworkRetry(refreshedToken);
      }
    }

    const requestId = res.headers.get('x-request-id');
    const text = await res.text();
    let parsedJson: unknown = null;

    if (text.length > 0) {
      try {
        parsedJson = JSON.parse(text);
      } catch {
        if (!res.ok) {
          throw new ApiClientError(
            'INTERNAL',
            res.status,
            'Server returned an unreadable error response.',
            requestId,
          );
        }
        throw new ApiClientError(
          'INTERNAL',
          res.status,
          'Server returned invalid JSON.',
          requestId,
        );
      }
    }

    if (!res.ok) {
      const errParsed = ApiErrorResponseSchema.safeParse(parsedJson);
      if (errParsed.success) {
        throw new ApiClientError(
          errParsed.data.error.code,
          res.status,
          errParsed.data.error.message,
          requestId,
        );
      }
      throw new ApiClientError(
        res.status === 401
          ? 'UNAUTHENTICATED'
          : res.status === 404
            ? 'NOT_FOUND'
            : res.status === 429
              ? 'RATE_LIMITED'
              : 'INTERNAL',
        res.status,
        `Request failed with status ${res.status}.`,
        requestId,
      );
    }

    return parsedJson as TResponse;
  }

  return {
    healthCheck(reqOptions?: RequestOptions) {
      return request<HealthResponse>('GET', '/api/health', undefined, reqOptions);
    },

    createOrg(input: CreateOrgInput, reqOptions?: RequestOptions) {
      return request<CreateOrgResponse>('POST', '/api/orgs', input, reqOptions);
    },

    openSession(
      orgId: string,
      input: OpenSessionInput,
      reqOptions?: RequestOptions,
    ) {
      const payload: OpenSessionInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<OpenSessionResponse>(
        'POST',
        `/api/orgs/${encodeURIComponent(orgId)}/sessions`,
        payload,
        reqOptions,
      );
    },

    issueToken(
      sessionId: string,
      input: IssueTokenInput = {},
      reqOptions?: RequestOptions,
    ) {
      const payload: IssueTokenInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<IssueTokenResponse>(
        'POST',
        `/api/sessions/${encodeURIComponent(sessionId)}/tokens`,
        payload,
        reqOptions,
      );
    },

    advanceQueue(
      sessionId: string,
      input: Omit<AdvanceQueueInput, 'idempotencyKey'> & {
        idempotencyKey?: string;
      },
      reqOptions?: RequestOptions,
    ) {
      const payload: AdvanceQueueInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<AdvanceQueueResponse>(
        'POST',
        `/api/sessions/${encodeURIComponent(sessionId)}/advance`,
        payload,
        reqOptions,
      );
    },

    setSessionStatus(
      sessionId: string,
      input: Omit<SetSessionStatusInput, 'idempotencyKey'> & {
        idempotencyKey?: string;
      },
      reqOptions?: RequestOptions,
    ) {
      const payload: SetSessionStatusInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<SetSessionStatusResponse>(
        'POST',
        `/api/sessions/${encodeURIComponent(sessionId)}/status`,
        payload,
        reqOptions,
      );
    },

    getSessionState(sessionId: string, reqOptions?: RequestOptions) {
      return request<SessionStateResponse>(
        'GET',
        `/api/sessions/${encodeURIComponent(sessionId)}/state`,
        undefined,
        reqOptions,
      );
    },

    getPublicTokenStatus(publicCode: string, reqOptions?: RequestOptions) {
      return request<PublicTokenApiResponse>(
        'GET',
        `/api/public/token/${encodeURIComponent(publicCode)}`,
        undefined,
        reqOptions,
      );
    },

    recallToken(
      tokenId: string,
      input: Omit<RecallTokenInput, 'idempotencyKey'> & {
        idempotencyKey?: string;
      },
      reqOptions?: RequestOptions,
    ) {
      const payload: RecallTokenInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<RecallTokenResponse>(
        'POST',
        `/api/tokens/${encodeURIComponent(tokenId)}/recall`,
        payload,
        reqOptions,
      );
    },

    cancelToken(
      tokenId: string,
      input: Omit<CancelTokenInput, 'idempotencyKey'> & {
        idempotencyKey?: string;
      },
      reqOptions?: RequestOptions,
    ) {
      const payload: CancelTokenInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<CancelTokenResponse>(
        'POST',
        `/api/tokens/${encodeURIComponent(tokenId)}/cancel`,
        payload,
        reqOptions,
      );
    },

    undoLastAction(
      sessionId: string,
      input: Omit<UndoLastActionInput, 'idempotencyKey'> & {
        idempotencyKey?: string;
      },
      reqOptions?: RequestOptions,
    ) {
      const payload: UndoLastActionInput = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(),
      };
      return request<UndoLastActionResponse>(
        'POST',
        `/api/sessions/${encodeURIComponent(sessionId)}/undo`,
        payload,
        reqOptions,
      );
    },

    addMember(
      orgId: string,
      input: AddMemberInput,
      reqOptions?: RequestOptions,
    ) {
      return request<AddMemberResponse>(
        'POST',
        `/api/orgs/${encodeURIComponent(orgId)}/members`,
        input,
        reqOptions,
      );
    },

    getOrgReports(
      orgId: string,
      query: OrgReportsQuery = {},
      reqOptions?: RequestOptions,
    ) {
      const qs =
        query.days !== undefined
          ? `?days=${encodeURIComponent(String(query.days))}`
          : '';
      return request<OrgReportsResponse>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgId)}/reports${qs}`,
        undefined,
        reqOptions,
      );
    },

    getOrgAuditLogs(
      orgId: string,
      query: AuditLogsQuery = {},
      reqOptions?: RequestOptions,
    ) {
      const qs =
        query.limit !== undefined
          ? `?limit=${encodeURIComponent(String(query.limit))}`
          : '';
      return request<AuditLogsResponse>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgId)}/audit${qs}`,
        undefined,
        reqOptions,
      );
    },

    getAdminOverview(reqOptions?: RequestOptions) {
      return request<AdminOverviewResponse>(
        'GET',
        '/api/admin/overview',
        undefined,
        reqOptions,
      );
    },
  };
}

export type QueuePulseApiClient = ReturnType<typeof createApiClient>;
export const apiClient = createApiClient();
