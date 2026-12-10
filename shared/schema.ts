import { z } from 'zod';
import { CHOICE_KEYS, MAX_ACTIVE_TEAMS, RATINGS, REACTIONS, TRAITS } from './constants.js';

export { CHOICE_KEYS, RATINGS, REACTIONS, TRAITS };

export const traitSchema = z.enum(TRAITS);
export type Trait = z.infer<typeof traitSchema>;

export const ratingSchema = z.enum(RATINGS);
export type Rating = z.infer<typeof ratingSchema>;

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const curriculumSchema = z.object({
  version: z.number(),
  weeks: z
    .array(
      z.object({
        week: z.number().int().min(1).max(8),
        skill: z.string().min(1),
        /** Lesson title, once the lesson is written. */
        title: z.string().min(1).optional(),
        /** One or two sentences shown on the office destination card. */
        teaser: z.string().min(1).max(200),
        ability: z.string().min(1),
        abilityMeaning: z.string().min(1),
        location: z.string().min(1),
        locationLabel: z.string().min(1),
        /** Set by the content build from the week's lesson file: published only if content/lessons/week-0N.json says so. */
        status: z.enum(['coming_soon', 'published']).default('coming_soon'),
      }),
    )
    .length(8),
});

export const castSchema = z.object({
  characters: z
    .array(z.object({ id: z.string(), defaultName: z.string(), accent: hex, silhouette: z.string() }))
    // One look per active team.
    .length(MAX_ACTIVE_TEAMS),
  coworkers: z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), accent: hex })),
  palette: z.array(z.object({ key: z.string(), label: z.string(), hex })).min(MAX_ACTIVE_TEAMS),
});

export const progressionSchema = z.object({
  traits: z.array(traitSchema).length(7),
  traitStart: z.number().int(),
  traitMax: z.number().int(),
  // pattern: the trait points a lesson lists for a choice of this rating (checked when authoring);
  // earns: false means the choice is shown and discussed but awards no XP or trait points.
  ratings: z.record(ratingSchema, z.object({ label: z.string(), xp: z.number().int(), pattern: z.array(z.number().int()), earns: z.boolean().default(true) })),
  completionXp: z.number().int(),
  focusTraitBonus: z.number().int(),
  bonus: z.object({ maxXp: z.number().int(), maxTraitPoints: z.number().int() }),
  adjustmentLimits: z.object({ xp: z.number().int(), traitPerLesson: z.number().int() }),
  levels: z.array(z.number().int()).min(2),
  /**
   * Visual stages. `lessonsCompleted` is out of the eight Soft Skills lessons; since Academy Stage 3 it is
   * scaled to all of the team's courses (`stageForShare` in shared/academy.ts). The last stage also needs
   * the team on pace (shared/progression.ts).
   */
  stages: z.array(z.object({ stage: z.number().int(), name: z.string(), lessonsCompleted: z.number().int() })),
  /** Module courses (Academy Stage 3): XP per right answer of a completed module, and for completing it. */
  modules: z.object({ xpPerRight: z.number().int().min(0), completionXp: z.number().int().min(0) }),
  /** After a miss: this many strongest moves in a row win back one step and the stage; paceStreak in a row win back the rest. */
  recovery: z.object({ tierStreak: z.number().int().min(1), paceStreak: z.number().int().min(2), xpPerStep: z.number().int().min(0) }),
});

// ---------------------------------------------------------------------------
// Lessons (content/lessons/week-0N.json). Fields marked "guide" appear only in the
// Facilitator Guide and Facilitator Mode, never on the presentation stage. Further rules
// (word counts, fairness, trait patterns) are checked in shared/lessons.ts.
// ---------------------------------------------------------------------------
export const reactionSchema = z.enum(REACTIONS);
export type Reaction = z.infer<typeof reactionSchema>;
const choiceKey = z.enum(CHOICE_KEYS);
const text = z.string().trim().min(1);

