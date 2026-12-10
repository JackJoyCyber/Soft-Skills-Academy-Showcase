// Plain constants shared by the schema, the server and the browser. Kept free of zod so the
// browser bundle never loads it (zod probes `new Function`, which the Content Security Policy blocks).
export const TRAITS = ['judgment', 'empathy', 'adaptability', 'composure', 'communication', 'prioritization', 'initiative'] as const;
export const RATINGS = ['strongest', 'almost', 'partly', 'backfires'] as const;
export const REACTIONS = ['neutral', 'thinking', 'pleased', 'concerned'] as const;
export const CHOICE_KEYS = ['A', 'B', 'C', 'D'] as const;
/** Active teams the app can hold at once (removed teams with history are archived, not counted). */
export const MAX_ACTIVE_TEAMS = 10;
/** A removed team can be brought back for this many days; after that one with no history is deleted. */
export const REMOVED_KEEP_DAYS = 14;
/** Archived teams keep their id, so ids run up to this. */
export const MAX_TEAM_ID = 99;
/** Runs started before four decisions per lesson (attempts.decision_count null) play the first three. */
export const LEGACY_DECISIONS = 3;
/** The drawn emblems a school's signature item can carry (migration 014; `SignatureGlyph`). */
export const SIGNATURE_ICONS = ['laurel', 'compass', 'book', 'shield', 'star', 'key'] as const;
export type SignatureIcon = (typeof SIGNATURE_ICONS)[number];
