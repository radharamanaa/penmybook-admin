import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'

/**
 * Closed-beta waitlist (D11; fair auto-admit 2026-06-28): the week has a single approval
 * budget. While slots remain AND nobody is already waiting, a new signup is auto-admitted
 * (ACTIVE) and consumes one slot; the operator admitting a waiting tester consumes one too —
 * both draw down the SAME weekly budget, so "slots remaining" falls on either event. Once the
 * slots are used up (or a queue has formed), new signups wait here until the operator drains
 * the queue or raises the limit. This screen owns that budget + a browse-and-admit list of
 * everyone currently waiting, plus "pre-admit by email" (2026-09-03): pre-approving an address
 * before signup, which draws down the same weekly budget at pre-admit time.
 */

const PRE_ADMIT_REJECTION_COPY = {
  duplicate: (email) => `${email} is already pre-admitted and still pending.`,
  already_registered: (email) =>
    `${email} already has an account — admit them from the queue or user search instead.`,
  weekly_limit_reached: () => "This week's approval limit is reached. Raise the limit first.",
  invalid_email: (email) => `${email} is not a valid email address.`,
}

function formatExpiry(isoInstant) {
  if (!isoInstant) return 'automatically'
  const when = new Date(isoInstant)
  return Number.isNaN(when.getTime()) ? 'automatically' : `on ${when.toISOString().slice(0, 10)}`
}

// Why Pre-admit is off: it uses one of this week's slots now.
const NO_SLOTS_LEFT_COPY = 'No slots left this week — raise the weekly limit.'

