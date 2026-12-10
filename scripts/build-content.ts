// Compiles the JSON content files into a typed module used by both the app and the server.
// Run automatically before dev, build and tests. The output is committed so deployments
// never depend on runtime file access.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentBundleSchema, handoffSchema, lessonSchema, moduleContentSchema, type Handoff, type Lesson, type ModuleContent } from '../shared/schema.js';
import { checkModule } from '../shared/modules.js';
import { checkLesson } from '../shared/lessons.js';
import { launchArtCoverage } from '../shared/art.js';
import { buildArt } from './art.js';
import { markdownToLesson, patternsFrom } from './lesson-md.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));

const lessonsDir = join(root, 'content/lessons');

// The Markdown lesson (week-0N.md, the authoring kit's template) is the master copy: it is converted
// into week-0N.json here, and the JSON is never edited by hand.
const progressionRaw = read('content/progression.json');
let markdownErrors = 0;
for (const f of existsSync(lessonsDir) ? readdirSync(lessonsDir).filter((x) => x.endsWith('.md')).sort() : []) {
  if (/^(readme|template)/i.test(f)) continue;
  const m = /^week-0([1-8])\.md$/.exec(f);
  if (!m) {
    console.error(` - content/lessons/${f}: lesson files are named week-01.md to week-08.md.`);
    markdownErrors++;
    continue;
  }
  const result = markdownToLesson(readFileSync(join(lessonsDir, f), 'utf8'), patternsFrom(progressionRaw));
  for (const e of result.errors) console.error(` - content/lessons/${f}: ${e}`);
  if (!result.lesson) {
    markdownErrors++;
    continue;
  }
  if (result.lesson.week !== Number(m[1])) {
    console.error(` - content/lessons/${f}: the header says week ${result.lesson.week}, but the file is for week ${m[1]}.`);
    markdownErrors++;
    continue;
  }
  writeIfChanged(join(lessonsDir, f.replace(/\.md$/, '.json')), JSON.stringify(result.lesson, null, 2) + '\n');
}
if (markdownErrors) {
  console.error('Lesson check failed (fix the Markdown files above).');
  process.exit(1);
}
const lessonFiles = existsSync(lessonsDir) ? readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort() : [];

const bundle = {
  curriculum: read('content/curriculum.json'),
  cast: read('content/cast.json'),
  progression: read('content/progression.json'),
};

const parsed = contentBundleSchema.safeParse(bundle);
if (!parsed.success) {
  console.error('Content validation failed:');
  for (const issue of parsed.error.issues) console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

// Lessons: schema, then the lesson check (errors stop the build, warnings are printed).
const lessons: Lesson[] = [];
let lessonErrors = 0;
for (const f of lessonFiles) {
  const m = /^week-0([1-8])\.json$/.exec(f);
  if (!m) {
    console.error(` - content/lessons/${f}: lesson files must be named week-01.json to week-08.json.`);
    lessonErrors++;
    continue;
  }
  const result = lessonSchema.safeParse(read(`content/lessons/${f}`));
  if (!result.success) {
    for (const issue of result.error.issues) console.error(` - content/lessons/${f}: ${issue.path.join('.')}: ${issue.message}`);
    lessonErrors++;
    continue;
  }
  const report = checkLesson(result.data, parsed.data, Number(m[1]));
  for (const w of report.warnings) console.warn(` ! content/lessons/${f}: ${w}`);
  for (const e of report.errors) console.error(` - content/lessons/${f}: ${e}`);
  if (report.errors.length) lessonErrors++;
  else lessons.push(result.data);
}
if (lessonErrors) {
  console.error('Lesson check failed (fix the files above).');
  process.exit(1);
}
// Rehearsal: on a Vercel preview deployment (its own copy of the database) draft lessons are
// playable, so a new week can be tried before it is published. Production never shows drafts.
if (process.env.VERCEL_ENV === 'preview' || process.env.SSA_REHEARSE_DRAFTS === '1') {
  for (const l of lessons.filter((x) => x.status === 'draft')) {
    l.status = 'published';
    console.warn(` ! Week ${l.week} is a draft: playable on this preview build only.`);
  }
}
// A week is published only when its lesson file says so; the office shows the rest as coming soon.
for (const w of parsed.data.curriculum.weeks) {
  const lesson = lessons.find((l) => l.week === w.week);
  w.status = lesson?.status === 'published' ? 'published' : 'coming_soon';
  if (w.status === 'published') w.title = lesson!.title;
}
const published = lessons.filter((l) => l.status === 'published').map((l) => l.week);
for (const wk of published) {
  for (let earlier = 1; earlier < wk; earlier++) {
    if (!published.includes(earlier)) console.warn(` ! Week ${wk} is published but Week ${earlier} isn't.`);
  }
}

const json = JSON.stringify(parsed.data);
const lessonsJson = JSON.stringify(lessons);
const version = createHash('sha256').update(json).update(lessonsJson).digest('hex').slice(0, 10);
const out = `// Generated by scripts/build-content.ts. Do not edit by hand.\n` +
  `import type { ContentBundle } from '../schema.js';\n` +
  `export const CONTENT_VERSION = ${JSON.stringify(version)};\n` +
  `export const CONTENT: ContentBundle = ${json};\n`;

const outDir = join(root, 'shared/generated');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, 'content.ts');
writeIfChanged(outFile, out);
// Lessons are read only by the server, which sends them to the signed-in facilitator; they are
// kept out of the public browser bundle.
writeIfChanged(
  join(outDir, 'lessons.ts'),
  `// Generated by scripts/build-content.ts from content/lessons/. Do not edit by hand. Server only.\n` +
    `import type { Lesson } from '../schema.js';\n` +
    `export const LESSONS: Lesson[] = ${lessonsJson};\n`,
);
console.log(`Content OK (version ${version}, ${lessons.length} lesson(s): ${lessons.map((l) => `week ${l.week} ${l.status}`).join(', ') || 'none'}).`);

