import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { tierLabel } from '../planLabel.js'

const PAGE_SIZE = 20

function fmtDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()
}

export default function PenchatFeedback() {
  const [items, setItems] = useState([])
  const [counts, setCounts] = useState({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [vote, setVote] = useState('')
  const [kind, setKind] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.penchatFeedbackList({
        page, limit: PAGE_SIZE, vote: vote || undefined, kind: kind || undefined,
      })
      setItems(result.items ?? [])
      setCounts(result.counts_by_kind ?? {})
      setTotal(result.total ?? 0)
    } catch (reason) {
      setItems([])
      setCounts({})
      setTotal(0)
      setError(reason.message)
    } finally {
      setLoading(false)
    }
  }, [page, vote, kind])

  useEffect(() => { load() }, [load])

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const kinds = Object.keys(counts).sort()

  return (
    <div>
      <h1>PenChat feedback</h1>
      <p className="sub">Author ratings for PenChat figures and animations. Newest first; user IDs only.</p>
      {error && <div className="msg error" role="alert">{error}</div>}
      <section className="panel" aria-labelledby="penchat-feedback-counts">
        <h2 id="penchat-feedback-counts">Counts by figure kind</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Kind</th><th>Good figure</th><th>Not right</th></tr></thead>
            <tbody>
              {kinds.map((figureKind) => (
                <tr key={figureKind}>
                  <td>{figureKind}</td><td>{counts[figureKind]?.up ?? 0}</td><td>{counts[figureKind]?.down ?? 0}</td>
                </tr>
              ))}
              {kinds.length === 0 && <tr><td colSpan={3} className="sub">No ratings yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="row">
        <div>
          <label htmlFor="penchat-feedback-vote">Vote</label>
          <select id="penchat-feedback-vote" value={vote} onChange={(event) => {
            setVote(event.target.value)
            setPage(1)
          }}>
            <option value="">All votes</option>
            <option value="up">Good figure</option>
            <option value="down">Not right</option>
          </select>
        </div>
        <div>
          <label htmlFor="penchat-feedback-kind">Figure kind</label>
          <select id="penchat-feedback-kind" value={kind} onChange={(event) => {
            setKind(event.target.value)
            setPage(1)
          }}>
            <option value="">All kinds</option>
            {kinds.map((figureKind) => <option key={figureKind} value={figureKind}>{figureKind}</option>)}
          </select>
        </div>
      </div>
      {loading && <p className="sub" role="status">Loading…</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>When</th><th>Figure kind</th><th>Target</th><th>Vote</th><th>Comment</th><th>Plan</th><th>User ID</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={`${item.user_id}-${item.chat_id}-${item.diagram_id}-${item.revision}-${item.target}`}>
                <td className="mono">{fmtDate(item.created_at)}</td>
                <td>{item.figure_kind || '—'}</td>
                <td>{item.target || '—'}</td>
                <td>{item.vote === 'up' ? 'Good figure' : item.vote === 'down' ? 'Not right' : '—'}</td>
                <td style={{ maxWidth: 320, whiteSpace: 'pre-wrap' }}>{item.comment || '—'}</td>
                <td>{tierLabel(item.plan)}</td>
                <td className="mono">{item.user_id || '—'}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && <tr><td colSpan={7} className="sub">No ratings match.</td></tr>}
          </tbody>
        </table>
      </div>
      {total > PAGE_SIZE && (
        <div className="row" style={{ marginTop: 12, gap: 8, alignItems: 'center' }}>
          <button type="button" className="ghost small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
            Prev
          </button>
          <span className="sub">Page {page} / {pageCount} ({total} items)</span>
          <button type="button" className="ghost small" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  )
}