export default function Waitlist() {
  const [config, setConfig] = useState(null)
  const [limitDraft, setLimitDraft] = useState('')
  const [entries, setEntries] = useState([])
  const [preAdmits, setPreAdmits] = useState([])
  const [preAdmitEmail, setPreAdmitEmail] = useState('')
  const [preAdmitBusy, setPreAdmitBusy] = useState(false)
  const [error, setError] = useState(null)
  const [ok, setOk] = useState(null)

  const load = useCallback(async () => {
    try {
      const [cfg, queue, pending] = await Promise.all([
        api.waitlistConfig(),
        api.waitlistQueue(100),
        api.listPreAdmits(),
      ])
      setConfig(cfg)
      setLimitDraft(String(cfg.weeklyApprovalLimit))
      setEntries(queue)
      setPreAdmits(pending)
    } catch (err) {
      setError(err.message)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function saveConfig(next) {
    setError(null)
    setOk(null)
    try {
      const cfg = await api.updateWaitlistConfig(next.enabled, next.weeklyApprovalLimit)
      setConfig(cfg)
      setLimitDraft(String(cfg.weeklyApprovalLimit))
      setOk('Waitlist settings updated.')
    } catch (err) {
      setError(err.message)
    }
  }

  async function admit(entry) {
    setError(null)
    setOk(null)
    try {
      const r = await api.waitlistAdmit(entry.userId)
      if (r.admitted) {
        setOk(`${entry.email} admitted — account is now ACTIVE.`)
      } else if (r.reason === 'weekly_limit_reached') {
        setError(`This week's approval limit is reached. Raise the limit to admit more.`)
      } else {
        setOk(`${entry.email} is already ${r.accountStatus ?? 'not waitlisted'} (no-op).`)
      }
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handlePreAdmit(e) {
    e.preventDefault()
    const email = preAdmitEmail.trim()
    if (!email) return
    setPreAdmitBusy(true)
    setError(null)
    setOk(null)
    try {
      const r = await api.preAdmitEmail(email)
      if (r.admitted) {
        setOk(`${email} pre-admitted — "Your account is ready" email sent. `
          + `Expires ${formatExpiry(r.expiresAt)} if they never sign up.`)
        setPreAdmitEmail('')
        // Only an accepted pre-admit changes server state (a new pending row + one slot used).
        await load()
      } else {
        const copy = PRE_ADMIT_REJECTION_COPY[r.reason]
        setError(copy ? copy(email) : `Pre-admit rejected (${r.reason ?? 'unknown reason'}).`)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setPreAdmitBusy(false)
    }
  }

  if (!config) return <p className="sub">{error ?? 'Loading…'}</p>

  const remaining = Math.max(0, config.weeklyApprovalLimit - config.admittedThisWeek)

  return (
    <>
      <h1>Waitlist</h1>
      <p className="sub">
        Closed beta — while this week still has slots free and nobody is waiting, new signups
        are let straight in automatically; once the slots are used up (or a queue has formed)
        signups wait here. Both those auto-admissions and the approvals you make use the same
        weekly slots, so <strong>slots remaining</strong> drops on either (resets Sunday). To
        admit a specific waiting person, approve them here or search their email under{' '}
        <strong>Users &amp; money</strong>; raise the limit to admit more.
      </p>
      {error && <div className="msg error">{error}</div>}
      {ok && <div className="msg ok">{ok}</div>}

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>This week</h2>
        <div className="stats">
          <div><div className="stat">{config.admittedThisWeek}</div>
            <div className="stat-label">admitted (incl. auto)</div></div>
          <div><div className="stat">{config.weeklyApprovalLimit}</div>
            <div className="stat-label">weekly limit</div></div>
          <div><div className="stat">{remaining}</div>
            <div className="stat-label">slots remaining</div></div>
          <div>
            <span className={`badge ${config.enabled ? 'on' : 'off'}`}>
              {config.enabled ? 'waitlist ON' : 'waitlist OFF (open signup)'}
            </span>
          </div>
        </div>
        <div className="row">
          <div>
            <label htmlFor="limit">Weekly approval limit</label>
            <input id="limit" type="number" inputMode="numeric" min="0" value={limitDraft}
                   className={limitDraft !== String(config.weeklyApprovalLimit) ? 'dirty' : ''}
                   onChange={(e) => setLimitDraft(e.target.value)} />
          </div>
          <button
            disabled={limitDraft === String(config.weeklyApprovalLimit)}
            onClick={() => saveConfig({ weeklyApprovalLimit: Number(limitDraft) })}
          >
            Save limit
          </button>
          <button className="ghost"
                  onClick={() => saveConfig({ enabled: !config.enabled })}>
            {config.enabled ? 'Turn waitlist OFF (open signups)' : 'Turn waitlist ON'}
          </button>
        </div>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Pre-admit by email</h2>
        <p className="sub" style={{ margin: '0 0 12px' }}>
          Let a specific person skip the waitlist before they sign up. They get a "Your account is
          ready" email now and land ACTIVE when they sign up with this address. Uses one of this
          week's slots now; the invite expires automatically if they never sign up (see Expires).
        </p>
        <form onSubmit={handlePreAdmit} className="row">
          <input
            type="email"
            aria-label="Email to pre-admit"
            placeholder="user@example.com"
            value={preAdmitEmail}
            onChange={(e) => setPreAdmitEmail(e.target.value)}
            required
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={preAdmitBusy || !preAdmitEmail.trim() || remaining <= 0}>
            {preAdmitBusy ? 'Sending…' : 'Pre-admit'}
          </button>
          {remaining <= 0 && <span className="sub">{NO_SLOTS_LEFT_COPY}</span>}
        </form>
        {preAdmits.length > 0 && (
          <>
            <h3 style={{ margin: '16px 0 8px' }}>Pending pre-admits ({preAdmits.length})</h3>
            <div className="table-wrap">
              <table className="cards" role="table">
                <thead role="rowgroup">
                  <tr role="row"><th role="columnheader">Email</th><th role="columnheader">Admitted by</th><th role="columnheader">Added</th><th role="columnheader">Expires</th></tr>
                </thead>
                <tbody role="rowgroup">
                  {preAdmits.map((p) => (
                    <tr role="row" key={p.id}>
                      <td role="cell" data-label="Email">{p.email}</td>
                      <td role="cell" data-label="Admitted by" className="mono">{p.admittedBy}</td>
                      <td role="cell" data-label="Added" className="mono">{p.createdAt}</td>
                      <td role="cell" data-label="Expires" className="mono">{p.expiresAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Waiting ({entries.length})</h2>
        {entries.length === 0 ? (
          <p className="sub" style={{ margin: 0 }}>Nobody is waiting.</p>
        ) : (
          <div className="table-wrap">
            <table className="cards" role="table">
              <thead role="rowgroup">
                <tr role="row"><th role="columnheader">#</th><th role="columnheader">Email</th><th role="columnheader">Signed up</th><th role="columnheader" /></tr>
              </thead>
              <tbody role="rowgroup">
                {entries.map((e, i) => (
                  <tr role="row" key={e.userId}>
                    <td role="cell" data-label="#">{i + 1}</td>
                    <td role="cell" data-label="Email">{e.email}</td>
                    <td role="cell" data-label="Signed up" className="mono">{e.createdAt}</td>
                    <td role="cell">
                      <button className="small" disabled={remaining <= 0}
                              onClick={() => admit(e)}>Admit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
