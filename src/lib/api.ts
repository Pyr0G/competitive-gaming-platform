import type { ApiError } from "../../shared/contracts";

export class RequestError extends Error {
  constructor(
    public code: string,
    public status = 0,
  ) {
    super(code);
  }
}

export type ApiRequestOptions = RequestInit & { retryRateLimitsUntil?: number };
export type Request = <T>(
  path: string,
  options?: ApiRequestOptions,
) => Promise<T>;

function waitForRetry(delay: number, signal?: AbortSignal | null) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, delay);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

export async function fetchApi<T>(
  path: string,
  { retryRateLimitsUntil, ...options }: ApiRequestOptions = {},
  csrfToken: string | null = null,
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body) headers.set("Content-Type", "application/json");
  if (csrfToken && options.method && !["GET", "HEAD"].includes(options.method))
    headers.set("X-CSRF-Token", csrfToken);
  for (;;) {
    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        ...options,
        headers,
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError")
        throw error;
      throw new RequestError("network");
    }
    const result = (await response.json().catch(() => null)) as T & ApiError;
    if (response.ok) return result;
    const error = new RequestError(
      result?.error?.code || "generic",
      response.status,
    );
    const seconds = response.headers.get("Retry-After") ?? "";
    if (
      !retryRateLimitsUntil ||
      response.status !== 429 ||
      !/^\d+$/.test(seconds)
    )
      throw error;
    const delay = Math.max(1, Number(seconds)) * 1000;
    if (Date.now() + delay >= retryRateLimitsUntil) throw error;
    await waitForRetry(delay, options.signal);
    if (Date.now() >= retryRateLimitsUntil) throw error;
  }
}

export function json(method: string, body?: unknown): RequestInit {
  return {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}
