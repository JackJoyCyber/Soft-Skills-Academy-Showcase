// Admin → Organization & Academy: the organization's settings record (name, industry), its departments
// (each one a school; add, rename, remove one nothing uses) and a read-only view of the catalog of schools,
// courses, tracks and modules. Changes wait until no session runs (the server checks too).
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { Button } from '../components/Dialog';
import { HoldButton } from '../components/HoldButton';
import { useStore } from '../store';
import { moduleCountLabel, modulesForTrack, schoolAudience, TRACK_LABEL } from '../../shared/academy';
import type { AcademySchool, AppState, Department } from '../../shared/types';
import { SIGNATURE_ICONS, type SignatureIcon } from '../../shared/constants';
import { SignatureBadge } from '../components/SignatureBadge';
import { SIGNATURE_LABEL, SignatureGlyph } from '../components/SignatureGlyph';

const input = 'focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-3 py-2 text-ink disabled:opacity-50';

function Message({ text, ok }: { text: string | null; ok: boolean }) {
  if (!text) return null;
  return (
    <p className={`text-sm ${ok ? 'text-[#3fd39a]' : 'text-[#ffb4aa]'}`} role={ok ? 'status' : 'alert'}>
      {text}
    </p>
  );
}

/** Sends one change; returns the new state, or an error message. */
async function change(method: 'PUT' | 'POST', path: string, body: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    useStore.getState().setState(await api<AppState>(method, path, body));
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof ApiError ? e.message : 'Not saved. Check the connection.' };
  }
}

export function OrganizationPanel({ disabled }: { disabled: boolean }) {
  return (
    <div className="grid max-w-[1200px] grid-cols-1 items-start gap-5 xl:grid-cols-2" data-testid="organization-panel">
      <div className="space-y-5">
        <OrganizationSettings disabled={disabled} />
        <Departments disabled={disabled} />
      </div>
      <Catalog disabled={disabled} />
    </div>
  );
}

function OrganizationSettings({ disabled }: { disabled: boolean }) {
  const org = useStore((s) => s.state!.academy.organization);
  const [name, setName] = useState(org.name);
  const [industry, setIndustry] = useState(org.industry);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    setName(org.name);
    setIndustry(org.industry);
  }, [org.name, org.industry]);
  const dirty = name.trim() !== org.name || industry.trim() !== org.industry;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = await change('PUT', '/api/organization', { name, industry });
    setMsg(r.ok ? { text: 'Saved.', ok: true } : { text: r.message, ok: false });
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="org-settings">
      <h2 className="text-lg font-bold text-ink">Organization</h2>
      <p className="mt-1 text-sm text-ink-soft">
        One record for the whole app. The name shows on the Academy screen. {disabled ? 'It can be changed between sessions.' : ''}
      </p>
      <form onSubmit={save}>
        <fieldset disabled={disabled} className="mt-3 space-y-3">
          <label className="block text-sm text-ink-soft">
            Name
            <input className={input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} data-testid="org-name" />
          </label>
          <label className="block text-sm text-ink-soft">
            Industry
            <input className={input} maxLength={80} value={industry} onChange={(e) => setIndustry(e.target.value)} data-testid="org-industry" />
          </label>
          <div className="flex items-center justify-between">
            <Message text={msg?.text ?? null} ok={!!msg?.ok} />
            <Button type="submit" variant="primary" disabled={!dirty || !name.trim()} data-testid="org-save">
              Save
            </Button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

