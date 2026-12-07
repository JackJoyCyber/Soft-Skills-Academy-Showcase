// Write queue: every change is sent in order, kept in browser storage until the server
// confirms it, and retried after a dropped connection. Each change carries its own ID,
// so a retry can never create a duplicate.
import { api, ApiError, isNetworkError } from './client';

export type SaveStatus = 'saved' | 'saving' | 'offline' | 'error';

interface QueueItem {
  key: string;
  method: string;
  path: string;
  body: unknown;
}

type Listener = (s: { status: SaveStatus; pending: number; lastError: string | null }) => void;

const STORAGE_KEY = 'ssa-write-queue';
/**
 * The audience window (#/audience, see src/audience/link.ts) shares this browser storage but only
 * displays: it must never send the facilitator window's queued writes or write the queue back.
 */
const DISPLAY_ONLY = typeof window !== 'undefined' && window.location.hash === '#/audience';
let items: QueueItem[] = load();
let status: SaveStatus = items.length ? 'saving' : 'saved';
let lastError: string | null = null;
let running = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let backoff = 1000;
const listeners = new Set<Listener>();
const idleWaiters: (() => void)[] = [];
const waiters = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();

function load(): QueueItem[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
  } catch {
    return [];
  }
}
function persist() {
  if (DISPLAY_ONLY) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable: queue still works in memory */
  }
}
function emit() {
  for (const l of listeners) l({ status, pending: items.length, lastError });
}

export function subscribeSaveStatus(l: Listener) {
  listeners.add(l);
  l({ status, pending: items.length, lastError });
  return () => listeners.delete(l);
}

/** Queue a change. Resolves with the server response once it is saved. */
export function enqueue<T>(method: string, path: string, body: unknown): Promise<T> {
  const key = crypto.randomUUID();
  items.push({ key, method, path, body });
  persist();
  const p = new Promise<T>((resolve, reject) => waiters.set(key, { resolve: resolve as (v: unknown) => void, reject }));
  void run();
  return p;
}

/** Resolves once every queued change has been sent (or after `timeoutMs`, e.g. while offline). */
export function whenIdle(timeoutMs = 5000): Promise<void> {
  if (!items.length) return Promise.resolve();
  return new Promise((resolve) => {
    idleWaiters.push(resolve);
    setTimeout(resolve, timeoutMs);
  });
}

async function run() {
  if (running || DISPLAY_ONLY) return;
  running = true;
  try {
    while (items.length) {
      status = 'saving';
      emit();
      const item = items[0];
      try {
        const result = await api(item.method, item.path, item.body);
        items.shift();
        persist();
        backoff = 1000;
        lastError = null;
        waiters.get(item.key)?.resolve(result);
        waiters.delete(item.key);
      } catch (e) {
        if (isNetworkError(e)) {
          status = 'offline';
          emit();
          scheduleRetry();
          return;
        }
        // The server refused this change: drop it so later changes are not blocked.
        items.shift();
        persist();
        lastError = e instanceof ApiError ? e.message : 'A change could not be saved.';
        waiters.get(item.key)?.reject(e);
        waiters.delete(item.key);
        status = 'error';
        emit();
      }
    }
    if (status !== 'error') status = 'saved';
    emit();
    idleWaiters.splice(0).forEach((r) => r());
  } finally {
    running = false;
  }
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    backoff = Math.min(backoff * 2, 15000);
    void run();
  }, backoff);
}

if (typeof window !== 'undefined' && !DISPLAY_ONLY) {
  window.addEventListener('online', () => void run());
  if (items.length) void run();
}
