import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const penchatUnmetRequestsList = vi.hoisted(() => vi.fn())
vi.mock('../api.js', () => ({
  api: { penchatUnmetRequestsList: (...args) => penchatUnmetRequestsList(...args) },
}))

import PenchatUnmetRequests from './PenchatUnmetRequests.jsx'

const result = {
  items: [{
    user_id: 'author-id',
    chat_id: 'chat-id',
    kind: 'animation',
    summary: 'The requested animation style is unavailable.',
    plan: 'free',
    created_at: '2026-12-04T10:00:00Z',
  }],
  total: 1,
  page: 1,
  limit: 20,
  counts_by_kind: { animation: 2, format: 1 },
}

describe('PenchatUnmetRequests', () => {
  beforeEach(() => {
    penchatUnmetRequestsList.mockReset()
    penchatUnmetRequestsList.mockResolvedValue(result)
  })

  it('lists newest summaries and counts by kind', async () => {
    render(<PenchatUnmetRequests />)
    expect(await screen.findByText('The requested animation style is unavailable.')).toBeInTheDocument()
    expect(screen.getByText('author-id')).toBeInTheDocument()
    expect(screen.getAllByText('animation')).toHaveLength(3)
    expect(screen.queryByText('author@example.test')).not.toBeInTheDocument()
    expect(penchatUnmetRequestsList).toHaveBeenCalledWith({
      page: 1, limit: 20, kind: undefined,
    })
  })

  it('filters by unmet-request kind', async () => {
    render(<PenchatUnmetRequests />)
    await screen.findByText('The requested animation style is unavailable.')
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'format' } })
    await waitFor(() => expect(penchatUnmetRequestsList).toHaveBeenLastCalledWith({
      page: 1, limit: 20, kind: 'format',
    }))
  })
})
