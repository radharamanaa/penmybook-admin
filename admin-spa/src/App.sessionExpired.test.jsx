import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, setToken } from './api.js'

// The shell stands in for any screen: it calls the API once, as every screen does on load.
vi.mock('./AdminShell.jsx', () => ({
  AdminShell: () => {
    api.getStatus().catch(() => {})
    return <h1>Signed in</h1>
  },
}))

import App from './App.jsx'

function respond(status, body) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }))
}

async function signIn() {
  await userEvent.type(screen.getByLabelText('Email'), 'ops@x.io')
  await userEvent.type(screen.getByLabelText('Password'), 'secret-pass')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('App — an expired admin session (ADM-8)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    setToken(null)
  })

  it('returns to the sign-in form saying the session expired', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => respond(200, { access_token: 'tok' }))
      .mockImplementation(() => respond(401, { detail: 'expired' }))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    await signIn()

    expect(await screen.findByText('Session expired — sign in again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('shows no expiry message on a first sign-in or after signing in again', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => respond(200, { access_token: 'tok' }))
      .mockImplementationOnce(() => respond(401, { detail: 'expired' }))
      .mockImplementationOnce(() => respond(200, { access_token: 'tok2' }))
      .mockImplementation(() => respond(200, {}))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument()

    await signIn()
    await screen.findByText('Session expired — sign in again.')
    await signIn()

    expect(await screen.findByRole('heading', { name: 'Signed in' })).toBeInTheDocument()
    expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument()
  })
})
