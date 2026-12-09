// Lesson Markdown (the authoring kit's template, Revision 2 §10) ⇄ lesson JSON.
// content/lessons/week-0N.md is the master copy: `npm run content` converts it into week-0N.json
// (never edited by hand), then the usual schema and lesson check run. lessonToMarkdown writes the
// same template from a lesson, so a round trip is exact (tests/lesson-md.test.ts).
//
// Errors are plain sentences with the line they refer to, e.g.
//   "line 88: Decision 2, Choice C: 'Why another works better' is listed twice."
import type { Lesson } from '../shared/schema.js';
import { CHOICE_KEYS, REACTIONS, TRAITS } from '../shared/constants.js';

type Rating = 'strongest' | 'almost' | 'partly' | 'backfires';
export type Patterns = Record<Rating, number[]>;
type Cast = { coworker: string; pose: 'conversation' | 'office' };

export interface ConvertResult {
  lesson: Lesson | null;
  errors: string[];
}

interface Line {
  n: number;
  text: string;
}
interface Section {
  title: string;
  line: number;
  body: Line[];
  subs: Section[];
}

const RATING_WORDS: Record<string, Rating> = {
  strongest: 'strongest',
  'strongest move': 'strongest',
  almost: 'almost',
  'almost there': 'almost',
  'almost-there': 'almost',
  partly: 'partly',
  'partly effective': 'partly',
  'partly-effective': 'partly',
  backfires: 'backfires',
  "backfires, here's why": 'backfires',
};
const RATING_OUT: Record<Rating, string> = { strongest: 'strongest', almost: 'almost there', partly: 'partly effective', backfires: 'backfires' };

/** Choice field labels (lower case, without "(guide)") → JSON keys. */
const FIELDS: Record<string, string> = {
  text: 'text',
  rating: 'rating',
  reaction: 'reaction',
  'reaction line': 'reactionLine',
  consequence: 'consequence',
  'gets right': 'getsRight',
  overlooks: 'overlooks',
  'why another works better': 'whyAnother',
  'why another response may work better': 'whyAnother',
  'improve at work': 'improve',
  'taking it further at work': 'improve',
  rationale: 'rationale',
  'workplace example': 'workplaceExample',
  traits: 'traits',
  xp: 'xp',
};
const FIELD_LABEL: Record<string, string> = {
  text: 'Text',
  rating: 'Rating',
  reaction: 'Reaction',
  reactionLine: 'Reaction line',
  consequence: 'Consequence',
  getsRight: 'Gets right',
  overlooks: 'Overlooks',
  whyAnother: 'Why another works better',
  improve: 'Improve at work',
  rationale: 'Rationale (guide)',
  workplaceExample: 'Workplace example (guide)',
  traits: 'Traits',
  xp: 'XP',
};
const REQUIRED_FIELDS = ['text', 'rating', 'reaction', 'reactionLine', 'consequence', 'getsRight', 'improve', 'rationale', 'workplaceExample', 'traits'];

