export class ApiError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

export const asArray = <T>(x: T | T[] | undefined | null | ''): T[] => (x == null || x === '' ? [] : Array.isArray(x) ? x : [x]);

export const num = (x: unknown): number => (typeof x === 'number' ? x : Number(String(x ?? '').trim()));

/**
 * GET a data.go.kr endpoint. The serviceKey must be the *Decoding* key: URLSearchParams encodes it once.
 * Gateway errors come back as XML (or as JSON OpenAPI_ServiceResponse) even when JSON was requested.
 */
export async function getJson(base: string, params: Record<string, string | number>, serviceKey: string): Promise<any> {
  const url = new URL(base);
  url.searchParams.set('serviceKey', serviceKey);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url.toString(), { headers: { accept: 'application/json' } });
  const text = (await res.text()).trim();
  if (text.startsWith('<')) {
    const msg = /<returnAuthMsg>([^<]*)</.exec(text)?.[1] ?? /<errMsg>([^<]*)</.exec(text)?.[1] ?? /<resultMsg>([^<]*)</.exec(text)?.[1] ?? 'XML error';
    const code = /<returnReasonCode>([^<]*)</.exec(text)?.[1] ?? /<resultCode>([^<]*)</.exec(text)?.[1];
    throw new ApiError(`${msg} (HTTP ${res.status})`, code);
  }
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(`non-JSON response (HTTP ${res.status}): ${text.slice(0, 120)}`);
  }
  const gw = json?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (gw) throw new ApiError(`${gw.errMsg ?? ''} ${gw.returnAuthMsg ?? ''}`.trim(), gw.returnReasonCode);
  return json;
}

/** route-number matching across providers: "30" == "30", "07" == "7", "첨단30" ≈ "30", "마을788" ≈ "788" */
export function routeNoMatchRank(query: string, candidate: string): number {
  const q = query.trim();
  const c = String(candidate).trim();
  if (c === q) return 0;
  const digits = /^\d+$/;
  if (digits.test(q) && digits.test(c) && Number(q) === Number(c)) return 1;
  const stripped = c.replace(/^[^\d]+/, '');
  if (stripped === q || (digits.test(q) && digits.test(stripped) && Number(stripped) === Number(q))) return 2;
  return -1;
}