function Departments({ disabled }: { disabled: boolean }) {
  const state = useStore((s) => s.state)!;
  const { departments } = state.academy;
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const teamsIn = (id: string) => [...state.teams, ...state.archivedTeams].filter((t) => t.departmentId === id);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await change('POST', '/api/departments', { name });
    if (r.ok) setName('');
    setMsg(r.ok ? { text: `Added ${name.trim()}, with its own school.`, ok: true } : { text: r.message, ok: false });
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="departments">
      <h2 className="text-lg font-bold text-ink">Departments</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Each department is a school in the Academy; every team also gets the Organization-wide school. A team's home department is set in Teams → Team details.
      </p>
      <ul className="mt-3 space-y-2">
        {departments.map((d) => (
          <DepartmentRow key={d.id} department={d} teams={teamsIn(d.id).map((t) => t.teamName)} only={departments.length === 1} disabled={disabled} onMessage={setMsg} />
        ))}
      </ul>
      <form onSubmit={add} className="mt-4">
        <fieldset disabled={disabled} className="flex items-end gap-2">
          <label className="flex-1 text-sm text-ink-soft">
            New department
            <input className={input} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: Customer Service" data-testid="department-new" />
          </label>
          <Button type="submit" variant="secondary" disabled={!name.trim()} data-testid="department-add">
            Add
          </Button>
        </fieldset>
      </form>
      <div className="mt-2">
        <Message text={msg?.text ?? null} ok={!!msg?.ok} />
      </div>
    </section>
  );
}

function DepartmentRow({ department, teams, only, disabled, onMessage }: { department: Department; teams: string[]; only: boolean; disabled: boolean; onMessage: (m: { text: string; ok: boolean }) => void }) {
  const [name, setName] = useState(department.name);
  useEffect(() => setName(department.name), [department.name]);
  const rename = async () => {
    const r = await change('PUT', `/api/departments/${department.id}`, { name });
    onMessage(r.ok ? { text: 'Renamed, with its school.', ok: true } : { text: r.message, ok: false });
  };
  const remove = async () => {
    const r = await change('POST', `/api/departments/${department.id}/remove`, {});
    onMessage(r.ok ? { text: `Removed ${department.name} and its school.`, ok: true } : { text: r.message, ok: false });
  };
  const why = only ? 'The organization needs at least one department.' : teams.length ? `Home department of ${teams.join(', ')}.` : null;
  return (
    <li className="rounded-xl border border-white/10 p-3" data-testid="department" data-department-id={department.id}>
      <fieldset disabled={disabled} className="flex items-center gap-2">
        <input className={`${input} mt-0 flex-1`} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} aria-label={`Name of ${department.name}`} data-testid="department-name" />
        <Button variant="ghost" onClick={() => void rename()} disabled={!name.trim() || name.trim() === department.name} data-testid="department-rename">
          Rename
        </Button>
        {!why && (
          <HoldButton label={`Remove ${department.name}`} onConfirm={() => void remove()} disabled={disabled} testId="department-remove" className="rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-white/10">
            Hold to remove
          </HoldButton>
        )}
      </fieldset>
      {why && <p className="mt-1 text-xs text-ink-faint">{why}</p>}
    </li>
  );
}

