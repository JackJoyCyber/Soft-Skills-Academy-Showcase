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
  /** Visual stages by approved lessons; the last stage also needs the team on pace (shared/progression.ts). */
  stages: z.array(z.object({ stage: z.number().int(), name: z.string(), lessonsCompleted: z.number().int() })),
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
    timing: z.array(z.object({ segment: text, minutes: z.number().int().min(1) })).min(1), // guide
    opening: z.object({ text, cast: z.array(castMemberSchema).max(2).default([]) }).strict(),
    teachingNotes: text, // guide
    decisions: z.array(decisionSchema).min(1).max(4),
    reflection: text,
    takeaway: z.object({ headline: text, points: z.array(text).min(1).max(4) }).strict(),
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
