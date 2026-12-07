# Lessons

Each week is one Markdown file, `week-01.md` to `week-08.md`. **The Markdown file is the master
copy.** The build turns it into `week-0N.json` (never edit the JSON by hand) and runs the lesson
check: errors stop the build, warnings are listed. `week-01.md` and `week-02.md` are complete
examples; `TEMPLATE.md` is a blank one.

## Adding a week (all on the GitHub website)

1. Open `content/lessons/` → **Add file → Create new file** → name it `week-03.md` (the week's
   number). Paste `TEMPLATE.md`, fill it in, keep `status: draft`.
2. **Commit changes → Create a new branch** → **Propose changes** → **Create pull request**.
3. The **Lesson check** on the pull request lists every problem, for example
   `line 88: Decision 2, Choice C: "Why another works better" is missing.` Edit the file on the
   same branch (pencil icon) until the check is green.
4. Vercel posts a **preview link** on the pull request. Drafts are playable there (the preview has
   its own copy of the database), so rehearse the lesson and open its guide at `#/guide/3`.
5. When it's ready, change `status: draft` to `status: published` and merge. Production then shows
   the week in the office. Drafts never appear in production.
6. To take a week back, set `status: draft` again and merge (or **Revert** the pull request). Team
   history is never affected.

You can also write the lesson anywhere (a doc, a chat with Claude) and ask Claude to put it into this
template.

## The rules the check applies

- Header: `week` matches the file name; `skill` and `ability` match the curriculum
  (`content/curriculum.json`); `status` is `draft` or `published`.
- A lesson runs 22–25 minutes in five parts, each with what the room sees and a private
  `## Script (guide)`:
  - **Hook** (2 min): the opening scene, one `## Question` to the room; script: Say, Listen for.
  - **Teach** (5 min): 2–3 slides, `# Teach 1 (core): Headline` or `(optional)`, each a headline and up
    to three short points; script: Talk track, Example, Check (a check-for-understanding question).
  - **Model** (3 min): `# Model (core|optional): Title`, `Format: call` or `email`, `## Lines` (a short
    call excerpt or email) with notes under lines as `> note`; script: Set up, Read, Point out (1–3).
  - **Practice** (12 min): the decisions, about 4 minutes each.
  - **Wrap** (3 min): `## Takeaway` (headline plus 1–3 points) and `## Commitment` (one personal
    commitment); script: Say, Commitment round, Practice card.
  - **Practice card (guide)**: a one-page role-play or rewrite for between sessions (Title, Format,
    Minutes, Source; Setup; Roles or Draft; Steps; Success checklist). Printed from the guide, never on stage.
- Timing plan: one line per part, in order (Hook, Teach 1…, Model, Decision 1…, Wrap). The total is
  22–25 and equals `minutes`; core content (everything not marked optional) fits 22, so mark at least
  3 minutes optional. When a session runs behind, Facilitator Mode offers to skip the optional slides.
- On-stage word limits (errors): Hook scene 70, question 20; Teach headline 8, point 10; Model title 10,
  line 25, note 6, all lines and notes 100; scenario 60 (90 with a variant); discussion 20; choice 30;
  consequence 50; reaction line 12; feedback fields 40; debrief prompt 22; objectives 25; takeaway
  headline 22, points 16; commitment 22. Practice card under 380 words.
- Each decision: Scenario, Discussion prompt, Facilitator prompts, 3–4 choices (A, B, C, optional
  D), Debrief prompt, Debrief guidance; optional Cast and Scenario variants.
- Each choice: Text, Rating (strongest, almost there, partly effective, backfires), Reaction
  (neutral, thinking, pleased, concerned), Reaction line, Consequence, Gets right, Improve at work
  (for the strongest: Taking it further at work), Rationale, Workplace example, Traits; plus
  Overlooks and Why another works better on every choice that isn't the strongest. XP is optional
  (blank = the rating's default).
- Exactly one strongest and at least one almost there per decision. The strongest move shouldn't sit
  in the same letter every time, and every choice in a decision is about the same length (at most 4
  words apart).
- Traits come from the seven (judgment, empathy, adaptability, composure, communication,
  prioritization, initiative), strongest first. Points follow the rating: strongest +3 +1 +1,
  almost there +2 +2, partly effective +1 +1, backfires +1 (you may leave the points off).
  Only the strongest move actually earns XP and trait points in the app (the other patterns are
  checked for fairness but award nothing: `earns: false` in `content/progression.json`).
- Sections and lines marked (guide) appear only in Facilitator Mode (the presenter view) and the guide,
  never on the stage or in the audience window.
- Tokens: `[Name]`, `[Team]`, `[they]`, `[them]`, `[their]`. No HTML.
