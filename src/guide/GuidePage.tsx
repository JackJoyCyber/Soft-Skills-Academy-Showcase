// The Facilitator Guide, generated from the same lesson file the stage runs from, so the two can't
// drift apart. Opens in its own tab (#/guide/N), reads well on a phone, and prints cleanly on
// Letter or A4 (the browser's Save as PDF works too). The footer carries the content version and
// the lesson fingerprint, which Facilitator Mode also shows.
import { useEffect, useState, type ReactNode } from 'react';
import { CONTENT, CONTENT_VERSION } from '../lib/content';
import { fetchLesson } from '../lesson/store';
import { choiceGrowth, smartQuotes } from '../../shared/lessons';
import type { Choice, Decision, Lesson, Rating } from '../../shared/schema';

const RATING_TONE: Record<Rating, string> = { strongest: '#0f7a52', almost: '#2457a6', partly: '#8a6400', backfires: '#a33a2c' };
const label = (r: Rating) => CONTENT.progression.ratings[r].label;
const growthText = (c: Choice) => {
  const g = choiceGrowth(CONTENT.progression, c);
  return `${g.xp} XP · ${Object.entries(g.traits).map(([k, v]) => `${k} +${v}`).join(', ')}`;
};

/** Shows tokens as readable placeholders: the guide is the same for every team. */
function Tok({ text }: { text: string }) {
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

export function GuidePage({ week }: { week: number }) {
  const [data, setData] = useState<{ lesson: Lesson; fingerprint: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    document.title = `Facilitator Guide · Week ${week}`;
    fetchLesson(week).then(setData, (e: Error) => setError(e.message));
  }, [week]);

  if (error) return <div className="guide"><p>{error}</p></div>;
  if (!data) return <div className="guide"><p>Loading the guide…</p></div>;
  const { lesson, fingerprint } = data;
  const curriculum = CONTENT.curriculum.weeks.find((w) => w.week === lesson.week);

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
        <table className="guide-table">
          <tbody>
            {lesson.timing.map((t) => (
              <tr key={t.segment}>
                <td>{t.segment}</td>
                <td className="num">{t.minutes} min</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Opening scene">
        <p className="guide-onscreen">
          <Tok text={lesson.opening.text} />
        </p>
        <Private title="Teaching notes">{lesson.teachingNotes}</Private>
      </Section>

      {lesson.decisions.map((d, i) => (
        <DecisionGuide key={d.key} decision={d} index={i} />
      ))}

      <Section title="Reflection">
        <p className="guide-onscreen">
          <Tok text={lesson.reflection} />
        </p>
      </Section>

      <Section title="Takeaway">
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
        <p>
          <b>Ability earned:</b> {lesson.ability}.
        </p>
      </Section>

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
          Lesson total = the three locked decisions + {CONTENT.progression.completionXp} XP for completing, and +{CONTENT.progression.focusTraitBonus} to each focus trait. Facilitator bonus up to {CONTENT.progression.bonus.maxXp} XP and {CONTENT.progression.bonus.maxTraitPoints} trait points, with a reason.
        </p>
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
