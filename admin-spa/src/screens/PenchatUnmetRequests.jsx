import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { tierLabel } from '../planLabel.js'

const PAGE_SIZE = 20

function fmtDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()
}

export default function PenchatUnmetRequests() {
  const [items, setItems] = useState([])
  const [counts, setCounts] = useState({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.penchatUnmetRequestsList({
        page, limit: PAGE_SIZE, kind: kind || undefined,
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
  }, [page, kind])

  useEffect(() => { load() }, [load])

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const kinds = Object.keys(counts).sort()

  return (
    <div>
      <h1>PenChat unmet requests</h1>
      <p className="sub">Short, model-authored summaries of requests PenChat could not fulfill.</p>
      {error && <div className="msg error" role="alert">{error}</div>}
      <section className="panel" aria-labelledby="penchat-unmet-counts">
        <h2 id="penchat-unmet-counts">Counts by kind</h2>
        <div className="stats">
          {kinds.map((requestKind) => (
            <div key={requestKind}>
              <div className="stat">{counts[requestKind]}</div>
              <div className="stat-label">{requestKind}</div>
            </div>
          ))}
          {kinds.length === 0 && <p className="sub">No unmet requests yet.</p>}
        </div>
      </section>
      <div>
        <label htmlFor="penchat-unmet-kind">Kind</label>
        <select id="penchat-unmet-kind" value={kind} onChange={(event) => {
          setKind(event.target.value)
          setPage(1)
        }}>
          <option value="">All kinds</option>
          {kinds.map((requestKind) => <option key={requestKind} value={requestKind}>{requestKind}</option>)}
        </select>
      </div>
      {loading && <p className="sub" role="status">Loading…</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>When</th><th>Kind</th><th>Summary</th><th>Plan</th><th>User ID</th></tr></thead>
          <tbody>
            {items.map((item) => (
              <tr key={`${item.user_id}-${item.chat_id}-${item.created_at}`}>
                <td className="mono">{fmtDate(item.created_at)}</td>
                <td>{item.kind || '—'}</td>
                <td>{item.summary || '—'}</td>
                <td>{tierLabel(item.plan)}</td>
                <td className="mono">{item.user_id || '—'}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && <tr><td colSpan={5} className="sub">No summaries match.</td></tr>}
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
