import type { IncomingMessage, ServerResponse } from 'node:http';

export interface ApiRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string | undefined>;
  body: unknown;
  cookies: Record<string, string>;
  secure: boolean;
  /**
   * The client's network address, used only to key the sign-in lockout (hashed before it is stored). On Vercel it
   * is the `x-vercel-forwarded-for` header, which Vercel sets and a client can't override; on the local runner the
   * socket address. Undefined or null: one shared "unknown" client.
   */
  clientAddress?: string | null;
}

export interface ApiResult {
  status: number;
  body?: unknown;
  setCookies?: string[];
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export type Dispatch = (req: ApiRequest) => Promise<ApiResult>;

const MAX_BODY = 512 * 1024;
/** A restore carries the whole export file (Vercel accepts request bodies up to 4.5 MB). */
const MAX_IMPORT_BODY = 4 * 1024 * 1024;

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      // A value that doesn't decode (e.g. "%E0%A4%A") is treated as absent: the caller is simply signed out.
    }
  }
  return out;
}

async function readBody(req: IncomingMessage & { body?: unknown }, limit: number): Promise<unknown> {
  // Vercel may already have parsed the body.
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : undefined;
    if (Buffer.isBuffer(req.body)) return req.body.length ? JSON.parse(req.body.toString('utf8')) : undefined;
    return req.body;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'too_large', 'Request body too large');
    chunks.push(chunk as Buffer);
  }
  if (!chunks.length) return undefined;
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : undefined;
}

/** The client's address: Vercel's own header on Vercel, the socket address everywhere else. */
export function clientAddressOf(req: IncomingMessage, headers: Record<string, string | undefined>): string | null {
  if (process.env.VERCEL) {
    const first = headers['x-vercel-forwarded-for']?.split(',')[0]?.trim();
    return first || null;
  }
  return req.socket?.remoteAddress ?? null;
}

/** Adapts a Node/Vercel request to the app's dispatcher. Used by both api/index.ts and the local runner. */
export async function handleNode(req: IncomingMessage & { body?: unknown }, res: ServerResponse, dispatch: Dispatch) {
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;

  const url = new URL(req.url ?? '/', 'http://localhost');
  const secure = headers['x-forwarded-proto'] === 'https' || (req.socket as { encrypted?: boolean }).encrypted === true;

  let result: ApiResult;
  try {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      // Same-origin check for every state-changing request.
      const origin = headers['origin'];
      const host = headers['x-forwarded-host'] ?? headers['host'];
      if (origin && host && new URL(origin).host !== host) {
        throw new HttpError(403, 'bad_origin', 'Cross-site request refused');
      }
      const ct = headers['content-type'] ?? '';
      if (!ct.startsWith('application/json')) throw new HttpError(415, 'json_required', 'JSON body required');
    }
    let body: unknown;
    try {
      body = method === 'GET' ? undefined : await readBody(req, url.pathname === '/api/import' ? MAX_IMPORT_BODY : MAX_BODY);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, 'bad_json', 'Malformed JSON');
    }
    result = await dispatch({
      method,
      path: url.pathname,
      query: url.searchParams,
      headers,
      body,
      cookies: parseCookies(headers['cookie']),
      secure,
      clientAddress: clientAddressOf(req, headers),
    });
  } catch (err) {
    result = errorResult(err);
  }

  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (result.setCookies?.length) res.setHeader('Set-Cookie', result.setCookies);
  res.end(result.body === undefined ? '' : JSON.stringify(result.body));
}

export function errorResult(err: unknown): ApiResult {
  if (err instanceof HttpError) {
    return { status: err.status, body: { error: err.code, message: err.message } };
  }
  const pgErr = err as { code?: string; message?: string };
  if (pgErr?.code === 'P0002') {
    return { status: 403, body: { error: 'team_not_in_session', message: 'That team is not in the active training session.' } };
  }
  if (pgErr?.code === 'P0001') {
    return { status: 409, body: { error: 'history_add_only', message: pgErr.message } };
  }
  if (pgErr?.code === 'P0003') {
    return { status: 409, body: { error: 'team_archived', message: 'That team has been removed. Bring it back first.' } };
  }
  if (pgErr?.code === 'P0004') {
    return { status: 403, body: { error: 'not_your_seat', message: 'A seat can change only its own record.' } };
  }
  if (pgErr?.code === '23505') {
    return { status: 409, body: { error: 'conflict', message: 'That change conflicts with existing data.' } };
  }
  console.error(err);
  return { status: 500, body: { error: 'server_error', message: 'Something went wrong on the server.' } };
}
