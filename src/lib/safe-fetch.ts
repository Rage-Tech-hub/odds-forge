// ─────────────────────────────────────────────────────────────
// Safe JSON fetch helper for client components.
// Never throws `Unexpected token '<', "<!doctype "... is not valid JSON`
// when a proxy, gateway, or server returns HTML or an empty body.
// ─────────────────────────────────────────────────────────────

export type SafeFetchResult<T> = {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
};

export async function safeFetchJson<T = Record<string, unknown>>(
  url: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<SafeFetchResult<T>> {
  const { timeoutMs = 45_000, ...rest } = init ?? {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...rest,
      headers: {
        Accept: "application/json",
        ...(rest.headers ?? {}),
      },
      signal: rest.signal ?? controller.signal,
    });

    const text = await res.text();
    const trimmed = text.trim();

    if (!trimmed) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error:
          res.status === 504 || res.status === 502 || res.status === 408
            ? "SportyBet took too long to respond — please tap again."
            : `Empty response from server (HTTP ${res.status}). Please try again.`,
      };
    }

    // Detect HTML error pages (e.g. proxy 502/504, Next.js error page, WAF page)
    if (trimmed.startsWith("<")) {
      const friendly =
        res.status === 504 || res.status === 408
          ? "Request timed out talking to SportyBet — please tap again."
          : res.status === 502 || res.status === 503
            ? "SportyBet connection was briefly busy — please tap again in a moment."
            : res.status === 413
              ? "Too many picks in one request — SportyBet allows up to 50 picks."
              : res.status === 404
                ? "Could not find that booking code."
                : `Server returned an unexpected response (HTTP ${res.status}). Please tap again.`;
      return {
        ok: false,
        status: res.status,
        data: null,
        error: friendly,
      };
    }

    let parsed: T;
    try {
      parsed = JSON.parse(trimmed) as T;
    } catch {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `Unexpected server response (HTTP ${res.status}). Please try again.`,
      };
    }

    if (!res.ok) {
      const errField =
        parsed && typeof parsed === "object" && "error" in parsed
          ? String((parsed as Record<string, unknown>).error ?? "")
          : "";
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: errField || `Request failed (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
      error: null,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        ok: false,
        status: 408,
        data: null,
        error: "SportyBet took too long to respond — please tap again.",
      };
    }
    return {
      ok: false,
      status: 0,
      data: null,
      error: "Network connection interrupted — check your connection and try again.",
    };
  } finally {
    clearTimeout(timer);
  }
}
