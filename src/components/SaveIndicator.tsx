import { useEffect, useState } from 'react';
import { subscribeSaveStatus, type SaveStatus } from '../api/queue';

export function useSaveStatus() {
  const [s, setS] = useState<{ status: SaveStatus; pending: number; lastError: string | null }>({ status: 'saved', pending: 0, lastError: null });
  useEffect(() => {
    const off = subscribeSaveStatus(setS);
    return () => {
      off();
    };
  }, []);
  return s;
}

const LABEL: Record<SaveStatus, string> = { saved: 'Saved', saving: 'Saving…', offline: 'Offline', error: 'Not saved' };
const DOT: Record<SaveStatus, string> = { saved: '#3fcf8e', saving: '#ffd27a', offline: '#f08a5d', error: '#e86a5c' };

export function SaveIndicator({ compact = false }: { compact?: boolean }) {
  const { status, pending, lastError } = useSaveStatus();
  const text = status === 'offline' && pending ? `Offline · ${pending} pending` : LABEL[status];
  return (
    <span
      className="inline-flex items-center gap-2 text-sm text-ink-soft"
      title={lastError ?? text}
      data-testid="save-indicator"
      data-status={status}
    >
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: DOT[status] }} />
      {!compact && <span>{text}</span>}
    </span>
  );
}
