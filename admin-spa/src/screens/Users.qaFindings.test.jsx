import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

// QA findings on the Users & money screen, 19 Nov 2026 (ADM-3, ADM-4, ADM-6, ADM-9).

const otpStart = vi.hoisted(() => vi.fn())
const otpVerify = vi.hoisted(() => vi.fn())
const searchUsers = vi.hoisted(() => vi.fn())
const accountState = vi.hoisted(() => vi.fn())
const unsuspend = vi.hoisted(() => vi.fn())
const unfreezeWallet = vi.hoisted(() => vi.fn())
const walletTopUp = vi.hoisted(() => vi.fn())
const grantCredits = vi.hoisted(() => vi.fn())

vi.mock('../api.js', () => ({
  api: {
    searchUsers: (...a) => searchUsers(...a),
    otpStart: (...a) => otpStart(...a),
    otpVerify: (...a) => otpVerify(...a),
    accountState: (...a) => accountState(...a),
    unsuspend: (...a) => unsuspend(...a),
    unfreezeWallet: (...a) => unfreezeWallet(...a),
    walletTopUp: (...a) => walletTopUp(...a),
    grantCredits: (...a) => grantCredits(...a),
  },
}))

import Users from './Users.jsx'

const HELD = {
  accountStatus: 'SUSPENDED_FOR_REVIEW',
  suspensionKind: 'DISPUTE',
  walletExists: true,
  balanceCents: 0,
  walletFrozen: true,
  walletFrozenReason: 'dispute:du_1',
  unrecoveredCents: 0,
  walletDegraded: false,
  paymentHoldKind: 'DISPUTE',
  contentStrikes: 0,
}

const USER_A = { userId: 'ua', email: 'a@x.co', accountStatus: 'SUSPENDED_FOR_REVIEW' }
const USER_B = { userId: 'ub', email: 'b@x.co', accountStatus: 'SUSPENDED_FOR_REVIEW' }

async function searchAndManage(email) {
  render(
    <MemoryRouter>
      <Users />
    </MemoryRouter>,
  )
  await userEvent.type(screen.getByLabelText(/email contains/i), '@x')
  await userEvent.click(screen.getByRole('button', { name: /^search$/i }))
  await manageRow(email)
}

async function manageRow(email) {
  const row = (await screen.findByText(email, { selector: 'td' })).closest('tr')
  await userEvent.click(within(row).getByRole('button', { name: /manage/i }))
}

function panel() {
  return screen.getByRole('heading', { name: /^Manage/ }).closest('.panel')
}

