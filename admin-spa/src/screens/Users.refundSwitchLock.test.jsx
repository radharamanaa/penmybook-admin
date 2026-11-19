import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

// Release review 19 Nov: the manage panel is keyed by account, so opening another account while a payout's outcome
// is unknown would drop the retry that must resend the same approval. Other accounts stay closed until it settles.
const otpStart = vi.fn()
const otpVerify = vi.fn()
const refund = vi.fn()

vi.mock('../api.js', () => ({
  api: {
    searchUsers: async () => [
      { userId: 'u1', email: 'a@b.co', accountStatus: 'ACTIVE' },
      { userId: 'u2', email: 'c@d.co', accountStatus: 'ACTIVE' },
    ],
    otpStart: (...a) => otpStart(...a),
    otpVerify: (...a) => otpVerify(...a),
    refund: (...a) => refund(...a),
    accountState: async () => ({ accountStatus: 'ACTIVE', walletFrozen: false, unrecoveredCents: 0 }),
  },
}))

import Users, { REFUND_SWITCH_LOCKED_COPY } from './Users.jsx'

const PAYMENT_ID = '11111111-1111-4111-8111-111111111111'
const REQUEST_ID = '22222222-2222-4222-8222-222222222222'
const timedOut = () => Object.assign(new Error('request failed'), { status: 504, body: { code: 'REFUND_OUTCOME_UNKNOWN' } })

let user

async function payOutWithUnknownOutcome() {
  render(
    <MemoryRouter initialEntries={[
      `/users?refundRequestId=${REQUEST_ID}&ownerType=USER&ownerId=u1&ownerEmail=a@b.co`
        + `&paymentId=${PAYMENT_ID}&amountCents=874`,
    ]}>
      <Users />
    </MemoryRouter>,
  )
  await user.click(screen.getByRole('button', { name: /start otp refund/i }))
  await user.type(screen.getByLabelText(/otp code/i), '123456')
  await user.click(screen.getByRole('button', { name: /verify & execute/i }))
  await screen.findByRole('button', { name: /retry/i })
  await user.click(screen.getByRole('button', { name: /^search$/i }))
}

function manageButtonFor(email) {
  const row = screen.getByRole('cell', { name: email }).closest('tr')
  return within(row).getByRole('button', { name: /manage/i })
}

describe('Users: another account stays closed while a payout may still land', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    otpStart.mockReset().mockResolvedValue({ challengeId: 'ch-1' })
    otpVerify.mockReset().mockResolvedValue({ verified: true, stepUpToken: 'tok' })
    refund.mockReset().mockRejectedValueOnce(timedOut())
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('disables Manage on other accounts and says why, while the retry is offered', async () => {
    await payOutWithUnknownOutcome()

    expect(await screen.findByText('c@d.co')).toBeInTheDocument()
    expect(manageButtonFor('c@d.co')).toBeDisabled()
    expect(manageButtonFor('a@b.co')).toBeEnabled()
    expect(screen.getByText(REFUND_SWITCH_LOCKED_COPY)).toBeInTheDocument()
  })

  it('opens other accounts again once the approval window has passed', async () => {
    await payOutWithUnknownOutcome()
    expect(await screen.findByText('c@d.co')).toBeInTheDocument()

    await act(async () => { vi.advanceTimersByTime(6 * 60 * 1000) })

    expect(manageButtonFor('c@d.co')).toBeEnabled()
    expect(screen.queryByText(REFUND_SWITCH_LOCKED_COPY)).toBeNull()
  })
})