/** "Teaching notes (guide)" → "teaching notes" */
const norm = (s: string) =>
  s
    .replace(/\(guide\)/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
/** Drops a trailing "   # comment" (front matter, headings and cast lines only). */
const stripComment = (s: string) => s.replace(/\s{2,}#\s.*$/, '').trim();
const paragraph = (lines: Line[]) =>
  lines
    .map((l) => l.text.trim())
    .filter(Boolean)
    .join(' ');

// ---------------------------------------------------------------------------
// Markdown → lesson
// ---------------------------------------------------------------------------
export function markdownToLesson(md: string, patterns?: Patterns): ConvertResult {
  const errors: string[] = [];
  const err = (line: number | null, msg: string) => errors.push(line ? `line ${line}: ${msg}` : msg);
  const lines: Line[] = md.replace(/\r\n?/g, '\n').split('\n').map((text, i) => ({ n: i + 1, text }));

  // Front matter
  let i = 0;
  while (i < lines.length && !lines[i].text.trim()) i++;
  const meta: Record<string, { value: string; line: number }> = {};
  if (lines[i]?.text.trim() !== '---') {
    err(lines[i]?.n ?? 1, 'The file must start with the header block between two "---" lines (week, skill, title, ability, status, minutes, traits_focus).');
    return { lesson: null, errors };
  }
  i++;
  for (; i < lines.length && lines[i].text.trim() !== '---'; i++) {
    const t = stripComment(lines[i].text);
    if (!t) continue;
    const m = /^([A-Za-z_]+)\s*:\s*(.*)$/.exec(t);
    if (!m) err(lines[i].n, `The header line "${t}" should look like "name: value".`);
    else meta[m[1].toLowerCase()] = { value: m[2].trim(), line: lines[i].n };
  }
  if (i >= lines.length) {
    err(null, 'The header block has no closing "---" line.');
    return { lesson: null, errors };
  }
  i++;

  // Sections: "# Title" with "## Sub" inside
  const top: Section[] = [];
  const before: Line[] = [];
  for (; i < lines.length; i++) {
    const l = lines[i];
    const h1 = /^#\s+(.+)$/.exec(l.text);
    const h2 = /^##\s+(.+)$/.exec(l.text);
    if (h1) top.push({ title: stripComment(h1[1]), line: l.n, body: [], subs: [] });
    else if (h2) {
      if (!top.length) err(l.n, `"## ${h2[1]}" must come under a "# …" section.`);
      else top[top.length - 1].subs.push({ title: stripComment(h2[1]), line: l.n, body: [], subs: [] });
    } else if (/^#{3,}\s/.test(l.text)) err(l.n, 'Only "#" and "##" headings are used in a lesson.');
    else if (!top.length) before.push(l);
    else {
      const s = top[top.length - 1];
      (s.subs.length ? s.subs[s.subs.length - 1] : s).body.push(l);
    }
  }
  const stray = before.find((l) => l.text.trim());
  if (stray) err(stray.n, 'Text before the first "# …" section is ignored; move it under a heading.');
  if (/<[a-z/][^>]*>/i.test(md)) err(null, 'HTML is not allowed in a lesson.');

  // Header values
  const str = (key: string, ...aliases: string[]) => {
    const k = [key, ...aliases].find((x) => meta[x]);
    if (!k) {
      err(null, `The header is missing "${key}".`);
      return '';
    }
    const v = meta[k].value;
    if (v.startsWith('"')) {
      try {
        return JSON.parse(v) as string;
      } catch {
        err(meta[k].line, `The quotes around "${key}" don't match.`);
        return '';
      }
    }
    return v;
  };
  const int = (key: string) => {
    const v = str(key);
    if (v && !/^\d+$/.test(v)) err(meta[key].line, `"${key}" must be a whole number.`);
    return Number(v);
  };
  const traitList = (raw: string, line: number) =>
    raw
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .map((t) => {
        if (!(TRAITS as readonly string[]).includes(t)) err(line, `"${t}" is not one of the seven traits (${TRAITS.join(', ')}).`);
        return t;
      });
  const focusKey = ['traits_focus', 'focus_traits', 'focustraits'].find((k) => meta[k]);
  if (!focusKey) err(null, 'The header is missing "traits_focus".');
  const status = str('status');
  if (status && status !== 'draft' && status !== 'published') err(meta.status.line, '"status" must be draft or published.');

  // Top-level sections
  const find = (name: string) => top.filter((s) => norm(s.title) === name);
  const one = (name: string, label: string) => {
    const found = find(name);
    if (!found.length) err(null, `The "# ${label}" section is missing.`);
    if (found.length > 1) err(found[1].line, `"# ${label}" appears twice.`);
    return found[0];
  };
  const known = new Set(['objectives', 'timing plan', 'hook', 'wrap', 'practice card']);
  for (const s of top) {
    if (known.has(norm(s.title)) || /^(decision \d+|teach \d+\s*\((core|optional)\)|model\s*\((core|optional)\))\s*:/i.test(s.title)) continue;
    if (/^(teach|model)\b/i.test(s.title)) err(s.line, `"# ${s.title}" needs (core) or (optional) and a title, like "# Teach 1 (core): One idea" or "# Model (optional): A short call".`);
    else if (['opening scene', 'teaching notes', 'reflection', 'takeaway'].includes(norm(s.title))) err(s.line, `"# ${s.title}" is from the old template: see TEMPLATE.md (Hook, Teach, Model, Wrap).`);
    else err(s.line, `Unknown section "# ${s.title}".`);
  }

  const listItems = (body: Line[], ordered: boolean): string[] => {
    const items: string[] = [];
    for (const l of body) {
      const t = l.text.trim();
      if (!t) continue;
      const m = (ordered ? /^(?:\d+[.)]|[-*])\s+(.*)$/ : /^[-*]\s+(.*)$/).exec(t);
      if (m) items.push(m[1].trim());
      else if (items.length) items[items.length - 1] += ` ${t}`;
      else err(l.n, `Expected a list item ("${ordered ? '1. ' : '- '}…").`);
    }
    return items;
  };
  const castOf = (sec: Section | undefined): Cast[] => {
    if (!sec) return [];
    return sec.body
      .map((l) => ({ n: l.n, t: stripComment(l.text).replace(/^[-*]\s+/, '') }))
      .filter((x) => x.t)
      .map(({ n, t }) => {
        const m = /^([a-z][a-z0-9_-]*)(?:\s*\((conversation|office)\))?$/i.exec(t);
        if (!m) {
          err(n, `A cast line looks like "marcus (conversation)" or "dana (office)", not "${t}".`);
          return { coworker: t, pose: 'conversation' as const };
        }
        return { coworker: m[1].toLowerCase(), pose: (m[2]?.toLowerCase() ?? 'conversation') as Cast['pose'] };
      });
  };
  const noSubs = (s: Section | undefined, label: string) => s?.subs.forEach((x) => err(x.line, `"## ${x.title}" doesn't belong under "# ${label}".`));

  const objectivesSec = one('objectives', 'Objectives');
  noSubs(objectivesSec, 'Objectives');
  const timingSec = one('timing plan', 'Timing plan (guide)');
  noSubs(timingSec, 'Timing plan (guide)');
  const timing = listItems(timingSec?.body ?? [], false).map((item) => {
    const m = /^(.*?)\s*:\s*(\d+(?:\.5)?)\s*(?:min(?:utes)?)?$/i.exec(item);
    if (!m) err(timingSec!.line, `A timing line looks like "- Decision 1: 3.5" (whole or half minutes), not "- ${item}".`);
    return { segment: m?.[1] ?? item, minutes: Number(m?.[2] ?? 0) };
  });
  /** "- Label: value" lines (continuation lines join the last one); `many` labels may repeat. */
  const fieldsOf = (sec: Section | undefined, labels: Record<string, string>, where: string, many: string[] = []) => {
    const out: Record<string, string[]> = {};
    if (!sec) return out;
    let last: string | null = null;
    for (const l of sec.body) {
      const t = l.text.trim();
      if (!t) continue;
      const fm = /^[-*]\s+([^:]+):\s*(.*)$/.exec(t);
      const key = fm ? labels[norm(fm[1])] : undefined;
      if (fm && key) {
        if (out[key] && !many.includes(key)) err(l.n, `${where}: "${fm[1].trim()}" is listed twice.`);
        (out[key] ??= []).push(fm[2].trim());
        last = key;
      } else if (/^[-*]\s/.test(t)) err(l.n, `${where}: "${(fm?.[1] ?? t).replace(/^[-*]\s+/, '').trim()}" is not one of ${Object.keys(labels).map((k) => `"${k[0].toUpperCase()}${k.slice(1)}"`).join(', ')}.`);
      else if (last) out[last][out[last].length - 1] = `${out[last].at(-1)} ${t}`.trim();
      else err(l.n, `${where}: each line starts with a label, like "- ${Object.keys(labels)[0]}: …".`);
    }
    for (const [label, key] of Object.entries(labels)) if (!out[key]?.length) err(sec.line, `${where}: "${label[0].toUpperCase()}${label.slice(1)}" is missing.`);
    return out;
  };
  const subOf = (sec: Section | undefined, name: string, label: string, where: string, required = true) => {
    const found = sec?.subs.filter((x) => norm(x.title) === name) ?? [];
    if (sec && !found.length && required) err(sec.line, `${where}: the "## ${label}" section is missing.`);
    if (found.length > 1) err(found[1].line, `${where}: "## ${label}" appears twice.`);
    return found[0];
  };
  const onlySubs = (sec: Section | undefined, names: string[], where: string) => {
    for (const x of sec?.subs ?? []) if (!names.includes(norm(x.title))) err(x.line, `${where}: "## ${x.title}" doesn't belong here (use ${names.map((n) => `"## ${n[0].toUpperCase()}${n.slice(1)}"`).join(', ')}).`);
  };
  /** "Key: value" lines at the top of a section (Format, Title, Minutes, Source). */
  const headerOf = (sec: Section | undefined, keys: string[], where: string) => {
    const out: Record<string, { v: string; n: number }> = {};
    for (const l of sec?.body ?? []) {
      const t = l.text.trim();
      if (!t) continue;
      const m = /^([A-Za-z ]+):\s*(.*)$/.exec(t);
      if (m && keys.includes(norm(m[1]))) out[norm(m[1])] = { v: m[2].trim(), n: l.n };
      else err(l.n, `${where}: put this under a "## …" heading, or start the line with ${keys.map((k) => `"${k[0].toUpperCase()}${k.slice(1)}:"`).join(', ')}.`);
    }
    for (const k of keys) if (sec && !out[k]?.v) err(sec.line, `${where}: the line "${k[0].toUpperCase()}${k.slice(1)}: …" is missing.`);
    return out;
  };

  // Hook
  const hookSec = one('hook', 'Hook');
  onlySubs(hookSec, ['question', 'cast', 'script'], 'Hook');
  const hookScript = fieldsOf(subOf(hookSec, 'script', 'Script (guide)', 'Hook'), { say: 'say', 'listen for': 'listenFor' }, 'Hook script');
  const hook = {
    text: paragraph(hookSec?.body ?? []),
    question: paragraph(subOf(hookSec, 'question', 'Question', 'Hook')?.body ?? []),
    cast: castOf(subOf(hookSec, 'cast', 'Cast', 'Hook', false)),
    script: { say: hookScript.say?.[0] ?? '', listenFor: hookScript.listenFor?.[0] ?? '' },
  };
  if (hookSec && !hook.text) err(hookSec.line, 'Hook: write the opening scene under "# Hook".');

  // Teach slides
  const teachSecs = top.filter((x) => /^teach \d+/i.test(x.title));
  if (teachSecs.length < 2 || teachSecs.length > 3) err(teachSecs[0]?.line ?? null, `A lesson has 2 or 3 Teach slides ("# Teach 1 (core): …"); found ${teachSecs.length}.`);
  const teach = teachSecs.map((sec, idx) => {
    const m = /^teach (\d+)\s*\((core|optional)\)\s*:\s*(.*)$/i.exec(sec.title);
    const where = `Teach ${idx + 1}`;
    if (m && Number(m[1]) !== idx + 1) err(sec.line, `${where} is out of order: expected Teach ${idx + 1}.`);
    if (m && !m[3].trim()) err(sec.line, `${where} needs its headline after the colon.`);
    onlySubs(sec, ['script'], where);
    const points = listItems(sec.body, false);
    const f = fieldsOf(subOf(sec, 'script', 'Script (guide)', where), { 'talk track': 'talk', example: 'example', check: 'check' }, `${where} script`);
    return { headline: m?.[3].trim() ?? '', points, core: m?.[2].toLowerCase() === 'core', script: { talk: f.talk?.[0] ?? '', example: f.example?.[0] ?? '', check: f.check?.[0] ?? '' } };
  });

  // Model
  const modelSecs = top.filter((x) => /^model\b/i.test(x.title));
  if (!modelSecs.length) err(null, 'The "# Model (core): …" section is missing.');
  if (modelSecs.length > 1) err(modelSecs[1].line, '"# Model" appears twice.');
  const modelSec = modelSecs[0];
  const mm = modelSec ? /^model\s*\((core|optional)\)\s*:\s*(.*)$/i.exec(modelSec.title) : null;
  onlySubs(modelSec, ['lines', 'script'], 'Model');
  const modelHead = headerOf(modelSec, ['format'], 'Model');
  const format = (modelHead.format?.v ?? '').toLowerCase();
  if (modelHead.format?.v && format !== 'call' && format !== 'email') err(modelHead.format.n, 'Model: "Format" is call or email.');
  const modelLines: { speaker?: string; text: string; note?: string }[] = [];
  for (const l of subOf(modelSec, 'lines', 'Lines', 'Model')?.body ?? []) {
    const t = l.text.trim();
    if (!t) continue;
    const item = /^[-*]\s+(.*)$/.exec(t);
    const note = /^>\s*(.*)$/.exec(t);
    if (item) {
      const sp = format === 'email' ? /^(Subject):\s+(.*)$/.exec(item[1]) : /^([^:]{1,30}):\s+(.*)$/.exec(item[1]);
      modelLines.push(sp ? { speaker: sp[1].trim(), text: sp[2].trim() } : { text: item[1].trim() });
    } else if (note && modelLines.length) {
      const last = modelLines[modelLines.length - 1];
      if (last.note) err(l.n, 'Model: one note per line ("> …" under it).');
      last.note = note[1].trim();
    } else if (modelLines.length && !modelLines[modelLines.length - 1].note) modelLines[modelLines.length - 1].text += ` ${t}`;
    else err(l.n, 'Model: each line of the example starts with "- " and a note under it with "> ".');
  }
  const mf = fieldsOf(subOf(modelSec, 'script', 'Script (guide)', 'Model'), { 'set up': 'setup', read: 'read', 'point out': 'pointOut' }, 'Model script', ['pointOut']);
  const model = {
    title: mm?.[2].trim() ?? '',
    format,
    core: mm?.[1].toLowerCase() === 'core',
    lines: modelLines,
    script: { setup: mf.setup?.[0] ?? '', read: mf.read?.[0] ?? '', pointOut: mf.pointOut ?? [] },
  };

  // Wrap: takeaway, commitment, script
  const wrapSec = one('wrap', 'Wrap');
  onlySubs(wrapSec, ['takeaway', 'commitment', 'script'], 'Wrap');
  const takeawayBody = subOf(wrapSec, 'takeaway', 'Takeaway', 'Wrap')?.body ?? [];
  const firstPoint = takeawayBody.findIndex((l) => /^\s*[-*]\s/.test(l.text));
  const headline = paragraph(firstPoint < 0 ? takeawayBody : takeawayBody.slice(0, firstPoint));
  const points = firstPoint < 0 ? [] : listItems(takeawayBody.slice(firstPoint), false);
  if (wrapSec && !headline) err(wrapSec.line, 'Wrap: the takeaway needs a headline sentence before its points.');
  const wf = fieldsOf(subOf(wrapSec, 'script', 'Script (guide)', 'Wrap'), { say: 'say', 'commitment round': 'round', 'practice card': 'card' }, 'Wrap script');
  const wrap = { commitment: paragraph(subOf(wrapSec, 'commitment', 'Commitment', 'Wrap')?.body ?? []), script: { say: wf.say?.[0] ?? '', round: wf.round?.[0] ?? '', card: wf.card?.[0] ?? '' } };

  // Practice card
  const cardSec = one('practice card', 'Practice card (guide)');
  onlySubs(cardSec, ['setup', 'roles', 'draft', 'steps', 'success checklist'], 'Practice card');
  const ch = headerOf(cardSec, ['title', 'format', 'minutes', 'source'], 'Practice card');
  const cardFormat = (ch.format?.v ?? '').toLowerCase();
  if (ch.format?.v && cardFormat !== 'role-play' && cardFormat !== 'rewrite') err(ch.format.n, 'Practice card: "Format" is role-play or rewrite.');
  if (ch.minutes?.v && !/^\d+$/.test(ch.minutes.v)) err(ch.minutes.n, 'Practice card: "Minutes" is a whole number.');
  const roles = listItems(subOf(cardSec, 'roles', 'Roles', 'Practice card', false)?.body ?? [], false).map((r) => {
    const m = /^([^:]{1,30}):\s*(.*)$/.exec(r);
    if (!m) err(cardSec!.line, `Practice card: a role looks like "- Client: what they want", not "- ${r}".`);
    return { who: m?.[1].trim() ?? r, brief: m?.[2].trim() ?? '' };
  });
  const draftSec = subOf(cardSec, 'draft', 'Draft', 'Practice card', false);
  const practiceCard = {
    title: ch.title?.v ?? '',
    format: cardFormat,
    minutes: Number(ch.minutes?.v ?? 0),
    source: ch.source?.v ?? '',
    setup: paragraph(subOf(cardSec, 'setup', 'Setup', 'Practice card')?.body ?? []),
    roles,
    draft: draftSec ? draftSec.body.map((l) => l.text.trim()).join('\n').trim() : '',
    steps: listItems(subOf(cardSec, 'steps', 'Steps', 'Practice card')?.body ?? [], true),
    checklist: listItems(subOf(cardSec, 'success checklist', 'Success checklist', 'Practice card')?.body ?? [], false),
  };

  // Decisions
  const decisionSecs = top.filter((s) => /^decision \d+\s*:/i.test(s.title));
  if (!decisionSecs.length) err(null, 'The lesson has no "# Decision 1: …" section.');
  const decisions = decisionSecs.map((sec, idx) => {
    const m = /^decision (\d+)\s*:\s*(.*)$/i.exec(sec.title)!;
    const num = Number(m[1]);
    const where = `Decision ${num}`;
    if (num !== idx + 1) err(sec.line, `${where} is out of order: expected Decision ${idx + 1}.`);
    if (!m[2].trim()) err(sec.line, `${where} needs a short title after the colon.`);
    const intro = sec.body.find((l) => l.text.trim());
    if (intro) err(intro.n, `${where}: put this text under a "## …" heading (for example "## Scenario").`);
    const subs = (name: string) => sec.subs.filter((s) => norm(s.title) === name);
    const single = (name: string, label: string, required = true) => {
      const found = subs(name);
      if (!found.length && required) err(sec.line, `${where}: the "## ${label}" section is missing.`);
      if (found.length > 1) err(found[1].line, `${where}: "## ${label}" appears twice.`);
      return found[0];
    };
    const scenario = single('scenario', 'Scenario');
    const discussion = single('discussion prompt', 'Discussion prompt');
    const prompts = single('facilitator prompts', 'Facilitator prompts (guide)');
    const debrief = single('debrief prompt', 'Debrief prompt');
    const guidance = single('debrief guidance', 'Debrief guidance (guide)');
    const cast = castOf(single('cast', 'Cast', false));

    const variants = sec.subs
      .filter((s) => norm(s.title).startsWith('scenario variant'))
      .map((s) => {
        const vm = /^scenario variant \(if decision (\d) was ([A-D](?:\s*(?:,|or|and)\s*[A-D])*)\)$/i.exec(norm(s.title));
        if (!vm) err(s.line, `${where}: a variant heading looks like "## Scenario variant (if Decision 1 was A or C)".`);
        return {
          after: `d${vm?.[1] ?? '?'}`,
          choices: (vm?.[2].toUpperCase().match(/[A-D]/g) ?? []) as Lesson['decisions'][number]['choices'][number]['key'][],
          text: paragraph(s.body),
        };
      });

    const choiceSecs = sec.subs.filter((s) => /^choice\s+[a-z]$/i.test(norm(s.title)));
    const keys = choiceSecs.map((s) => norm(s.title).slice(-1).toUpperCase());
    keys.forEach((k, j) => {
      if (k !== CHOICE_KEYS[j]) err(choiceSecs[j].line, `${where}: choices go A, B, C, D in order; found Choice ${k} in position ${j + 1}.`);
    });
    const choices = choiceSecs.map((cs, j) => {
      const key = keys[j];
      const at = `${where}, Choice ${key}`;
      const values: Record<string, { v: string; n: number }> = {};
      let last: string | null = null;
      for (const l of cs.body) {
        const t = l.text.trim();
        if (!t) continue;
        const fm = /^[-*]\s+([^:]+):\s*(.*)$/.exec(t);
        const field = fm && FIELDS[norm(fm[1])];
        if (fm && field) {
          if (values[field]) err(l.n, `${at}: "${FIELD_LABEL[field]}" is listed twice.`);
          values[field] = { v: fm[2].trim(), n: l.n };
          last = field;
        } else if (/^[-*]\s/.test(t)) err(l.n, `${at}: "${(fm?.[1] ?? t).trim()}" is not a choice field (fields: ${Object.values(FIELD_LABEL).join(', ')}).`);
        else if (last) values[last].v = `${values[last].v} ${t.replace(/^[-*]\s+/, '')}`.trim();
        else err(l.n, `${at}: each line starts with a field, like "- Text: …".`);
      }
      for (const f of REQUIRED_FIELDS) if (!values[f]?.v) err(cs.line, `${at}: "${FIELD_LABEL[f]}" is missing.`);

      const ratingWord = (values.rating?.v ?? '').toLowerCase();
      const rating = RATING_WORDS[ratingWord];
      if (values.rating?.v && !rating) err(values.rating.n, `${at}: the rating "${values.rating.v}" should be strongest, almost there, partly effective or backfires.`);
      const reaction = (values.reaction?.v ?? '').toLowerCase();
      if (values.reaction?.v && !(REACTIONS as readonly string[]).includes(reaction)) err(values.reaction.n, `${at}: the reaction "${values.reaction.v}" should be one of ${REACTIONS.join(', ')}.`);

      // Traits: "prioritization +3, composure +1" (points optional; if given, they must follow the rating's pattern)
      const traitItems = (values.traits?.v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => /^([a-z]+)\s*(?:\+(\d+))?$/i.exec(x));
      const traits: string[] = [];
      const given: number[] = [];
      traitItems.forEach((tm, k) => {
        if (!tm) return err(values.traits!.n, `${at}: write traits like "prioritization +3, composure +1, communication +1".`);
        traits.push(tm[1].toLowerCase());
        if (!(TRAITS as readonly string[]).includes(traits[k])) err(values.traits!.n, `${at}: "${tm[1]}" is not one of the seven traits (${TRAITS.join(', ')}).`);
        if (tm[2]) given.push(Number(tm[2]));
      });
      if (rating && patterns && given.length) {
        const want = patterns[rating];
        if (given.length !== traits.length || traits.length > want.length || given.join() !== want.slice(0, traits.length).join()) {
          err(values.traits!.n, `${at}: a${rating === 'almost' ? 'n' : ''} ${RATING_OUT[rating]} choice scores ${want.map((p) => `+${p}`).join(', ')} (in that order).`);
        }
      }

      let xp: number | undefined;
      if (values.xp?.v) {
        if (!/^\d+$/.test(values.xp.v) || Number(values.xp.v) > 50) err(values.xp.n, `${at}: XP is blank (the rating's default) or a whole number from 0 to 50.`);
        xp = Number(values.xp.v);
      }
      const choice: Record<string, unknown> = {
        key,
        text: values.text?.v ?? '',
        rating: rating ?? ratingWord,
        reaction,
        reactionLine: values.reactionLine?.v ?? '',
        consequence: values.consequence?.v ?? '',
        getsRight: values.getsRight?.v ?? '',
      };
      if (values.overlooks?.v) choice.overlooks = values.overlooks.v;
      if (values.whyAnother?.v) choice.whyAnother = values.whyAnother.v;
      choice.improve = values.improve?.v ?? '';
      choice.rationale = values.rationale?.v ?? '';
      choice.workplaceExample = values.workplaceExample?.v ?? '';
      choice.traits = traits;
      if (xp !== undefined) choice.xp = xp;
      return choice;
    });
    for (const s of sec.subs) {
      const t = norm(s.title);
      const ok = ['scenario', 'discussion prompt', 'facilitator prompts', 'debrief prompt', 'debrief guidance', 'cast'].includes(t) || t.startsWith('scenario variant') || /^choice\s+[a-z]$/.test(t);
      if (!ok) err(s.line, `${where}: unknown section "## ${s.title}".`);
    }
    return {
      key: `d${num}`,
      title: m[2].trim(),
      cast,
      scenario: paragraph(scenario?.body ?? []),
      variants,
      discussion: paragraph(discussion?.body ?? []),
      facilitatorPrompts: listItems(prompts?.body ?? [], false),
      choices,
      debrief: paragraph(debrief?.body ?? []),
      debriefGuidance: paragraph(guidance?.body ?? []),
    };
  });

  const lesson = {
    week: int('week'),
    skill: str('skill'),
    title: str('title'),
    ability: str('ability'),
    status,
    minutes: int('minutes'),
    focusTraits: focusKey ? traitList(meta[focusKey].value, meta[focusKey].line) : [],
    objectives: listItems(objectivesSec?.body ?? [], true),
    timing,
    hook,
    teach,
    model,
    decisions,
    takeaway: { headline, points },
    wrap,
    practiceCard,
  } as unknown as Lesson;
  return { lesson: errors.length ? null : lesson, errors };
}

// ---------------------------------------------------------------------------
// Lesson → Markdown (the same template)
// ---------------------------------------------------------------------------
export function lessonToMarkdown(lesson: Lesson, patterns: Patterns): string {
  const out: string[] = [];
  const q = (s: string) => JSON.stringify(s);
  const castLines = (cast: Cast[]) => cast.map((c) => `${c.coworker} (${c.pose})`);
  out.push(
    '---',
    `week: ${lesson.week}`,
    `skill: ${q(lesson.skill)}`,
    `title: ${q(lesson.title)}`,
    `ability: ${q(lesson.ability)}`,
    `status: ${lesson.status}`,
    `minutes: ${lesson.minutes}`,
    `traits_focus: [${lesson.focusTraits.join(', ')}]`,
    '---',
    '',
    '# Objectives',
    ...lesson.objectives.map((o, k) => `${k + 1}. ${o}`),
    '',
    '# Timing plan (guide)',
    ...lesson.timing.map((t) => `- ${t.segment}: ${t.minutes}`),
    '',
    '# Hook',
    lesson.hook.text,
    '',
    '## Question',
    lesson.hook.question,
    '',
  );
  if (lesson.hook.cast.length) out.push('## Cast', ...castLines(lesson.hook.cast as Cast[]), '');
  out.push('## Script (guide)', `- Say: ${lesson.hook.script.say}`, `- Listen for: ${lesson.hook.script.listenFor}`, '');
  lesson.teach.forEach((t, i) => {
    out.push(`# Teach ${i + 1} (${t.core ? 'core' : 'optional'}): ${t.headline}`, ...t.points.map((p) => `- ${p}`), '');
    out.push('## Script (guide)', `- Talk track: ${t.script.talk}`, `- Example: ${t.script.example}`, `- Check: ${t.script.check}`, '');
  });
  const m = lesson.model;
  out.push(`# Model (${m.core ? 'core' : 'optional'}): ${m.title}`, `Format: ${m.format}`, '', '## Lines');
  for (const l of m.lines) {
    out.push(`- ${l.speaker ? `${l.speaker}: ` : ''}${l.text}`);
    if (l.note) out.push(`  > ${l.note}`);
  }
  out.push('', '## Script (guide)', `- Set up: ${m.script.setup}`, `- Read: ${m.script.read}`, ...m.script.pointOut.map((p) => `- Point out: ${p}`), '');
  for (const d of lesson.decisions) {
    out.push(`# Decision ${d.key.slice(1)}: ${d.title}`, '');
    if (d.cast.length) out.push('## Cast', ...castLines(d.cast as Cast[]), '');
    out.push('## Scenario', d.scenario, '');
    for (const v of d.variants) out.push(`## Scenario variant (if Decision ${v.after.slice(1)} was ${v.choices.length > 1 ? `${v.choices.slice(0, -1).join(', ')} or ${v.choices.at(-1)}` : v.choices[0]})`, v.text, '');
    out.push('## Discussion prompt', d.discussion, '', '## Facilitator prompts (guide)', ...d.facilitatorPrompts.map((p) => `- ${p}`), '');
    for (const c of d.choices) {
      const pattern = patterns[c.rating as Rating];
      out.push(
        `## Choice ${c.key}`,
        `- Text: ${c.text}`,
        `- Rating: ${RATING_OUT[c.rating as Rating]}`,
        `- Reaction: ${c.reaction}`,
        `- Reaction line: ${c.reactionLine}`,
        `- Consequence: ${c.consequence}`,
        `- Gets right: ${c.getsRight}`,
      );
      if (c.overlooks) out.push(`- Overlooks: ${c.overlooks}`);
      if (c.whyAnother) out.push(`- Why another works better: ${c.whyAnother}`);
      out.push(
        `- ${c.rating === 'strongest' ? 'Taking it further at work' : 'Improve at work'}: ${c.improve}`,
        `- Rationale (guide): ${c.rationale}`,
        `- Workplace example (guide): ${c.workplaceExample}`,
        `- Traits: ${c.traits.map((t, k) => (pattern?.[k] ? `${t} +${pattern[k]}` : t)).join(', ')}`,
      );
      if (c.xp !== undefined) out.push(`- XP: ${c.xp}`);
      out.push('');
    }
    out.push('## Debrief prompt', d.debrief, '', '## Debrief guidance (guide)', d.debriefGuidance, '');
  }
  out.push('# Wrap', '', '## Takeaway', lesson.takeaway.headline, ...lesson.takeaway.points.map((p) => `- ${p}`), '');
  out.push('## Commitment', lesson.wrap.commitment, '');
  out.push('## Script (guide)', `- Say: ${lesson.wrap.script.say}`, `- Commitment round: ${lesson.wrap.script.round}`, `- Practice card: ${lesson.wrap.script.card}`, '');
  const c = lesson.practiceCard;
  out.push('# Practice card (guide)', `Title: ${c.title}`, `Format: ${c.format}`, `Minutes: ${c.minutes}`, `Source: ${c.source}`, '', '## Setup', c.setup, '');
  if (c.roles.length) out.push('## Roles', ...c.roles.map((r) => `- ${r.who}: ${r.brief}`), '');
  if (c.draft) out.push('## Draft', c.draft, '');
  out.push('## Steps', ...c.steps.map((st, i) => `${i + 1}. ${st}`), '', '## Success checklist', ...c.checklist.map((x) => `- ${x}`), '');
  return out.join('\n');
}

export function patternsFrom(progression: { ratings: Record<string, { pattern: number[] }> }): Patterns {
  return Object.fromEntries(Object.entries(progression.ratings).map(([k, v]) => [k, v.pattern])) as Patterns;
}