describe('Users & money — QA findings 19 Nov', () => {
  beforeEach(() => {
    for (const fn of [otpStart, otpVerify, searchUsers, accountState, unsuspend, unfreezeWallet,
      walletTopUp, grantCredits]) {
      fn.mockReset()
    }
    searchUsers.mockResolvedValue([USER_A, USER_B])
    accountState.mockImplementation(async (userId) => ({ ...HELD, userId }))
    otpStart.mockResolvedValue({ challengeId: 'ch-1' })
    otpVerify.mockResolvedValue({ verified: true, stepUpToken: 'tok' })
    unfreezeWallet.mockResolvedValue({ userId: 'ua', lifted: true })
    walletTopUp.mockResolvedValue({})
  })

  it('ADM-4: opening another account starts with every manage input empty', async () => {
    await searchAndManage('a@x.co')
    const [topUp, grant] = within(panel()).getAllByRole('spinbutton')
    await userEvent.type(topUp, '100')
    await userEvent.type(grant, '100')
    await userEvent.type(await screen.findByLabelText(/why are you lifting the hold/i), 'dispute won in Stripe')
    await userEvent.type(screen.getByLabelText(/why are you suspending/i), 'abuse report 1')
    await userEvent.type(screen.getByLabelText(/refund — payment id/i), 'pay_1')
    await userEvent.type(screen.getByLabelText(/refund amount/i), '50')
    await userEvent.type(screen.getByLabelText(/refund request id/i), 'rr_1')
    await userEvent.type(screen.getByLabelText(/restore after stripe reversed/i), 're_123456789')
    await userEvent.click(screen.getByLabelText(/also freeze this account/i))
    await userEvent.click(screen.getByLabelText(/reset content strikes/i))
    await userEvent.click(screen.getByRole('button', { name: /start otp top-up/i }))
    expect(screen.getByLabelText(/otp code/i)).toBeInTheDocument()

    await manageRow('b@x.co')

    expect(await screen.findByRole('heading', { name: /Manage b@x\.co/ })).toBeInTheDocument()
    await screen.findByLabelText(/why are you lifting the hold/i)
    for (const input of within(panel()).getAllByRole('spinbutton')) expect(input).toHaveValue(null)
    for (const input of within(panel()).getAllByRole('textbox')) expect(input).toHaveValue('')
    for (const box of within(panel()).getAllByRole('checkbox')) expect(box).not.toBeChecked()
    expect(screen.queryByLabelText(/otp code/i)).not.toBeInTheDocument()
  })

  it('ADM-9: after a wallet unfreeze the panel still shows the account suspended for review', async () => {
    await searchAndManage('a@x.co')
    await userEvent.type(await screen.findByLabelText(/why are you lifting the hold/i), 'dispute won in Stripe')
    await userEvent.click(screen.getByRole('button', { name: /start otp unfreeze wallet/i }))
    accountState.mockImplementation(async (userId) => ({
      ...HELD, userId, walletFrozen: false, walletFrozenReason: null,
    }))
    searchUsers.mockResolvedValue([USER_A, USER_B])
    await userEvent.type(screen.getByLabelText(/otp code/i), '123456')
    await userEvent.click(screen.getByRole('button', { name: /verify & execute/i }))

    expect((await screen.findAllByText(/wallet unfrozen for a@x\.co/i)).length).toBeGreaterThan(0)
    const status = await within(panel()).findByText(/suspended for review/i, { selector: '.hold-status' })
    expect(status.closest('p')).toHaveTextContent('Account: suspended for review — card dispute')
    expect(within(panel()).queryByText(/wallet frozen/i)).not.toBeInTheDocument()
  })

  it('ADM-3: a wrong code is told in plain words, inside the manage panel too', async () => {
    otpVerify.mockResolvedValue({ verified: false, failureReason: 'wrong_code' })
    await searchAndManage('a@x.co')
    const [topUp] = within(panel()).getAllByRole('spinbutton')
    await userEvent.type(topUp, '100')
    await userEvent.click(screen.getByRole('button', { name: /start otp top-up/i }))
    await userEvent.type(screen.getByLabelText(/otp code/i), '000000')
    await userEvent.click(screen.getByRole('button', { name: /verify & execute/i }))

    expect(await within(panel()).findByText('Incorrect code. Please try again.')).toBeInTheDocument()
    expect(screen.getAllByText('Incorrect code. Please try again.')).toHaveLength(2) // banner + panel
    expect(screen.queryByText(/wrong_code/)).not.toBeInTheDocument()
    expect(walletTopUp).not.toHaveBeenCalled()
  })

  it('ADM-3: a refused approval on the action is told in plain words, not as a raw code', async () => {
    walletTopUp.mockRejectedValue(Object.assign(new Error('{"code":"step_up_invalid"}'),
      { status: 403, body: { code: 'step_up_invalid' } }))
    await searchAndManage('a@x.co')
    const [topUp] = within(panel()).getAllByRole('spinbutton')
    await userEvent.type(topUp, '100')
    await userEvent.click(screen.getByRole('button', { name: /start otp top-up/i }))
    await userEvent.type(screen.getByLabelText(/otp code/i), '123456')
    await userEvent.click(screen.getByRole('button', { name: /verify & execute/i }))

    expect(await within(panel()).findByText('That code was not accepted, so nothing changed.'))
      .toBeInTheDocument()
    expect(screen.queryByText(/step_up_invalid/)).not.toBeInTheDocument()
  })

  it('ADM-3: a success shows in the panel as well, worded as before', async () => {
    await searchAndManage('a@x.co')
    const [topUp] = within(panel()).getAllByRole('spinbutton')
    await userEvent.type(topUp, '100')
    await userEvent.click(screen.getByRole('button', { name: /start otp top-up/i }))
    await userEvent.type(screen.getByLabelText(/otp code/i), '123456')
    await userEvent.click(screen.getByRole('button', { name: /verify & execute/i }))

    expect(await within(panel()).findByText('Topped up 100¢ for a@x.co')).toBeInTheDocument()
    expect(screen.getAllByText('Topped up 100¢ for a@x.co')).toHaveLength(2)
  })

  it('ADM-6: reactivation is not offered while the wallet is frozen, and says why', async () => {
    await searchAndManage('a@x.co')
    await userEvent.type(await screen.findByLabelText(/why are you lifting the hold/i), 'dispute won in Stripe')
    const reactivate = screen.getByRole('button', { name: /start otp reactivate account/i })

    expect(reactivate).toBeDisabled()
    expect(within(panel()).getByText(
      "Unfreeze the wallet first — this account's wallet is frozen by a payment dispute or refund.",
    )).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /start otp unfreeze wallet/i })).toBeEnabled()
  })

  it('ADM-6: once the wallet is not frozen, reactivation starts an OTP as before', async () => {
    accountState.mockImplementation(async (userId) => ({
      ...HELD, userId, walletFrozen: false, walletFrozenReason: null,
    }))
    await searchAndManage('a@x.co')
    await userEvent.type(await screen.findByLabelText(/why are you lifting the hold/i), 'dispute won in Stripe')
    await userEvent.click(screen.getByRole('button', { name: /start otp reactivate account/i }))

    expect(otpStart).toHaveBeenCalledWith('unsuspend', 'ua', {})
    expect(screen.queryByText(/Unfreeze the wallet first/)).not.toBeInTheDocument()
  })

  it('Q2: the suspend part says what happens to the plan', async () => {
    accountState.mockImplementation(async (userId) => ({
      ...HELD, userId, accountStatus: 'ACTIVE', suspensionKind: null, walletFrozen: false,
    }))
    await searchAndManage('a@x.co')
    await screen.findByRole('button', { name: /start otp suspend account/i })

    expect(within(panel()).getByText(
      'Suspending also stops their plan from renewing; reactivating does not restart it.',
    )).toBeInTheDocument()
  })

  it('Q1: the search results show each user\'s plan, Free when there is none', async () => {
    searchUsers.mockResolvedValue([{ ...USER_A, subscriptionPlan: 'writer' }, USER_B])
    await searchAndManage('a@x.co')

    expect(screen.getByRole('columnheader', { name: 'Plan' })).toBeInTheDocument()
    const rowA = screen.getByText('a@x.co', { selector: 'td' }).closest('tr')
    const rowB = screen.getByText('b@x.co', { selector: 'td' }).closest('tr')
    expect(within(rowA).getByRole('cell', { name: 'Writer' })).toBeInTheDocument()
    expect(within(rowB).getByRole('cell', { name: 'Free' })).toBeInTheDocument()
  })
})
