export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}
export interface AuthSession {
  localId: string;
  idToken: string;
  refreshToken: string;
}
export type Fields = Record<string, unknown>;

export async function jsonRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const upstream = String(body.error?.message || body.error?.status || 'UPSTREAM_ERROR');
    if (upstream.includes('OPERATION_NOT_ALLOWED') || upstream.includes('ADMIN_ONLY_OPERATION'))
      throw new ApiError(
        503,
        'AUTH_PROVIDER_DISABLED',
        'Anonymous Todo sign-in is not enabled. Integration creation is waiting for Todo authentication setup.'
      );
    if (
      response.status === 401 ||
      upstream.includes('INVALID_ID_TOKEN') ||
      upstream.includes('TOKEN_EXPIRED')
    )
      throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Please sign in again.');
    if (response.status === 403)
      throw new ApiError(403, 'PERMISSION_DENIED', 'This account cannot access that integration.');
    if (response.status === 404) throw new ApiError(404, 'NOT_FOUND', 'Integration not found.');
    if (response.status === 409)
      throw new ApiError(
        409,
        'ALREADY_EXISTS',
        'This request has already been submitted. Refresh your integration list before trying again.'
      );
    if (
      upstream.includes('INVALID_LOGIN_CREDENTIALS') ||
      upstream.includes('INVALID_PASSWORD') ||
      upstream.includes('EMAIL_NOT_FOUND')
    )
      throw new ApiError(401, 'INVALID_CONNECTION', 'The integration URL is invalid.');
    throw new ApiError(
      502,
      'FIREBASE_UNAVAILABLE',
      'Firebase could not finish this request. Please try again.'
    );
  }
  return body as T;
}

export function authRequest<T>(key: string, operation: string, body: unknown): Promise<T> {
  return jsonRequest(`https://identitytoolkit.googleapis.com/v1/accounts:${operation}?key=${key}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}
export async function verifyGoogleToken(key: string, project: string, token: string) {
  if (!token || token.length > 8192)
    throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in with Google to continue.');
  let claims: {
    sub?: string;
    aud?: string;
    iss?: string;
    firebase?: { sign_in_provider?: string };
  };
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  } catch {
    throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in with Google to continue.');
  }
  if (
    claims.aud !== project ||
    claims.iss !== `https://securetoken.google.com/${project}` ||
    claims.firebase?.sign_in_provider !== 'google.com'
  )
    throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in with Google to continue.');
  // accounts:lookup validates the supplied Firebase token, including signature and expiry.
  const result = await authRequest<{ users?: { localId: string }[] }>(key, 'lookup', {
    idToken: token
  });
  const user = result.users?.[0];
  if (!claims.sub || !user || user.localId !== claims.sub)
    throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in with Google to continue.');
  return user.localId;
}

function value(v: unknown): unknown {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number')
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  return { mapValue: { fields: encode(v as Fields) } };
}
export const encode = (fields: Fields): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, value(v)]));
export function decode(fields: Record<string, any> = {}): Fields {
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [
      k,
      'stringValue' in v
        ? v.stringValue
        : 'booleanValue' in v
          ? v.booleanValue
          : 'integerValue' in v
            ? Number(v.integerValue)
            : 'doubleValue' in v
              ? v.doubleValue
              : 'timestampValue' in v
                ? v.timestampValue
                : 'mapValue' in v
                  ? decode(v.mapValue.fields)
                  : null
    ])
  );
}
export class Store {
  readonly root: string;
  readonly endpoint: string;
  constructor(
    project: string,
    private token: string
  ) {
    this.root = `projects/${project}/databases/(default)/documents`;
    this.endpoint = `https://firestore.googleapis.com/v1/${this.root}`;
  }
  private headers() {
    return { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' };
  }
  async get(path: string) {
    const doc = await jsonRequest<{ fields?: Record<string, unknown> }>(
      `${this.endpoint}/${path}`,
      { headers: this.headers() }
    );
    return decode(doc.fields);
  }
  async list(path: string) {
    // Dashboard is bounded; pagination is returned explicitly rather than silently dropping records.
    const result = await jsonRequest<{
      documents?: { name: string; fields: Record<string, unknown> }[];
      nextPageToken?: string;
    }>(`${this.endpoint}/${path}?pageSize=100`, { headers: this.headers() });
    return {
      records: (result.documents || []).map((d) => ({
        id: d.name.split('/').at(-1)!,
        ...decode(d.fields)
      })),
      nextPageToken: result.nextPageToken
    };
  }
  async write(
    path: string,
    fields: Fields,
    options: { create?: boolean; serverTime?: string; patch?: boolean } = {}
  ) {
    const write = {
      update: { name: `${this.root}/${path}`, fields: encode(fields) },
      ...(options.create ? { currentDocument: { exists: false } } : {}),
      ...(options.patch ? { updateMask: { fieldPaths: Object.keys(fields) } } : {}),
      ...(options.serverTime
        ? {
            updateTransforms: [{ fieldPath: options.serverTime, setToServerValue: 'REQUEST_TIME' }]
          }
        : {})
    };
    await jsonRequest(`${this.endpoint}:commit`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ writes: [write] })
    });
  }
  async remove(path: string) {
    await jsonRequest(`${this.endpoint}/${path}`, { method: 'DELETE', headers: this.headers() });
  }
}
