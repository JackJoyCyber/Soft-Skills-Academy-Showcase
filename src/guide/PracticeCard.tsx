// The lesson's practice card: a one-page role-play or rewrite exercise for teams to do between
// sessions, with its success checklist. Printed from the Facilitator Guide; never drawn on stage.
import type { Lesson } from '../../shared/schema';
import { Tok } from './GuidePage';

export function PracticeCard({ lesson }: { lesson: Lesson }) {
  const c = lesson.practiceCard;
  return (
    <article className="guide-card" data-testid="practice-card">
      <div className="guide-card-kicker">
        Practice card · Week {lesson.week} · {lesson.skill} · {c.format === 'role-play' ? 'Role-play' : 'Rewrite'}, about {c.minutes} minutes
      </div>
      <h3 className="guide-card-title">
        <Tok text={c.title} />
      </h3>
      <p>
        <Tok text={c.setup} />
      </p>
      {c.roles.length > 0 && (
        <div className="guide-card-roles">
          {c.roles.map((r) => (
            <div key={r.who} className="guide-card-role">
              <b>
                <Tok text={r.who} />
              </b>
              <p>
                <Tok text={r.brief} />
              </p>
            </div>
          ))}
        </div>
      )}
      {c.draft && (
        <div className="guide-card-draft">
          <div className="guide-card-label">The draft to rewrite</div>
          {c.draft.split(/\n+/).map((line, i) => (
            <p key={i}>
              <Tok text={line} />
            </p>
          ))}
        </div>
      )}
      <div className="guide-card-label">Steps</div>
      <ol>
        {c.steps.map((s) => (
          <li key={s}>
            <Tok text={s} />
          </li>
        ))}
      </ol>
      <div className="guide-card-label">Success checklist</div>
      <ul className="guide-card-checklist">
        {c.checklist.map((s) => (
          <li key={s}>
            <span className="guide-card-box" aria-hidden />
            <Tok text={s} />
          </li>
        ))}
      </ul>
      <p className="guide-card-foot">
        From: <Tok text={c.source} />. Practise in pairs or as a team; nothing is written into the app or handed in.
      </p>
    </article>
  );
}