export const castMemberSchema = z.object({ coworker: z.string(), pose: z.enum(['conversation', 'office']).default('conversation') });

export const choiceSchema = z
  .object({
    key: choiceKey,
    text,
    rating: ratingSchema,
    reaction: reactionSchema,
    reactionLine: text,
    consequence: text,
    getsRight: text,
    /** Required unless strongest. */
    overlooks: text.optional(),
    /** "Why another response may work better". Required unless strongest. */
    whyAnother: text.optional(),
    /** "Improve at work" (for the strongest choice: "Taking it further at work"). */
    improve: text,
    rationale: text, // guide
    workplaceExample: text, // guide
    /** Traits the choice demonstrates, strongest first; points follow the rating's pattern. */
    traits: z.array(traitSchema).min(1).max(3),
    /** Optional XP override (0-50); blank means the rating's default. */
    xp: z.number().int().min(0).max(50).optional(),
  })
  .strict();

export const variantSchema = z
  .object({
    /** Earlier decision whose choice changes this scenario. */
    after: z.string(),
    choices: z.array(choiceKey).min(1),
    /** Added after the scenario text. */
    text,
  })
  .strict();

export const decisionSchema = z
  .object({
    key: z.string().regex(/^d[1-4]$/),
    title: text,
    cast: z.array(castMemberSchema).max(2).default([]),
    scenario: text,
    variants: z.array(variantSchema).default([]),
    discussion: text,
    facilitatorPrompts: z.array(text).min(1), // guide
    choices: z.array(choiceSchema).min(3).max(4),
    debrief: text,
    debriefGuidance: text, // guide
  })
  .strict();

/** Teach slide: a headline and up to three short points on stage; the script stays private. */
export const teachSlideSchema = z
  .object({
    headline: text,
    points: z.array(text).min(1).max(3),
    core: z.boolean(),
    script: z.object({ talk: text, example: text, check: text }).strict(), // guide
  })
  .strict();

/** Model: a short call excerpt or client email, with notes beside the lines that show the skill. */
export const modelSchema = z
  .object({
    title: text,
    format: z.enum(['call', 'email']),
    core: z.boolean(),
    lines: z
      .array(z.object({ speaker: z.string().trim().min(1).optional(), text, note: z.string().trim().min(1).optional() }).strict())
      .min(2)
      .max(8),
    script: z.object({ setup: text, read: text, pointOut: z.array(text).min(1).max(3) }).strict(), // guide
  })
  .strict();

/** Practice card (guide only): done by the team between sessions, never shown on stage. */
export const practiceCardSchema = z
  .object({
    title: text,
    format: z.enum(['role-play', 'rewrite']),
    minutes: z.number().int().min(5).max(30),
    source: text,
    setup: text,
    roles: z.array(z.object({ who: text, brief: text }).strict()).max(3).default([]),
    draft: z.string().trim().default(''),
    steps: z.array(text).min(2).max(5),
    checklist: z.array(text).min(3).max(5),
  })
  .strict();

export const lessonSchema = z
  .object({
    week: z.number().int().min(1).max(8),
    skill: text,
    title: text,
    ability: text,
    status: z.enum(['draft', 'published']),
    minutes: z.number().int().min(5).max(60),
    focusTraits: z.array(traitSchema).min(2).max(3),
    objectives: z.array(text).min(2).max(4),
    timing: z.array(z.object({ segment: text, minutes: z.number().multipleOf(0.5).min(0.5) })).min(1), // guide; half minutes allowed
    // Hook (about 2 min): the opening scene and one question to the room.
    hook: z
      .object({
        text,
        question: text,
        cast: z.array(castMemberSchema).max(2).default([]),
        script: z.object({ say: text, listenFor: text }).strict(), // guide
      })
      .strict(),
    // Teach (about 5 min): 2-3 concept slides, one idea each.
    teach: z.array(teachSlideSchema).min(2).max(3),
    // Model (about 3 min): what good sounds like, annotated.
    model: modelSchema,
    decisions: z.array(decisionSchema).min(1).max(4),
    // Wrap (about 3 min): the takeaway plus one personal commitment.
    takeaway: z.object({ headline: text, points: z.array(text).min(1).max(3) }).strict(),
    wrap: z
      .object({
        commitment: text,
        script: z.object({ say: text, round: text, card: text }).strict(), // guide
      })
      .strict(),
    // Between sessions (guide): a one-page role-play or rewrite exercise, printed from the guide.
    practiceCard: practiceCardSchema,
  })
  .strict();

