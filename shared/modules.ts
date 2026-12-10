// Module courses (Academy Stage 2): the steps of a module, its score, the order rule, the stage
// copy (no script) and the authoring check. Pure: the server, the browser and the content build use it.
// The browser must not import zod, so only types come from schema.ts.
import type { CallerDecision, ChoiceKey, Handoff, ModuleContent, RecallItem, TermCard } from './schema.js';

/** Words on stage per field (errors): a term card stays readable on a Jitsi share. */
export const MODULE_LIMITS = {
  term: 5,
  definition: 25,
  analogy: 28,
  callersSay: 16,
  mixUp: 28,
  handoff: 26,
  example: 28,
  caller: 45,
  question: 14,
  choice: 10,
  explain: 45,
  prompt: 25,
  why: 35,
  headline: 12,
  point: 22,
  takeaway: 30,
  /** Self-paced text (the learner's own screen, not the stage). */
  learner: 60,
} as const;
/** Choices of one question differ by at most this many words (as in the lessons). */
export const MODULE_CHOICE_SPREAD = 4;

export type ModuleStep = 'intro' | `term:${string}` | `caller:${string}` | `recall:${string}` | 'wrap' | 'summary';

export function moduleSteps(m: ModuleContent): ModuleStep[] {
  return [
    'intro',
    ...m.terms.map((t) => `term:${t.id}` as const),
    ...m.decisions.map((d) => `caller:${d.id}` as const),
    ...m.recall.map((r) => `recall:${r.id}` as const),
    'wrap',
    'summary',
  ];
}

/** Every question of a module: caller decisions first, then the recall check (`item` = its id). */
export function moduleQuestions(m: ModuleContent): { item: string; part: 'caller' | 'recall'; answer: ChoiceKey }[] {
  return [...m.decisions.map((d) => ({ item: d.id, part: 'caller' as const, answer: d.answer })), ...m.recall.map((r) => ({ item: r.id, part: 'recall' as const, answer: r.answer }))];
}

export function findQuestion(m: ModuleContent, item: string): CallerDecision | RecallItem | undefined {
  return m.decisions.find((d) => d.id === item) ?? m.recall.find((r) => r.id === item);
}

export interface ModuleScore {
  callerRight: number;
  callerTotal: number;
  recallRight: number;
  recallTotal: number;
  right: number;
  total: number;
}

export function moduleScore(m: ModuleContent, answers: { item: string; choice: ChoiceKey }[]): ModuleScore {
  const right = (items: { id: string; answer: ChoiceKey }[]) => items.filter((q) => answers.find((a) => a.item === q.id)?.choice === q.answer).length;
  const callerRight = right(m.decisions);
  const recallRight = right(m.recall);
  return {
    callerRight,
    callerTotal: m.decisions.length,
    recallRight,
    recallTotal: m.recall.length,
    right: callerRight + recallRight,
    total: m.decisions.length + m.recall.length,
  };
}

/**
 * Order rule: the first module comes first and the last module last; the others in any order.
 * Returns the module that has to come first, or null when this one may start.
 */
export function moduleBlockedBy(position: number, positions: number[], completed: number[]): number | null {
  const sorted = [...positions].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (position !== first && !completed.includes(first)) return first;
  if (position === last && sorted.length > 1) {
    const missing = sorted.find((p) => p !== last && !completed.includes(p));
    if (missing !== undefined) return missing;
  }
  return null;
}

/** The module as the stage needs it: the facilitator's script (say, ask, listen for) blanked. */
export function stageModule(m: ModuleContent): ModuleContent {
  return {
    ...m,
    intro: { ...m.intro, say: '', learner: '' },
    terms: m.terms.map((t) => ({ ...t, ask: '' })),
    decisions: m.decisions.map((d) => ({ ...d, listenFor: '' })),
    wrap: { ...m.wrap, say: '', learner: '' },
  };
}

// ---------------------------------------------------------------------------
// Authoring check (content build): errors stop the build.
// ---------------------------------------------------------------------------
export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Domain-like words in a text (example.com and its subdomains are the only ones allowed on a card). */
export function domainsIn(s: string): string[] {
  return [...s.toLowerCase().matchAll(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|ca|io|co|uk|us|info|biz|shop|store|dev|app)\b/g)].map((m) => m[0]);
}
const allowedDomain = (d: string) => /(^|\.)example\.(com|net|org)$/.test(d);

