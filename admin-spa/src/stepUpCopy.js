// Plain words for a step-up (OTP) the server did not accept, so staff never read a raw code.

// Why entitlements did not accept a typed code (`verified: false`). Same words as the customer
// app's code box (frontend/src/components/OtpChallengeModal.jsx).
const OTP_FAILURE_COPY = {
  wrong_code: 'Incorrect code. Please try again.',
  expired: 'This code has expired. Please request a new one.',
  locked: 'Too many failed attempts. Please try again later.',
  not_found: 'This code is no longer valid. Please close and try the action again.',
  consumed: 'This code was already used. Please request a new one.',
}

export function otpFailureCopy(reason) {
  return OTP_FAILURE_COPY[reason] ?? `Code rejected: ${reason ?? 'invalid'}`
}

// admin-api refused the approval token on the action itself (403).
const STEP_UP_REFUSED_CODES = new Set(['step_up_invalid', 'step_up_required'])
export const STEP_UP_REFUSED_COPY = 'That code was not accepted, so nothing changed.'

export function actionErrorCopy(err) {
  return STEP_UP_REFUSED_CODES.has(err.body?.code) ? STEP_UP_REFUSED_COPY : err.message
}