export type Lesson = z.infer<typeof lessonSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type Choice = z.infer<typeof choiceSchema>;
export type ChoiceKey = (typeof CHOICE_KEYS)[number];

export const contentBundleSchema = z.object({
  curriculum: curriculumSchema,
  cast: castSchema,
  progression: progressionSchema,
});

export type ContentBundle = z.infer<typeof contentBundleSchema>;
export type Curriculum = z.infer<typeof curriculumSchema>;
export type WeekInfo = Curriculum['weeks'][number];
export type Progression = z.infer<typeof progressionSchema>;

// ---------------------------------------------------------------------------
// Module courses (content/courses/<course>/module-NN.json; Academy Stage 2). A module is a short
// facilitator-run session: an intro, 4-6 term cards, 3-4 "what is the caller asking?" decisions and a
// recall check. Fields marked "guide" are the facilitator's script, never on stage. Further rules (word
// limits, one right answer, example.com only, related terms that exist) are in shared/modules.ts.
// ---------------------------------------------------------------------------
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);

/** Who handles what: the course's handoff roles (a generic draft until the owner corrects it). */
export const handoffSchema = z
  .object({
    draft: z.boolean(),
    note: text,
    roles: z.array(z.object({ id: slug, name: text, handles: text }).strict()).min(2).max(8),
    rules: z.array(text).min(1).max(12),
  })
  .strict();

export const termCardSchema = z
  .object({
    id: slug,
    term: text,
    definition: text,
    analogy: text,
    callersSay: z.array(text).min(1).max(2),
    mixUp: text,
    handledBy: slug,
    handoff: text,
    related: z.array(slug).max(4).default([]),
    example: text,
    ask: text, // guide: a question to the room
  })
  .strict();

const answerChoice = z.object({ key: choiceKey, text }).strict();

export const callerDecisionSchema = z
  .object({
    id: z.string().regex(/^c[1-4]$/),
    caller: text,
    question: text,
    choices: z.array(answerChoice).length(4),
    answer: choiceKey,
    explain: text,
    handledBy: slug,
    listenFor: text, // guide
  })
  .strict();

export const recallItemSchema = z
  .object({
    id: z.string().regex(/^r[1-5]$/),
    prompt: text,
    choices: z.array(answerChoice).length(4),
    answer: choiceKey,
    why: text,
  })
  .strict();

export const moduleContentSchema = z
  .object({
    course: slug,
    position: z.number().int().min(1).max(50),
    title: text,
    status: z.enum(['draft', 'published']),
    minutes: z.object({ live: z.number().int().min(5).max(30), self: z.number().int().min(5).max(30) }).strict(),
    intro: z.object({ headline: text, points: z.array(text).min(1).max(3), say: text /* guide */, learner: text /* self-paced: read in place of the spoken script */ }).strict(),
    terms: z.array(termCardSchema).min(4).max(6),
    decisions: z.array(callerDecisionSchema).min(3).max(4),
    recall: z.array(recallItemSchema).min(3).max(5),
    wrap: z.object({ takeaway: text, say: text /* guide */, learner: text /* self-paced */ }).strict(),
  })
  .strict();

export type Handoff = z.infer<typeof handoffSchema>;
export type TermCard = z.infer<typeof termCardSchema>;
export type CallerDecision = z.infer<typeof callerDecisionSchema>;
export type RecallItem = z.infer<typeof recallItemSchema>;
export type ModuleContent = z.infer<typeof moduleContentSchema>;
