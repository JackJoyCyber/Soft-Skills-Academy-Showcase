// The audience window (PowerPoint-style presenter view). The facilitator window stays the one
// source of truth: it sends the stage's state to the audience window over a BroadcastChannel
// (same browser, same site only), and the audience window draws the stage from it, nothing else.
// It never calls the server and never shows the control panel, so sharing that window in Jitsi
// shows exactly what Presentation Mode shows. Keys pressed in the audience window are sent back
// to the facilitator window, which acts on them as if they were pressed there.
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useStore } from '../store';
import { useLesson } from '../lesson/store';
import type { Lesson } from '../../shared/schema';
import type { AwardRecord } from '../../shared/types';

export const CHANNEL = 'ssa-stage';
export const AUDIENCE_HASH = '#/audience';
/** The audience window answers every ping; after this long without an answer it counts as closed. */
export const PRESENCE_MS = 5000;
export const PING_MS = 1500;

const STORE_KEYS = ['state', 'screen', 'selectedTeamId', 'officeWeek', 'officeHover', 'styleFrame'] as const;
const LESSON_KEYS = ['teamId', 'attempt', 'lesson', 'fingerprint', 'decisions', 'awards', 'recoveryXp', 'before', 'progress', 'loading', 'error', 'lastLock', 'lastReveal', 'timer', 'hold'] as const;

export type StagePatch = { store: Record<string, unknown>; lesson: Record<string, unknown> };
export type KeyMessage = { type: 'key'; phase: 'down' | 'up'; key: string; code: string; shiftKey: boolean; repeat: boolean };
export type LinkMessage =
  | { type: 'snapshot'; patch: StagePatch }
  | { type: 'ping' }
  | { type: 'bye'; close?: boolean }
  | { type: 'hello' }
  | { type: 'pong' }
  | KeyMessage;

function pick(source: object, keys: readonly string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (source as Record<string, unknown>)[k];
  return out;
}

/**
 * The lesson as the stage needs it: the Facilitator Guide fields (timing, teaching notes, prompts,
 * rationale, workplace examples, debrief guidance) are blanked, so the audience window never holds them.
 */
export function stageLesson(lesson: Lesson): Lesson {
  return {
    ...lesson,
    timing: [],
    teachingNotes: '',
    decisions: lesson.decisions.map((d) => ({
      ...d,
      facilitatorPrompts: [],
      debriefGuidance: '',
      choices: d.choices.map((c) => ({ ...c, rationale: '', workplaceExample: '' })),
    })),
  };
}

let lastLesson: { from: Lesson | null; to: Lesson | null } = { from: null, to: null };

export function snapshot(): StagePatch {
  const lesson = pick(useLesson.getState(), LESSON_KEYS);
  const full = lesson.lesson as Lesson | null;
  // Same lesson object as last time → same stripped copy (snapshots go out on every change).
  if (full !== lastLesson.from) lastLesson = { from: full, to: full ? stageLesson(full) : null };
  lesson.lesson = lastLesson.to;
  // Bonus and adjustment reasons are private: the stage shows amounts only.
  lesson.awards = ((lesson.awards ?? []) as AwardRecord[]).map((a) => ({ ...a, reason: '' }));
  return { store: pick(useStore.getState(), STORE_KEYS), lesson };
}

/** Facilitator side: is an audience window open (it answered recently)? */
export const useAudienceLink = create<{ lastSeen: number; win: Window | null }>(() => ({ lastSeen: 0, win: null }));

export function useAudienceOpen(): boolean {
  const lastSeen = useAudienceLink((s) => s.lastSeen);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now - lastSeen < PRESENCE_MS;
}

export function openAudienceWindow() {
  const existing = useAudienceLink.getState().win;
  if (existing && !existing.closed) {
    existing.focus();
    return;
  }
  const win = window.open(`${window.location.pathname}${AUDIENCE_HASH}`, 'ssa-audience', 'popup,width=1280,height=760');
  useAudienceLink.setState({ win });
}

export function closeAudienceWindow() {
  const { win } = useAudienceLink.getState();
  if (win && !win.closed) win.close();
  else {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage({ type: 'bye', close: true } satisfies LinkMessage);
    ch.close();
  }
  useAudienceLink.setState({ win: null, lastSeen: 0 });
}

/**
 * Facilitator side: send the stage to any audience window. Snapshots go out on every change while
 * an audience window is present (and at once when one says hello); a ping keeps presence fresh.
 */
export function startStageBroadcast(onKey: (m: KeyMessage) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const ch = new BroadcastChannel(CHANNEL);
  let queued = false;
  const present = () => Date.now() - useAudienceLink.getState().lastSeen < PRESENCE_MS;
  const send = () => {
    queued = false;
    try {
      ch.postMessage({ type: 'snapshot', patch: snapshot() } satisfies LinkMessage);
    } catch {
      /* closed */
    }
  };
  // Coalesce bursts of changes into one message (microtask: works even when this window is in the background).
  const schedule = () => {
    if (!queued && present()) {
      queued = true;
      queueMicrotask(send);
    }
  };
  ch.onmessage = (e: MessageEvent<LinkMessage>) => {
    const m = e.data;
    if (m.type === 'hello' || m.type === 'pong') {
      const wasPresent = present();
      useAudienceLink.setState({ lastSeen: Date.now() });
      if (m.type === 'hello' || !wasPresent) send();
    } else if (m.type === 'key') onKey(m);
  };
  const unsubs = [useStore.subscribe(schedule), useLesson.subscribe(schedule)];
  const ping = setInterval(() => ch.postMessage({ type: 'ping' } satisfies LinkMessage), PING_MS);
  ch.postMessage({ type: 'ping' } satisfies LinkMessage);
  const bye = () => ch.postMessage({ type: 'bye' } satisfies LinkMessage);
  window.addEventListener('pagehide', bye);
  return () => {
    unsubs.forEach((u) => u());
    clearInterval(ping);
    window.removeEventListener('pagehide', bye);
    ch.close();
  };
}
