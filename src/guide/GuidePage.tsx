// The Facilitator Guide, generated from the same lesson file the stage runs from, so the two can't
// drift apart. Opens in its own tab (#/guide/N), reads well on a phone, and prints cleanly on
// Letter or A4 (the browser's Save as PDF works too). The footer carries the content version and
// the lesson fingerprint, which Facilitator Mode also shows.
import { useEffect, useState, type ReactNode } from 'react';
import { CONTENT, CONTENT_VERSION } from '../lib/content';
import { fetchLesson } from '../lesson/store';
import { choiceGrowth, planCore, planTotal, smartQuotes, timingPlan } from '../../shared/lessons';
import type { Choice, Decision, Lesson, Rating } from '../../shared/schema';
import { PracticeCard } from './PracticeCard';

const RATING_TONE: Record<Rating, string> = { strongest: '#0f7a52', almost: '#2457a6', partly: '#8a6400', backfires: '#a33a2c' };
const label = (r: Rating) => CONTENT.progression.ratings[r].label;
const growthText = (c: Choice) => {
  const g = choiceGrowth(CONTENT.progression, c);
  return `${g.xp} XP · ${Object.entries(g.traits).map(([k, v]) => `${k} +${v}`).join(', ')}`;
};

/** Shows tokens as readable placeholders: the guide is the same for every team. */
export function Tok({ text }: { text: string }) {
  const parts = smartQuotes(text).split(/(\[(?:Name|Team|they|They|them|Them|their|Their)\])/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\[.*\]$/.test(p) ? (
          <span key={i} className="guide-token">
            {p.slice(1, -1) === 'Name' ? 'the character' : p.slice(1, -1) === 'Team' ? 'the team' : p.slice(1, -1)}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

export function GuidePage({ week, cardOnly = false }: { week: number; cardOnly?: boolean }) {
  const [data, setData] = useState<{ lesson: Lesson; fingerprint: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    document.title = cardOnly ? `Practice card · Week ${week}` : `Facilitator Guide · Week ${week}`;
    fetchLesson(week).then(setData, (e: Error) => setError(e.message));
  }, [week, cardOnly]);

  if (error) return <div className="guide"><p>{error}</p></div>;
  if (!data) return <div className="guide"><p>Loading the guide…</p></div>;
  const { lesson, fingerprint } = data;
  const curriculum = CONTENT.curriculum.weeks.find((w) => w.week === lesson.week);
  const plan = timingPlan(lesson);
  if (cardOnly) {
    return (
      <div className="guide guide-card-page" data-testid="practice-card-page">
        <PracticeCard lesson={lesson} />
        <button type="button" className="guide-print no-print" onClick={() => window.print()} data-testid="print-card">
          Print the practice card
        </button>
      </div>
    );
  }

  return (
    <div className="guide" data-testid="guide">
      <header className="guide-header">
        <div className="guide-kicker">Facilitator Guide · Private · Week {lesson.week}</div>
        <h1>
          {lesson.skill}: “{lesson.title}”
        </h1>
        <table className="guide-facts">
          <tbody>
            <tr>
              <th>Ability earned</th>
              <td>
                {lesson.ability}
                {curriculum ? ` (${curriculum.abilityMeaning})` : ''}
              </td>
            </tr>
            <tr>
              <th>Length</th>
              <td>{lesson.minutes} minutes</td>
            </tr>
            <tr>
              <th>Focus traits</th>
              <td>{lesson.focusTraits.join(', ')}</td>
            </tr>
            <tr>
              <th>Status</th>
              <td>{lesson.status === 'published' ? 'Published' : 'Draft (not shown in the office)'}</td>
            </tr>
          </tbody>
        </table>
        <button type="button" className="guide-print no-print" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </header>

      <Section title="Objectives">
        <ol>
          {lesson.objectives.map((o) => (
            <li key={o}>
              <Tok text={o} />
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Timing plan">
        <table className="guide-table" data-testid="guide-timing">
          <tbody>
            {plan.map((t) => (
              <tr key={t.segment}>
                <td>
                  {t.section === 'Practice' ? `Practice: ${t.segment}` : t.segment}
                  {t.optional && <span className="guide-small"> (optional)</span>}
                </td>
                <td className="num">{t.minutes} min</td>
              </tr>
            ))}
            <tr>
              <th>Whole lesson / core content only</th>
              <th className="num">
                {planTotal(plan)} / {planCore(plan)} min
              </th>
            </tr>
          </tbody>
        </table>
        <p className="guide-small">Running behind? Facilitator Mode offers to skip the optional slides still ahead.</p>
      </Section>

      <Section title="Hook">
        <p className="guide-onscreen">
          <Tok text={lesson.hook.text} />
        </p>
        <p className="guide-onscreen">
          <b>Question for the room:</b> <Tok text={lesson.hook.question} />
        </p>
        <Private title="Script">
          <Dl rows={[['Say', lesson.hook.script.say], ['Listen for', lesson.hook.script.listenFor]]} />
        </Private>
      </Section>

      {lesson.teach.map((t, i) => (
        <section key={t.headline} className="guide-section guide-teach" data-testid="guide-teach">
          <h2>
            Teach {i + 1}: <Tok text={t.headline} /> <span className="guide-small">{t.core ? 'core' : 'optional'}</span>
          </h2>
          <ul className="guide-onscreen">
            {t.points.map((p) => (
              <li key={p}>
                <Tok text={p} />
              </li>
            ))}
          </ul>
          <Private title="Script">
            <Dl rows={[['Talk track', t.script.talk], ['Example', t.script.example], ['Check', t.script.check]]} />
          </Private>
        </section>
      ))}

      <section className="guide-section" data-testid="guide-model">
        <h2>
          Model: <Tok text={lesson.model.title} /> <span className="guide-small">{lesson.model.core ? 'core' : 'optional'} · {lesson.model.format}</span>
        </h2>
        <div className="guide-model">
          {lesson.model.lines.map((l, i) => (
            <div key={i} className="guide-model-line">
              <span>
                {l.speaker && <b>{l.speaker === '[Name]' ? 'The character' : l.speaker}: </b>}
                <Tok text={l.text} />
              </span>
              {l.note && (
                <span className="guide-model-note">
                  ← <Tok text={l.note} />
                </span>
              )}
            </div>
          ))}
        </div>
        <Private title="Script">
          <Dl rows={[['Set up', lesson.model.script.setup], ['Read', lesson.model.script.read], ...lesson.model.script.pointOut.map((p): [string, string] => ['Point out', p])]} />
        </Private>
      </section>

      {lesson.decisions.map((d, i) => (
        <DecisionGuide key={d.key} decision={d} index={i} />
      ))}

      <Section title="Wrap">
        <p className="guide-onscreen">
          <b>
            <Tok text={lesson.takeaway.headline} />
          </b>
        </p>
        <ul>
          {lesson.takeaway.points.map((p) => (
            <li key={p}>
              <Tok text={p} />
            </li>
          ))}
        </ul>
        <p className="guide-onscreen">
          <b>Commitment:</b> <Tok text={lesson.wrap.commitment} />
        </p>
        <p>
          <b>Ability earned:</b> {lesson.ability}.
        </p>
        <Private title="Script">
          <Dl rows={[['Say', lesson.wrap.script.say], ['Commitment round', lesson.wrap.script.round], ['Practice card', lesson.wrap.script.card]]} />
        </Private>
      </Section>

      <section className="guide-section guide-card-section" data-testid="guide-practice-card">
        <h2>Practice card (between sessions)</h2>
        <p className="guide-small no-print">
          Never shown on stage. Print it on its own page, or open it in a tab to share:{' '}
          <button type="button" className="guide-link" onClick={() => printCardOnly()} data-testid="print-card-only">
            Print the practice card only
          </button>{' '}
          · <a href={`#/guide/${lesson.week}/card`}>open it on its own</a>
        </p>
        <PracticeCard lesson={lesson} />
      </section>

      <section className="guide-section guide-answer-key" data-testid="answer-key">
        <h2>Answer key</h2>
        <div className="guide-scroll">
        <table className="guide-table guide-key">
          <thead>
            <tr>
              <th>Decision</th>
              {['A', 'B', 'C', 'D'].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lesson.decisions.map((d) => (
              <tr key={d.key}>
                <td>
                  {d.key.slice(1)}. <Tok text={d.title} />
                </td>
                {['A', 'B', 'C', 'D'].map((k) => {
                  const c = d.choices.find((x) => x.key === k);
                  return (
                    <td key={k} style={{ color: c ? RATING_TONE[c.rating] : undefined }}>
                      {c ? (
                        <>
                          <b>{label(c.rating)}</b>
                          <br />
                          <small>{choiceGrowth(CONTENT.progression, c).xp} XP</small>
                        </>
                      ) : (
                        '–'
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="guide-small">
          Lesson total = the {lesson.decisions.length === 4 ? 'four' : lesson.decisions.length} locked decisions + {CONTENT.progression.completionXp} XP for completing, and +{CONTENT.progression.focusTraitBonus} to each focus trait. Facilitator bonus up to {CONTENT.progression.bonus.maxXp} XP and {CONTENT.progression.bonus.maxTraitPoints} trait points, with a reason.
        </p>
        {lesson.decisions.length > 3 && (
          <p className="guide-small" data-testid="guide-older-runs">
            Runs of this lesson completed before 9 December 2026 played Decisions 1–3 only; they keep their scores, and a voided answer in one is answered again with those three.
          </p>
        )}
      </section>

      <footer className="guide-footer" data-testid="guide-footer">
        Content version {CONTENT_VERSION} · lesson fingerprint {fingerprint} · Facilitator Mode shows the same numbers.
      </footer>
    </div>
  );
}

function DecisionGuide({ decision: d, index }: { decision: Decision; index: number }) {
  return (
    <section className="guide-section guide-decision">
      <h2>
        Decision {index + 1}: <Tok text={d.title} />
      </h2>
      {d.cast.length > 0 && <p className="guide-small">With {d.cast.map((c) => CONTENT.cast.coworkers.find((w) => w.id === c.coworker)?.name ?? c.coworker).join(', ')}</p>}
      <p className="guide-onscreen">
        <b>Scenario:</b> <Tok text={d.scenario} />
      </p>
      {d.variants.map((v) => (
        <p key={v.text} className="guide-onscreen">
          <b>Variant</b> (if Decision {v.after.slice(1)} was {v.choices.join(' or ')}): <Tok text={v.text} />
        </p>
      ))}
      <p className="guide-onscreen">
        <b>Discussion prompt:</b> <Tok text={d.discussion} />
      </p>
      <Private title="Facilitator prompts">
        <ul>
          {d.facilitatorPrompts.map((p) => (
            <li key={p}>
              <Tok text={p} />
            </li>
          ))}
        </ul>
      </Private>
      {d.choices.map((c) => (
        <div key={c.key} className="guide-choice" style={{ borderColor: RATING_TONE[c.rating] }}>
          <h3>
            <span style={{ color: RATING_TONE[c.rating] }}>
              {c.key} · {label(c.rating)}
            </span>
            <span className="guide-small"> {growthText(c)}</span>
          </h3>
          <p className="guide-onscreen">
            <Tok text={c.text} />
          </p>
          <dl>
            <Row k={`Reaction (${c.reaction})`} v={`“${c.reactionLine}”`} />
            <Row k="Consequence" v={c.consequence} />
            <Row k="Gets right" v={c.getsRight} />
            {c.overlooks && <Row k="Overlooks" v={c.overlooks} />}
            {c.whyAnother && <Row k="Why another response may work better" v={c.whyAnother} />}
            <Row k={c.rating === 'strongest' ? 'Taking it further at work' : 'Improve at work'} v={c.improve} />
            <Row k="Rationale (private)" v={c.rationale} priv />
            <Row k="Workplace example (private)" v={c.workplaceExample} priv />
          </dl>
        </div>
      ))}
      <p className="guide-onscreen">
        <b>Debrief prompt:</b> <Tok text={d.debrief} />
      </p>
      <Private title="Debrief guidance">{d.debriefGuidance}</Private>
    </section>
  );
}

/** Prints only the practice card from the full guide (a print style hides the rest). */
function printCardOnly() {
  document.body.dataset.print = 'card';
  const done = () => {
    delete document.body.dataset.print;
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

function Dl({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="guide-dl">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>
            <Tok text={v} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Row({ k, v, priv }: { k: string; v: string; priv?: boolean }) {
  return (
    <div className={priv ? 'guide-private-row' : undefined}>
      <dt>{k}</dt>
      <dd>
        <Tok text={v} />
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="guide-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Private({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="guide-private">
      <div className="guide-private-title">{title} · facilitator only</div>
      {typeof children === 'string' ? <Tok text={children} /> : children}
    </div>
  );
}