// Module courses: content/courses/<course>/module-NN.json plus handoff.json (who handles what). Like the
// lessons they are read only by the server, which sends them after sign-in. Drafts play on previews only.
const coursesDir = join(root, 'content/courses');
const moduleCourses: Record<string, { handoff: Handoff; modules: ModuleContent[] }> = {};
let moduleErrors = 0;
for (const course of existsSync(coursesDir) ? readdirSync(coursesDir).sort() : []) {
  const dir = join(coursesDir, course);
  const handoffResult = handoffSchema.safeParse(read(`content/courses/${course}/handoff.json`));
  if (!handoffResult.success) {
    for (const issue of handoffResult.error.issues) console.error(` - content/courses/${course}/handoff.json: ${issue.path.join('.')}: ${issue.message}`);
    moduleErrors++;
    continue;
  }
  const modules: ModuleContent[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'handoff.json').sort()) {
    const m = /^module-(\d\d)\.json$/.exec(f);
    const where = `content/courses/${course}/${f}`;
    if (!m) {
      console.error(` - ${where}: module files are named module-01.json, module-02.json, …`);
      moduleErrors++;
      continue;
    }
    const result = moduleContentSchema.safeParse(read(where));
    if (!result.success) {
      for (const issue of result.error.issues) console.error(` - ${where}: ${issue.path.join('.')}: ${issue.message}`);
      moduleErrors++;
      continue;
    }
    if (result.data.course !== course || result.data.position !== Number(m[1])) {
      console.error(` - ${where}: the file says course "${result.data.course}", module ${result.data.position}.`);
      moduleErrors++;
      continue;
    }
    modules.push(result.data);
  }
  const allTermIds = modules.flatMap((m) => m.terms.map((t) => t.id));
  const dupes = allTermIds.filter((id, i) => allTermIds.indexOf(id) !== i);
  for (const d of new Set(dupes)) {
    console.error(` - content/courses/${course}: the term id "${d}" is used in more than one card.`);
    moduleErrors++;
  }
  for (const m of modules) {
    const errors = checkModule(m, handoffResult.data, allTermIds);
    for (const e of errors) console.error(` - content/courses/${course}/module-${String(m.position).padStart(2, '0')}.json: ${e}`);
    if (errors.length) moduleErrors++;
  }
  if (process.env.VERCEL_ENV === 'preview' || process.env.SSA_REHEARSE_DRAFTS === '1') {
    for (const m of modules.filter((x) => x.status === 'draft')) {
      m.status = 'published';
      console.warn(` ! ${course} module ${m.position} is a draft: playable on this preview build only.`);
    }
  }
  moduleCourses[course] = { handoff: handoffResult.data, modules };
}
if (moduleErrors) {
  console.error('Module check failed (fix the files above).');
  process.exit(1);
}
writeIfChanged(
  join(outDir, 'modules.ts'),
  `// Generated by scripts/build-content.ts from content/courses/. Do not edit by hand. Server only.\n` +
    `import type { Handoff, ModuleContent } from '../schema.js';\n` +
    `export const MODULE_COURSES: Record<string, { handoff: Handoff; modules: ModuleContent[] }> = ${JSON.stringify(moduleCourses)};\n`,
);
console.log(`Modules OK (${Object.entries(moduleCourses).map(([c, v]) => `${c}: ${v.modules.filter((m) => m.status === 'published').length} of ${v.modules.length} published`).join('; ') || 'none'}).`);

// Art: content/art/ -> public/art/ (served) + shared/generated/art.ts (the manifest).
const characterIds = parsed.data.cast.characters.map((c) => c.id);
const coworkerIds = parsed.data.cast.coworkers.map((c) => c.id);
const art = await buildArt({ srcDir: join(root, 'content/art'), outDir: join(root, 'public/art'), characterIds, coworkerIds });
for (const w of art.warnings) console.warn(` ! ${w}`);
if (art.errors.length) {
  console.error('Art validation failed (fix or remove these files in content/art/):');
  for (const e of art.errors) console.error(` - ${e}`);
  process.exit(1);
}
writeIfChanged(
  join(outDir, 'art.ts'),
  `// Generated by scripts/build-content.ts from content/art/. Do not edit by hand.\n` +
    `import type { ArtManifest } from '../art.js';\n` +
    `export const ART: ArtManifest = ${JSON.stringify(art.manifest)};\n`,
);
const cov = launchArtCoverage(art.manifest, characterIds, coworkerIds);
console.log(`Art OK (${cov.present} of ${cov.total} launch images present, ${art.processed} processed, ${art.cached} cached; placeholders cover the rest).`);

function writeIfChanged(file: string, text: string) {
  const previous = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (previous !== text) writeFileSync(file, text);
}
