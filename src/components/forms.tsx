'use client';
// Client form helpers around server actions.
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useFormStatus } from 'react-dom';
import type { ActionState } from '@/server/action';

export type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * onSubmit handler that keeps what the person typed when the server refuses it (QA-05).
 *
 * React 19 clears every field of a <form action={fn}> after the action runs, even when the server sent
 * back an error, so a refused leave request lost its type, dates and reason. Submitting through a
 * transition instead keeps the values (useFormStatus still shows the pending state). Keep the
 * `action` prop on the form as well: it is what a submit before hydration uses.
 * Forms that should clear after a success reset themselves (see ActionForm's `reset`).
 */
export function keepValuesOnSubmit(
  dispatch: (fd: FormData) => void,
  opts: { confirm?: string; onStart?: () => void } = {},
) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (opts.confirm && !window.confirm(opts.confirm)) return;
    const form = e.currentTarget;
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    let fd: FormData;
    try {
      fd = new FormData(form, submitter);
    } catch {
      fd = new FormData(form); // browsers without the submitter argument
    }
    opts.onStart?.();
    startTransition(() => dispatch(fd));
  };
}

export function Submit({
  children,
  className = 'btn',
  pendingText,
}: {
  children: ReactNode;
  className?: string;
  pendingText?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending ? (pendingText ?? 'Saving…') : children}
    </button>
  );
}

export function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p role={state.ok ? 'status' : 'alert'} className={`m-0 text-sm ${state.ok ? 'text-good' : 'text-bad'}`}>
      {state.message}
    </p>
  );
}

export function ActionForm({
  action,
  children,
  className = 'grid gap-3.5',
  reset = true,
  confirm,
  onDone,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  reset?: boolean;
  confirm?: string;
  onDone?: (s: ActionState) => void;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  // An old server message is hidden as soon as the person tries again, including when the browser
  // itself stops the new attempt (an empty required field), so two errors never show at once.
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);
  const hide = () => setHiddenAt(state?.at ?? null);
  useEffect(() => {
    if (state?.ok && reset) ref.current?.reset();
    if (state) onDone?.(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      onSubmit={keepValuesOnSubmit(formAction, { confirm, onStart: hide })}
      onInvalidCapture={hide}
    >
      {children}
      <Status state={state && state.at !== hiddenAt ? state : null} />
    </form>
  );
}

/** A one-button form (approve, cancel, deactivate…). */
export function ActionButton({
  action,
  fields,
  label,
  className = 'btn btn-sm',
  confirm,
}: {
  action: Action;
  fields: Record<string, string>;
  label: ReactNode;
  className?: string;
  confirm?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form
      action={formAction}
      className="inline-flex flex-col items-start gap-1"
      onSubmit={keepValuesOnSubmit(formAction, { confirm })}
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Submit className={className} pendingText="…">
        {label}
      </Submit>
      {state && !state.ok ? <Status state={state} /> : null}
    </form>
  );
}

/** Approve, or reject with a required reason. */
export function DecideButtons({ action, kind, id }: { action: Action; kind: string; id: string }) {
  const [rejecting, setRejecting] = useState(false);
  const [state, formAction] = useActionState(action, null);
  const decision = useRef<HTMLInputElement>(null);
  const set = (v: string) => () => {
    if (decision.current) decision.current.value = v;
  };
  return (
    <form action={formAction} onSubmit={keepValuesOnSubmit(formAction)} className="grid min-w-52 gap-1.5">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" defaultValue="approve" ref={decision} />
      {rejecting ? (
        <>
          <label className="field">
            Reason for rejecting
            <input name="comment" required minLength={3} autoFocus />
          </label>
          <div className="flex gap-2">
            <button className="btn btn-sm btn-danger" type="submit" onClick={set('reject')}>
              Reject
            </button>
            <button className="btn btn-sm btn-ghost" type="button" onClick={() => setRejecting(false)}>
              Back
            </button>
          </div>
        </>
      ) : (
        <div className="flex gap-2">
          <button className="btn btn-sm" type="submit" onClick={set('approve')}>
            Approve
          </button>
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => setRejecting(true)}>
            Reject
          </button>
        </div>
      )}
      <Status state={state} />
    </form>
  );
}
