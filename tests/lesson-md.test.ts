// The Markdown lesson converter (authoring kit, Revision 2 §10): week-0N.md is the master copy and
// converts into exactly the committed week-0N.json; mistakes come back as readable sentences.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessonToMarkdown, markdownToLesson, patternsFrom } from '../scripts/lesson-md.js';
import { checkLesson } from '../shared/lessons.js';
import { lessonSchema } from '../shared/schema.js';
import { CONTENT } from '../shared/generated/content.js';

const patterns = patternsFrom(CONTENT.progression);
const md = (w: string) => readFileSync(`content/lessons/week-${w}.md`, 'utf8');
const json = (w: string) => JSON.parse(readFileSync(`content/lessons/week-${w}.json`, 'utf8'));
const convert = (text: string) => markdownToLesson(text, patterns);
/** Week 1's Markdown with one change, to test a single mistake at a time. */
const week1With = (from: string | RegExp, to: string) => {
  const text = md('01');
  const changed = text.replace(from, to);
  expect(changed, `pattern not found: ${from}`).not.toBe(text);
  return convert(changed);
};

describe('lesson Markdown', () => {
  it.each(['01', '02'])('week-%s.md converts into exactly the committed JSON, and back', (w) => {
    const r = convert(md(w));
    expect(r.errors).toEqual([]);
    expect(JSON.stringify(r.lesson, null, 2) + '\n').toBe(readFileSync(`content/lessons/week-${w}.json`, 'utf8'));
    expect(lessonToMarkdown(lessonSchema.parse(json(w)), patterns)).toBe(md(w));
  });

  it('a new week written in the template passes the lesson check as a draft (criterion 36)', () => {
    const text = md('01')
      .replace('week: 1', 'week: 3')
      .replace('skill: "Time Management"', 'skill: "Decision-Making"')
      .replace('ability: "Timekeeper"', 'ability: "Strategist"')
      .replace('status: published', 'status: draft');
    const r = convert(text);
    expect(r.errors).toEqual([]);
    const lesson = lessonSchema.parse(r.lesson);
    expect(lesson).toMatchObject({ week: 3, status: 'draft', ability: 'Strategist' });
    expect(checkLesson(lesson, CONTENT, 3).errors).toEqual([]);
  });

  it.each([3, 4, 5, 6, 7, 8])('Week %i has no lesson in the showcase and shows as coming soon', (week) => {
    const entry = CONTENT.curriculum.weeks.find((w) => w.week === week)!;
    expect(entry.status).toBe('coming_soon');
    expect(entry.title).toBeUndefined();
  });

  it('accepts the friendly spellings from the authoring kit', () => {
    const r = convert(
      md('01')
        .replace('- Rating: almost there', '- Rating: almost-there')
        .replace('traits_focus: [prioritization, composure, communication]', 'traits_focus: prioritization, composure, communication  # the focus')
        .replace(/- Traits: initiative \+1, communication \+1/, '- Traits: initiative, communication'),
    );
    expect(r.errors).toEqual([]);
    expect(JSON.stringify(r.lesson)).toBe(JSON.stringify(json('01')));
  });

  it('reports mistakes as readable sentences with line numbers', () => {
    expect(week1With('# Wrap', '# Wraps').errors).toEqual(expect.arrayContaining([expect.stringMatching(/Unknown section "# Wraps"/), 'The "# Wrap" section is missing.']));
    expect(week1With('# Teach 2 (core):', '# Teach 2:').errors.join('\n')).toMatch(/"# Teach 2: .*" needs \(core\) or \(optional\) and a title/);
    expect(week1With('- Check: ', '- Quiz: ').errors.join('\n')).toMatch(/Teach 1 script: "Quiz" is not one of "Talk track", "Example", "Check"\.[\s\S]*Teach 1 script: "Check" is missing\./);
    expect(week1With('Format: email', 'Format: letter').errors.join('\n')).toMatch(/Model: "Format" is call or email\./);
    expect(week1With('# Hook', '# Opening scene').errors.join('\n')).toMatch(/"# Opening scene" is from the old template/);
    expect(week1With('## Success checklist', '## Checklist').errors.join('\n')).toMatch(/Practice card: the "## Success checklist" section is missing\./);
    expect(week1With('## Debrief prompt\n', '## Debrief\n').errors.join('\n')).toMatch(/Decision 1: the "## Debrief prompt" section is missing\./);
    expect(week1With('- Rating: partly effective', '- Rating: pretty good').errors[0]).toMatch(/^line \d+: Decision 1, Choice A: the rating "pretty good" should be strongest, almost there, partly effective or backfires\.$/);
    expect(week1With('- Reaction: neutral', '- Reaction: thrilled').errors[0]).toMatch(/Choice A: the reaction "thrilled" should be one of neutral, thinking, pleased, concerned/);
    expect(week1With(/- Reaction line: Inbox looks great![^\n]*\n/, '').errors).toEqual([expect.stringMatching(/^line \d+: Decision 1, Choice A: "Reaction line" is missing\.$/)]);
    expect(week1With('- Traits: initiative +1, communication +1', '- Traits: initiative +2, communication +1').errors[0]).toMatch(/Choice A: a partly effective choice scores \+1, \+1 \(in that order\)/);
    expect(week1With('- Traits: initiative +1, communication +1', '- Traits: initiative +1, charisma +1').errors[0]).toMatch(/"charisma" is not one of the seven traits/);
    expect(week1With('- Gets right: Quick wins', '- Gets it right: Quick wins').errors.join('\n')).toMatch(/"Gets it right" is not a choice field/);
    expect(week1With('## Choice B', '## Choice C').errors.join('\n')).toMatch(/choices go A, B, C, D in order; found Choice C in position 2/);
    expect(week1With('(if Decision 1 was A or C)', '(when Decision 1 was A)').errors.join('\n')).toMatch(/a variant heading looks like "## Scenario variant \(if Decision 1 was A or C\)"/);
    expect(week1With('status: published', 'status: live').errors).toEqual(['line 6: "status" must be draft or published.']);
    expect(week1With('Sort the work by deadline and impact', 'Sort <b>the work</b> by deadline and impact').errors).toContain('HTML is not allowed in a lesson.');
    expect(convert('# Objectives\n1. x').errors[0]).toMatch(/must start with the header block/);
  });

  it('keeps continuation lines with their field and joins wrapped paragraphs', () => {
    const r = convert(
      md('01')
        .replace('- Consequence: By 9:45 the unread count is zero and [Name] feels on top of', '- Consequence: By 9:45 the unread count is zero and [Name] feels on top\n  of')
        .replace("The caterer's voicemail sits among nine new emails", "The caterer's voicemail sits among\nnine new emails")
        .replace('- Talk track: A two-minute sort beats', '- Talk track: A two-minute\n  sort beats'),
    );
    expect(r.errors).toEqual([]);
    expect(JSON.stringify(r.lesson)).toBe(JSON.stringify(json('01')));
  });
});
