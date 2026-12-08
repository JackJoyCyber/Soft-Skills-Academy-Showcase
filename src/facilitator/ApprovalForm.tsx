// Facilitator Mode, on the lesson summary: the growth that completing the lesson recorded, and
// (facilitator only) a discussion or replay bonus (0–15 XP, up to 2 trait points) with a private
// reason, once per lesson. Mistakes are fixed afterwards with Void or Correct this lesson.
import { useState } from 'react';
import { HoldButton } from '../components/HoldButton';
import { CONTENT } from '../lib/content';
import { useLesson } from '../lesson/store';
import { useIsFacilitator } from '../store';
import { proposeLesson, type Picks } from '../../shared/lessons';
import { TRAITS } from '../../shared/constants';
import { checkAward, isEmptyAward, type Award, type AwardKind, type TraitMap } from '../../shared/progression';
import type { ChoiceKey } from '../../shared/schema';

export const blankAward = (): Award => ({ xp: 0, traits: {}, reason: '' });
const label = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const signed = (n: number) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const traitText = (t: TraitMap) =>
  Object.entries(t)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k} ${signed(v as number)}`)
    .join(', ') || 'no trait points';

export function GrowthNote() {
  const { lesson, attempt, decisions, awards, recoveryXp: storedRecoveryXp } = useLesson();
  const isFacilitator = useIsFacilitator();
  const [bonusOn, setBonusOn] = useState(false);
  const [bonus, setBonus] = useState<Award>(blankAward);
  const [saving, setSaving] = useState(false);
  if (!lesson || !attempt || attempt.status !== 'completed') return null;
  const replay = attempt.kind === 'replay';
  const p = CONTENT.progression;
  const picks: Picks = Object.fromEntries(decisions.map((d) => [d.decisionKey, d.choiceKey as ChoiceKey]));
  const proposal = proposeLesson(p, lesson, picks);
  const recoveryXp = replay ? 0 : storedRecoveryXp;
  const hasBonus = awards.some((a) => a.kind === 'bonus');
  const problem = bonusOn ? checkAward(p, 'bonus', bonus) || (isEmptyAward(bonus) ? 'Add some XP or trait points for the bonus.' : null) : null;

  return (
    <div className="space-y-3" data-testid="growth-note">
      <div className="rounded-xl border border-[#3fd39a]/40 bg-[#3fd39a]/10 p-3 text-sm text-ink-soft" data-testid="approved-note">
        {replay ? (
          <>
            <b className="text-ink">Practice recorded.</b> A replay adds nothing again: no decision XP, completion bonus, focus traits or ability.
          </>
        ) : (
          <>
            <b className="text-ink">Added to the team's totals:</b> {proposal.xp + recoveryXp} XP ({proposal.decisions.map((d) => d.xp).join(' + ')} + {proposal.completionXp} completion
            {recoveryXp ? ` + ${recoveryXp} back on pace` : ''}), {traitText(proposal.traits)}, ability {proposal.ability}. Only strongest moves earn XP and trait points.
          </>
        )}
        {awards.map((a) => (
          <div key={a.kind} className="mt-1" data-testid={`award-${a.kind}`}>
            {a.kind === 'bonus' ? (replay ? 'Replay bonus' : 'Discussion bonus') : 'Adjustment'}: {signed(a.xp)} XP, {traitText(a.traits)}. <i>“{a.reason}”</i>
          </div>
        ))}
      </div>

      {!isFacilitator && (
        <p className="text-xs text-ink-faint" data-testid="presenter-approval-note">
          Signed in as presenter. The facilitator can add a bonus or fix a decision later, in Admin → History &amp; corrections.
        </p>
      )}
      {isFacilitator && !hasBonus && (
        <>
          <Toggle on={bonusOn} onChange={setBonusOn} testId="toggle-bonus">
            {replay ? 'Add a replay bonus' : 'Add a discussion bonus'}
          </Toggle>
          {bonusOn && <AwardEditor kind="bonus" value={bonus} onChange={setBonus} />}
          {bonusOn && problem && (
            <p className="text-sm text-[#ffb4aa]" role="alert" data-testid="bonus-problem">
              {problem}
            </p>
          )}
          {bonusOn && (
            <HoldButton
              label="Add the bonus"
              onConfirm={async () => {
                if (problem || saving) return;
                setSaving(true);
                try {
                  await useLesson.getState().addBonus(bonus);
                  setBonusOn(false);
                  setBonus(blankAward());
                } catch {
                  /* the error shows in the panel */
                } finally {
                  setSaving(false);
                }
              }}
              className={`w-full rounded-xl bg-[#ffd27a] px-3 py-2.5 text-sm font-semibold text-[#1a1404] ${problem || saving ? 'pointer-events-none opacity-40' : ''}`}
            >
              Hold to add the bonus
            </HoldButton>
          )}
        </>
      )}
      {isFacilitator && (
        <p className="text-xs text-ink-faint">To fix a decision or the totals later: Admin → History &amp; corrections (Void… or Correct this lesson…).</p>
      )}
    </div>
  );
}

