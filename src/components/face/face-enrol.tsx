'use client';
import { useActionState, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, ScanFace, ShieldCheck, Trash2 } from 'lucide-react';
import { withdrawFaceAction } from '@/server/actions/profile';
import { Status } from '../forms';
import { FaceScanner } from './face-scanner';

export function FaceConsentNotice() {
  return (
    <div className="grid gap-2 rounded-2xl border border-line bg-surface-2 p-4 text-sm">
      <strong className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-brand" /> Before you enrol
      </strong>
      <ul className="ml-4 list-disc space-y-1 text-muted">
        <li>
          <b className="text-ink">What is stored:</b> 3 to 5 face templates (one per angle), each a list of
          numbers worked out on this device. No photo is sent or kept.
        </li>
        <li>
          <b className="text-ink">Why:</b> only to confirm it is you when you use Smart Punch.
        </li>
        <li>
          <b className="text-ink">Protection:</b> encrypted in the database, never exported (not even to the
          Google Sheets backup).
        </li>
        <li>
          <b className="text-ink">Retention:</b> kept while you use Face ID; deleted when you withdraw consent
          or leave.
        </li>
        <li>
          <b className="text-ink">Your choice:</b> optional. Without Face ID you can use the office code, or
          punch with your manager’s approval.
        </li>
      </ul>
    </div>
  );
}

type Phase = 'idle' | 'consent' | 'scan' | 'saving' | 'test';

export function FaceEnrol({ consentVersion, enrolled }: { consentVersion: string; enrolled: boolean }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [withdrawState, withdraw] = useActionState(withdrawFaceAction, null);

  async function save(samples: number[][]) {
    setPhase('saving');
    const res = await fetch('/api/face/enrol', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ samples, consentVersion }),
    });
    const j = (await res.json()) as { error?: string };
    setPhase('idle');
    if (!res.ok) return setMsg({ ok: false, text: j.error ?? 'Could not save. Please try again.' });
    setMsg({ ok: true, text: 'Face ID is ready. Use “Test my Face ID” to check it.' });
    router.refresh();
  }

  async function test(descriptor: number[]) {
    setPhase('idle');
    const res = await fetch('/api/face/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ descriptor }),
    });
    const j = (await res.json()) as { error?: string; similarity?: number; threshold?: number };
    if (!res.ok) return setMsg({ ok: false, text: j.error ?? 'That did not match.' });
    setMsg({
      ok: true,
      text: `It’s you. Match score ${Math.round((j.similarity ?? 0) * 100)}% (needs ${Math.round((j.threshold ?? 0) * 100)}%).`,
    });
  }

  if (phase === 'scan')
    return (
      <FaceScanner
        mode="enrol"
        onDone={(r) => 'samples' in r && save(r.samples)}
        onCancel={() => setPhase('idle')}
      />
    );
  if (phase === 'test')
    return (
      <FaceScanner
        mode="punch"
        onDone={(r) => 'descriptor' in r && test(r.descriptor)}
        onCancel={() => setPhase('idle')}
      />
    );

  return (
    <div className="grid gap-3">
      {phase === 'consent' ? (
        <>
          <FaceConsentNotice />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read
            this and agree to Face ID enrolment.
          </label>
          <div className="flex gap-2">
            <button className="btn" type="button" disabled={!agree} onClick={() => setPhase('scan')}>
              <ScanFace className="size-4" /> Start
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => setPhase('idle')}>
              Cancel
            </button>
          </div>
          <p className="text-xs text-muted">
            Tip: face a window or a light, take off sunglasses or a mask, and keep only your face in view. It
            captures automatically.
          </p>
        </>
      ) : (
        <>
          {!enrolled ? (
            <p className="text-sm text-muted">
              Set up once (about 15 seconds, five angles), then use Smart Punch from the Punch page.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              className="btn"
              type="button"
              onClick={() => setPhase('consent')}
              disabled={phase === 'saving'}
            >
              <ScanFace className="size-4" />{' '}
              {phase === 'saving' ? 'Saving…' : enrolled ? 'Re-enrol' : 'Enrol my face'}
            </button>
            {enrolled ? (
              <>
                <button className="btn btn-ghost" type="button" onClick={() => setPhase('test')}>
                  <CheckCircle2 className="size-4" /> Test my Face ID
                </button>
                <form
                  action={withdraw}
                  onSubmit={(e) => {
                    if (!confirm('Withdraw consent and delete your face template?')) e.preventDefault();
                  }}
                >
                  <button className="btn btn-danger" type="submit">
                    <Trash2 className="size-4" /> Withdraw consent
                  </button>
                </form>
              </>
            ) : null}
          </div>
        </>
      )}
      {msg ? (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={`anim-rise text-sm ${msg.ok ? 'text-good' : 'text-bad'}`}
        >
          {msg.text}
        </p>
      ) : null}
      <Status state={withdrawState} />
    </div>
  );
}