/** The catalog as data: schools, courses, tracks, modules (read only), and each school's falling-behind setting. */
function Catalog({ disabled }: { disabled: boolean }) {
  const academy = useStore((s) => s.state!.academy);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const setBehind = async (id: string, title: string, on: boolean) => {
    const r = await change('PUT', `/api/schools/${id}`, { behindLook: on });
    setMessage(r.ok ? { text: `${title}: falling-behind look ${on ? 'on' : 'off'}.`, ok: true } : { text: r.message, ok: false });
  };
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="catalog">
      <h2 className="text-lg font-bold text-ink">Academy catalog</h2>
      <p className="mt-1 text-sm text-ink-soft">Schools, courses, tracks and modules. Soft Skills holds every lesson played so far; its office opens from the Academy screen.</p>
      <p className="mt-1 text-sm text-ink-soft">
        <b className="text-ink">Falling-behind look</b>, per school: on, the team's character looks behind after a missed answer in that school's courses until a streak wins it back. Off, it always shows the stage it earned.
      </p>
      <p className="mt-1 text-sm text-ink-soft">
        <b className="text-ink">Signature item</b>, per school: a team that completes every open course in a school wears its patch on the sleeve. Name it and choose its emblem.
      </p>
      {message && <Message text={message.text} ok={message.ok} />}
      <div className="mt-3 space-y-4">
        {academy.schools.map((school) => (
          <div key={school.id} data-testid="catalog-school" data-school-id={school.id}>
            <div className="flex items-baseline justify-between">
              <h3 className="font-bold text-ink">{school.title}</h3>
              <span className="text-xs text-ink-faint">{schoolAudience(academy, school)}</span>
            </div>
            <label className="mt-1 flex items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={school.behindLook}
                disabled={disabled}
                onChange={(e) => void setBehind(school.id, school.title, e.target.checked)}
                data-testid={`behind-look-${school.id}`}
              />
              Falling-behind look
            </label>
            <SignatureEditor school={school} disabled={disabled} onMessage={setMessage} />
            {school.courses.length === 0 && <p className="mt-1 text-sm text-ink-faint">No courses yet.</p>}
            <ul className="mt-1 space-y-2">
              {school.courses.map((c) => (
                <li key={c.id} className="rounded-xl border border-white/10 p-3 text-sm" data-testid="catalog-course">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">{c.title}</span>
                    <span className="text-xs text-ink-faint">{c.status === 'open' ? 'Open' : 'Coming soon'} · {moduleCountLabel(c)}</span>
                  </div>
                  <div className="mt-1 text-ink-soft">
                    {c.tracks.map((t) => `${TRACK_LABEL[t.kind]} track (${modulesForTrack(c, t.kind).length})`).join(' · ')}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** A school's signature item (Academy Stage 3): its name and emblem, saved together. */
function SignatureEditor({ school, disabled, onMessage }: { school: AcademySchool; disabled: boolean; onMessage: (m: { text: string; ok: boolean }) => void }) {
  const [name, setName] = useState(school.signatureName);
  const [icon, setIcon] = useState<SignatureIcon>(school.signatureIcon);
  useEffect(() => {
    setName(school.signatureName);
    setIcon(school.signatureIcon);
  }, [school.signatureName, school.signatureIcon]);
  const dirty = name.trim() !== school.signatureName || icon !== school.signatureIcon;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = await change('PUT', `/api/schools/${school.id}`, { signatureName: name.trim(), signatureIcon: icon });
    onMessage(r.ok ? { text: `${school.title}: signature item saved.`, ok: true } : { text: r.message, ok: false });
  };
  return (
    <form onSubmit={save} className="mt-2 rounded-xl border border-white/10 p-3" data-testid={`signature-${school.id}`}>
      <fieldset disabled={disabled} className="flex flex-wrap items-end gap-3">
        <SignatureBadge icon={icon} size={36} />
        <label className="block min-w-[180px] flex-1 text-sm text-ink-soft">
          Signature item
          <input className={input} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} data-testid={`signature-name-${school.id}`} />
        </label>
        <div role="radiogroup" aria-label={`Emblem for ${school.title}`} className="flex gap-1">
          {SIGNATURE_ICONS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={icon === k}
              aria-label={SIGNATURE_LABEL[k]}
              title={SIGNATURE_LABEL[k]}
              onClick={() => setIcon(k)}
              className={`focus-ring rounded-lg border p-1 ${icon === k ? 'border-[#f1cf6b] bg-white/10' : 'border-white/10 hover:bg-white/5'}`}
              data-testid={`signature-icon-${school.id}-${k}`}
            >
              <SignatureGlyph icon={k} color={icon === k ? '#f1cf6b' : '#c3cada'} size={24} />
            </button>
          ))}
        </div>
        <Button type="submit" variant="primary" disabled={!dirty || !name.trim()} data-testid={`signature-save-${school.id}`}>
          Save
        </Button>
      </fieldset>
    </form>
  );
}
