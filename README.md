# Soft Skills Academy (showcase)

An interactive soft-skills training app run by one facilitator for small teams. The facilitator
shares one browser window on a call or a meeting-room screen; each team plays a weekly lesson as a
fictional character who grows in confidence as the team makes strong decisions, and looks visibly
frazzled for a while when it doesn't.

> **This is a showcase with demo content only.** The two playable lessons are written for a
> made-up events company ("Lantern Lane Events") to show the format; the real course, its data and
> its deployment are private. Weeks 3–8 appear as "coming soon". Code comments that mention
> planning documents (Revision 2 / Revision 3) or `CLAUDE.md` refer to private files not included here.

![The team ring](docs/screenshots/1-team-ring.jpg)

## What it does

- **Team ring.** Up to ten teams, each identified only by a team name and a fictional character
  (no personal data is ever collected). Level, XP, lessons and earned abilities at a glance.
- **An office to explore.** An isometric SVG office with one destination per week, where the team's
  coworkers work; each earned ability stands as a team-coloured pennant with its own prop (an hourglass,
  a chess knight, balance scales, a trophy…).
- **Lessons as decisions.** Each lesson is an opening scene, short teaching slides and four workplace decisions (the last one closes the loop) with four
  choices. The team discusses, the facilitator holds to lock in a choice (with a five-second undo),
  then the stage shows what happened, what the choice gets right and what it overlooks. Choosing the
  strongest move reveals it at once; otherwise the facilitator reveals it when the discussion is ready.
- **Growth and setbacks.** Only the strongest move earns XP and trait points. A miss earns nothing and
  the character drops a stage and looks rough (tired eyes, coffee stain, crooked jacket, spilling
  papers, in three grades) until two strong moves in a row win a step back, or four put the team
  back on pace. Four stages dress up as the team progresses, from a nervous new hire to a confident
  leader in a suit.
- **Facilitator Mode and Presentation Mode.** A private control panel (amber frame) with teaching
  notes, prompts, the answer key and private notes per step; a clean presentation stage with a
  hideable operator pill and keyboard shortcuts. A printable Facilitator Guide per lesson.
- **Audience window.** Like a slide program's presenter view: a second window shows the stage only
  (share it in the video call or put it on the room display) while the facilitator keeps the private
  control panel open and usable. The two stay in step through the browser, and keys pressed in either
  window work.
- **Sign-in tools.** Change the passphrase, reset a forgotten one with the setup code, and an optional
  second passphrase for a presenter who can run sessions and lessons but not change teams, data or
  growth (the server enforces it).
- **Approval and history.** Growth is only counted once the facilitator approves it, optionally with a
  discussion bonus or an adjustment (each needs a private reason); a correction can also be made
  outside a lesson. History is add-only: corrections are new entries, never edits.
- **Data you can trust.** Writes are queued in the browser and retried after a network drop without
  duplicates. One-click export of all data with per-table checksums, a restore that verifies every
  table or changes nothing, and a nightly backup job with an automatic restore check.
- **Finishing a group.** A printable results report and a CSV table, then a reset for the next group
  (only after a fresh full download, so the group can always be restored).
- **Lessons in Markdown.** Lessons are written in a Markdown template and converted to validated JSON;
  an authoring check catches missing fields, unfair choice lengths and text that won't fit the stage.

| | |
|---|---|
| ![Office](docs/screenshots/2-office.jpg) | ![A decision](docs/screenshots/3-decision.jpg) |
| ![Feedback after a choice](docs/screenshots/4-feedback.jpg) | ![Facilitator Mode](docs/screenshots/5-facilitator-mode.jpg) |
| ![Earned abilities in the office](docs/screenshots/7-office-emblems.jpg) | ![Growth and setbacks](docs/screenshots/9-growth-and-setbacks.jpg) |

<p>
  <img src="docs/screenshots/6-approval.jpg" alt="Approval with a discussion bonus" width="260">
  <img src="docs/screenshots/8-finish-group.jpg" alt="Finishing a group" width="320">
</p>

## How it is built

- **Front end:** Vite, React 19, TypeScript, Tailwind CSS v4, zustand and motion. The stage is a fixed
  1920×1080 canvas scaled to fit any screen. Characters are hand-built SVG with blinking, breathing
  and reaction cues, all off under `prefers-reduced-motion`.
- **API:** a single serverless function (`api/index.ts` → `server/router.ts`); `server/local.ts`
  serves the same API and the built app on one machine.
- **Database:** PostgreSQL via `pg`, with SQL migrations in `db/migrations`. While a session is
  running, only the selected team's progress can be read or changed; this is enforced by database
  triggers and scoped views, and checked again on the server.
- **Sign-in:** one facilitator, scrypt-hashed passphrase, HMAC-signed HttpOnly session cookie,
  lockout after repeated failures, same-origin JSON-only writes and a strict Content Security Policy.
- **Content:** JSON and Markdown in `content/`, validated with zod and compiled at build time. Lessons
  are only served to the signed-in facilitator; draft lessons never reach production.
- **Build checks:** every build scans the output for connection strings, tokens and secret values.

## Running it

You need Node.js 22 and PostgreSQL 16.

```bash
npm install
cp .env.example .env.local   # then fill in the values (see the comments in the file)
npm run build
npm run local                # http://127.0.0.1:47800
```

`DATABASE_URL` and `DATABASE_URL_UNPOOLED` can point at the same local database. Open the app, enter
the `SETUP_CODE` once to choose a facilitator passphrase, and start a session for a team.

## Tests

```bash
npm test                     # content check + 156 unit and API tests (needs TEST_DATABASE_URL, wiped by the tests)
npx tsx e2e/day1.ts          # browser walkthroughs day1 … day8 (352 checks), on a fresh database with npm run local running
```

The walkthroughs drive a real Chromium through setup, sessions, both demo lessons, approval,
export and restore, teams, finishing a group, sign-in roles and the audience window, including an axe accessibility scan.

## Layout

```
api/            serverless entry point
server/         API: auth, sessions, lessons, progress, backups, teams, results
shared/         types, progression rules, lesson check, generated content
src/            React app: stage, ring, office, lesson runner, facilitator panels, guide
content/        curriculum, cast, progression rules, lessons (Markdown masters)
db/migrations/  SQL migrations, applied in order
scripts/        content build, migrations, backup job, data CLI, build scans
tests/, e2e/    unit/API tests and browser walkthroughs
```

This repository has no open-source licence. Third-party packages are listed in
[docs/licenses.md](docs/licenses.md).