function Toggle({ on, onChange, children, testId }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode; testId: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[#ffd27a]" data-testid={testId} />
      {children}
    </label>
  );
}

export function AwardEditor({ kind, value, onChange, idPrefix = kind, placeholder }: { kind: AwardKind; value: Award; onChange: (a: Award) => void; idPrefix?: string; placeholder?: string }) {
  const p = CONTENT.progression;
  const xpMin = kind === 'bonus' ? 0 : -p.adjustmentLimits.xp;
  const xpMax = kind === 'bonus' ? p.bonus.maxXp : p.adjustmentLimits.xp;
  const tMin = kind === 'bonus' ? 0 : -p.adjustmentLimits.traitPerLesson;
  const tMax = kind === 'bonus' ? p.bonus.maxTraitPoints : p.adjustmentLimits.traitPerLesson;
  const setTrait = (t: string, v: number) => onChange({ ...value, traits: { ...value.traits, [t]: Math.max(tMin, Math.min(tMax, v)) } });
  const step = 'h-6 w-6 rounded-md border border-white/15 text-ink hover:bg-white/10 leading-none';

  return (
    <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm" data-testid={`editor-${idPrefix}`}>
      <label className="flex items-center justify-between gap-2 text-ink-soft">
        XP ({xpMin} to {signed(xpMax)})
        <input
          type="number"
          min={xpMin}
          max={xpMax}
          value={value.xp}
          onChange={(e) => onChange({ ...value, xp: Math.round(Number(e.target.value) || 0) })}
          className="focus-ring w-20 rounded-lg border border-white/15 bg-night px-2 py-1 text-right text-ink"
          data-testid={`${idPrefix}-xp`}
        />
      </label>
      <div className="text-ink-soft">{kind === 'bonus' ? `Trait points (up to ${p.bonus.maxTraitPoints} in total)` : `Traits (±${tMax} each)`}</div>
      <div className="grid grid-cols-1 gap-y-1">
        {TRAITS.map((t) => {
          const v = value.traits[t] ?? 0;
          return (
            <div key={t} className="flex items-center justify-between">
              <span className="text-ink-soft">{label(t)}</span>
              <span className="flex items-center gap-1.5">
                <button type="button" className={step} onClick={() => setTrait(t, v - 1)} aria-label={`Less ${t}`}>
                  −
                </button>
                <span className="w-6 text-center tabular-nums text-ink" data-testid={`${idPrefix}-${t}`}>
                  {v}
                </span>
                <button type="button" className={step} onClick={() => setTrait(t, v + 1)} aria-label={`More ${t}`} data-testid={`${idPrefix}-${t}-plus`}>
                  +
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <label className="block text-ink-soft">
        Reason (required, private)
        <input
          type="text"
          value={value.reason}
          maxLength={300}
          onChange={(e) => onChange({ ...value, reason: e.target.value })}
          placeholder={placeholder ?? (kind === 'bonus' ? 'e.g. Strong reasoning in the D2 discussion' : 'e.g. XP owed after a lost connection')}
          className="focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-2 py-1.5 text-ink"
          data-testid={`${kind}-reason`}
        />
      </label>
    </div>
  );
}
