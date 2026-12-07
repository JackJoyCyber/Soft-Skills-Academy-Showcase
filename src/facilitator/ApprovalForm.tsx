// Facilitator Mode, on the lesson summary: approve the proposed growth as it is, or with a
// discussion bonus (0–15 XP, up to 2 trait points) and/or an adjustment (±30 XP, ±3 per trait).
// Both need a reason, which stays in the history and is never shown on stage.
import { useState } from 'react';
import { HoldButton } from '../components/HoldButton';
import { CONTENT } from '../lib/content';
import { useLesson } from '../lesson/store';
import { useIsFacilitator } from '../store';
import { proposeLesson, type Picks } from '../../shared/lessons';
import { TRAITS } from '../../shared/constants';
import { addTraits, checkAward, isEmptyAward, type Award, type AwardKind, type TraitMap } from '../../shared/progression';
import type { ChoiceKey } from '../../shared/schema';

export const blankAward = (): Award => ({ xp: 0, traits: {}, reason: '' });
const label = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const signed = (n: number) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const traitText = (t: TraitMap) =>
  Object.entries(t)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k} ${signed(v as number)}`)
    .join(', ') || 'no trait points';

export function ApprovalForm() {
  const { lesson, attempt, decisions, awards, recoveryXp: pendingRecoveryXp } = useLesson();
  const isFacilitator = useIsFacilitator();
  const [bonusOn, setBonusOn] = useState(false);
  const [adjustOn, setAdjustOn] = useState(false);
  const [bonus, setBonus] = useState<Award>(blankAward);
  const [adjustment, setAdjustment] = useState<Award>(blankAward);
  if (!lesson || !attempt || attempt.status !== 'completed') return null;
  const replay = attempt.kind === 'replay';
  const p = CONTENT.progression;
  const picks: Picks = Object.fromEntries(decisions.map((d) => [d.decisionKey, d.choiceKey as ChoiceKey]));
  const proposal = proposeLesson(p, lesson, picks);
  const recoveryXp = replay ? 0 : pendingRecoveryXp;

  if (attempt.approvedAt) {
    return (
      <div className="rounded-xl border border-[#3fd39a]/40 bg-[#3fd39a]/10 p-3 text-sm text-ink-soft" data-testid="approved-note">
        <b className="text-ink">Approved.</b> {replay ? 'Practice recorded in the history.' : `${proposal.xp} XP from the lesson is now in the team's totals.`}
        {awards.map((a) => (
          <div key={a.kind} className="mt-1">
            {a.kind === 'bonus' ? 'Bonus' : 'Adjustment'}: {signed(a.xp)} XP, {traitText(a.traits)}. <i>“{a.reason}”</i>
          </div>
        ))}
      </div>
    );
  }

  const b = bonusOn && !isEmptyAward(bonus) ? bonus : null;
  const a = !replay && adjustOn && !isEmptyAward(adjustment) ? adjustment : null;
  const problem = (bonusOn && checkAward(p, 'bonus', bonus)) || (!replay && adjustOn && checkAward(p, 'adjustment', adjustment)) || null;
  const baseXp = replay ? 0 : proposal.xp + recoveryXp;
  const total = baseXp + (b?.xp ?? 0) + (a?.xp ?? 0);
  const traits = addTraits(addTraits(replay ? {} : proposal.traits, b?.traits ?? {}), a?.traits ?? {});

  return (
    <div className="space-y-3" data-testid="approval-form">
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-ink-soft">
        {replay ? (
          <>
            <b className="text-ink">Replay (practice).</b> Nothing is awarded again: no decision XP, completion bonus, focus traits or ability. You may add a replay bonus.
          </>
        ) : (
          <>
            <b className="text-ink">Proposed:</b> {proposal.xp + recoveryXp} XP ({proposal.decisions.map((d) => d.xp).join(' + ')} + {proposal.completionXp} completion{recoveryXp ? ` + ${recoveryXp} back on pace` : ''}), {traitText(proposal.traits)}, ability {proposal.ability}. Only strongest moves earn XP and trait points.
          </>
        )}
      </div>

      {!isFacilitator && (
        <p className="text-xs text-ink-faint" data-testid="presenter-approval-note">
          Signed in as presenter: approve as proposed, or leave it for the facilitator to add a bonus or an adjustment.
        </p>
      )}
      {isFacilitator && (
      <Toggle on={bonusOn} onChange={setBonusOn} testId="toggle-bonus">
        {replay ? 'Add a replay bonus' : 'Add a discussion bonus'}
      </Toggle>
      )}
      {isFacilitator && bonusOn && <AwardEditor kind="bonus" value={bonus} onChange={setBonus} />}
      {isFacilitator && !replay && (
        <Toggle on={adjustOn} onChange={setAdjustOn} testId="toggle-adjustment">
          Adjust (correction)
        </Toggle>
      )}
      {isFacilitator && !replay && adjustOn && <AwardEditor kind="adjustment" value={adjustment} onChange={setAdjustment} />}

      <div className="text-sm">
        <div className="text-ink-soft">To approve</div>
        <div className="font-bold text-ink" data-testid="approve-total">
          {signed(total)} XP · {traitText(traits)}
        </div>
      </div>
      {problem && (
        <p className="text-sm text-[#ffb4aa]" role="alert" data-testid="approval-problem">
          {problem}
        </p>
      )}
      <HoldButton
        label="Approve"
        onConfirm={() => {
          if (!problem) useLesson.getState().approve(b, a);
        }}
        className={`w-full rounded-xl bg-[#ffd27a] px-3 py-2.5 text-sm font-semibold text-[#1a1404] ${problem ? 'pointer-events-none opacity-40' : ''}`}
      >
        {b || a ? 'Hold to approve with changes' : 'Hold to approve as proposed'}
      </HoldButton>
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

export function AwardEditor({ kind, value, onChange, idPrefix = kind }: { kind: AwardKind; value: Award; onChange: (a: Award) => void; idPrefix?: string }) {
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
          placeholder={kind === 'bonus' ? 'e.g. Strong reasoning in the D2 discussion' : 'e.g. D1 was locked in by mistake'}
          className="focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-2 py-1.5 text-ink"
          data-testid={`${kind}-reason`}
        />
      </label>
    </div>
  );
}
