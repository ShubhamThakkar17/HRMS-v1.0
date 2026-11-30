'use server';
import { requireUserOrThrow } from '../current-user';
import { act, type ActionState } from '../action';
import { withdrawFace } from '../services/face';
import { setTrackingConsent } from '../services/tracking';

export async function withdrawFaceAction(_: ActionState) {
  return act(async () => {
    await withdrawFace(await requireUserOrThrow());
    return 'Consent withdrawn and your face template deleted.';
  });
}

export async function trackingConsentAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const give = fd.get('give') === 'yes';
    await setTrackingConsent(await requireUserOrThrow(), give);
    return give
      ? 'Thanks. Location is shared only while you are punched in.'
      : 'Live location sharing turned off.';
  });
}