export function checkModule(m: ModuleContent, handoff: Handoff, allTermIds: string[]): string[] {
  const errors: string[] = [];
  const roles = handoff.roles.map((r) => r.id);
  const limit = (where: string, s: string, max: number) => {
    if (words(s) > max) errors.push(`${where}: ${words(s)} words (at most ${max} on stage).`);
  };
  const noRealDomains = (where: string, s: string) => {
    for (const d of domainsIn(s)) if (!allowedDomain(d)) errors.push(`${where}: "${d}" — use example.com (or a subdomain of it) in examples.`);
  };
  limit('Intro headline', m.intro.headline, MODULE_LIMITS.headline);
  m.intro.points.forEach((p, i) => limit(`Intro point ${i + 1}`, p, MODULE_LIMITS.point));
  limit('Takeaway', m.wrap.takeaway, MODULE_LIMITS.takeaway);
  for (const [where, s] of [['Intro learner text', m.intro.learner], ['Wrap learner text', m.wrap.learner]] as const) {
    if (words(s) > MODULE_LIMITS.learner) errors.push(`${where}: ${words(s)} words (at most ${MODULE_LIMITS.learner}).`);
    noRealDomains(where, s);
    // Written for one reader: no instructions to a facilitator or a room.
    if (/\b(the room|the team|ask each|remind them)\b/i.test(s)) errors.push(`${where}: written for one learner reading alone (no "the room", "the team").`);
  }

  const ids = new Set<string>();
  for (const t of m.terms) {
    const at = `Term "${t.term}"`;
    if (ids.has(t.id)) errors.push(`${at}: the id ${t.id} is used twice.`);
    ids.add(t.id);
    limit(at, t.term, MODULE_LIMITS.term);
    limit(`${at} definition`, t.definition, MODULE_LIMITS.definition);
    limit(`${at} analogy`, t.analogy, MODULE_LIMITS.analogy);
    t.callersSay.forEach((c) => limit(`${at} callers say`, c, MODULE_LIMITS.callersSay));
    limit(`${at} mix-up`, t.mixUp, MODULE_LIMITS.mixUp);
    limit(`${at} handoff`, t.handoff, MODULE_LIMITS.handoff);
    limit(`${at} example`, t.example, MODULE_LIMITS.example);
    if (!/example\.(com|net|org)/i.test(t.example)) errors.push(`${at}: the example uses example.com.`);
    for (const [field, s] of [['definition', t.definition], ['analogy', t.analogy], ['mix-up', t.mixUp], ['handoff', t.handoff], ['example', t.example], ['callers say', t.callersSay.join(' ')]] as const) {
      noRealDomains(`${at} ${field}`, s);
    }
    if (!roles.includes(t.handledBy)) errors.push(`${at}: "${t.handledBy}" is not a role in handoff.json.`);
    for (const r of t.related) {
      if (r === t.id) errors.push(`${at}: a term is not related to itself.`);
      else if (!allTermIds.includes(r)) errors.push(`${at}: the related term "${r}" doesn't exist in this course.`);
    }
  }

  const questions: { at: string; q: CallerDecision | RecallItem; text: string[] }[] = [
    ...m.decisions.map((d) => ({ at: `Caller ${d.id}`, q: d, text: [d.caller, d.question, d.explain] })),
    ...m.recall.map((r) => ({ at: `Recall ${r.id}`, q: r, text: [r.prompt, r.why] })),
  ];
  for (const { at, q, text: t } of questions) {
    const keys = q.choices.map((c) => c.key).join('');
    if (keys !== 'ABCD') errors.push(`${at}: choices are lettered A, B, C, D in order.`);
    if (!q.choices.some((c) => c.key === q.answer)) errors.push(`${at}: the answer ${q.answer} is not one of the choices.`);
    const lens = q.choices.map((c) => words(c.text));
    if (Math.max(...lens) - Math.min(...lens) > MODULE_CHOICE_SPREAD) errors.push(`${at}: choices differ by ${Math.max(...lens) - Math.min(...lens)} words (at most ${MODULE_CHOICE_SPREAD}).`);
    const choiceMax = 'caller' in q ? MODULE_LIMITS.choice : MODULE_LIMITS.choice + 2;
    q.choices.forEach((c) => limit(`${at} choice ${c.key}`, c.text, choiceMax));
    if (new Set(q.choices.map((c) => c.text.toLowerCase())).size !== 4) errors.push(`${at}: two choices read the same.`);
    for (const s of [...t, ...q.choices.map((c) => c.text)]) noRealDomains(at, s);
  }
  for (const d of m.decisions) {
    limit(`Caller ${d.id}`, d.caller, MODULE_LIMITS.caller);
    limit(`Caller ${d.id} question`, d.question, MODULE_LIMITS.question);
    limit(`Caller ${d.id} explanation`, d.explain, MODULE_LIMITS.explain);
    if (!roles.includes(d.handledBy)) errors.push(`Caller ${d.id}: "${d.handledBy}" is not a role in handoff.json.`);
  }
  for (const r of m.recall) {
    limit(`Recall ${r.id}`, r.prompt, MODULE_LIMITS.prompt);
    limit(`Recall ${r.id} why`, r.why, MODULE_LIMITS.why);
  }
  // Fairness: no letter is the answer more than twice in the decisions, or in the recall check.
  for (const [part, list] of [['caller decisions', m.decisions], ['recall check', m.recall]] as const) {
    const count: Record<string, number> = {};
    for (const q of list) count[q.answer] = (count[q.answer] ?? 0) + 1;
    for (const [k, n] of Object.entries(count)) if (n > 2) errors.push(`The ${part}: ${k} is the answer ${n} times (at most twice).`);
    const ids = list.map((q) => q.id);
    if (new Set(ids).size !== ids.length) errors.push(`The ${part}: an id is used twice.`);
  }
  return errors;
}

/** The terms of a course in module order (the reference library). */
export function libraryTerms(modules: ModuleContent[]): { module: number; moduleTitle: string; term: TermCard }[] {
  return [...modules].sort((a, b) => a.position - b.position).flatMap((m) => m.terms.map((term) => ({ module: m.position, moduleTitle: m.title, term })));
}
