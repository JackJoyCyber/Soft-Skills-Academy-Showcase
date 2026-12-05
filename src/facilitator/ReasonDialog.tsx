// A confirmation that needs a short reason (void a decision, abandon a lesson, open a week early).
// The reason is stored with the change and shown in the history; it never appears on stage.
import { useState } from 'react';
import { ApiError } from '../api/client';
import { Button, Dialog } from '../components/Dialog';
import { REASON_MAX, REASON_MIN } from '../../shared/progression';

export function ReasonDialog({
  title,
  body,
  confirmLabel,
  placeholder,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  placeholder?: string;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = reason.trim().length >= REASON_MIN;

  const confirm = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That change could not be saved. Check the connection.');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={title}
      onCancel={onClose}
      actions={
        <>
          <Button onClick={onClose} data-default data-testid="reason-cancel">
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void confirm()} disabled={!ok || busy} data-testid="reason-confirm">
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm">{body}</p>
      <label className="mt-4 block text-sm font-semibold text-ink">
        Reason (kept in the history, never shown on stage)
        <input
          type="text"
          value={reason}
          maxLength={REASON_MAX}
          placeholder={placeholder}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void confirm();
          }}
          className="focus-ring mt-1.5 w-full rounded-lg border border-white/15 bg-night px-3 py-2 font-normal text-ink"
          data-testid="reason-input"
        />
      </label>
      {error && (
        <p className="mt-3 text-sm text-[#ffb4aa]" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
