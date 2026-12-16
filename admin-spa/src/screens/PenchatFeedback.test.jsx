import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const penchatFeedbackList = vi.hoisted(() => vi.fn())
vi.mock('../api.js', () => ({
  api: { penchatFeedbackList: (...args) => penchatFeedbackList(...args) },
}))

import PenchatFeedback from './PenchatFeedback.jsx'

const result = {
  items: [{
    user_id: 'author-id',
    chat_id: 'chat-id',
    diagram_id: 'figure-id',
    revision: 2,
    target: 'figure',
    figure_kind: 'molecule',
    vote: 'down',
    comment: 'Labels are clipped.',
    plan: 'paid',
    created_at: '2026-12-04T10:00:00Z',
  }],
  total: 1,
  page: 1,
  limit: 20,
  counts_by_kind: { molecule: { up: 3, down: 1 } },
}

describe('PenchatFeedback', () => {
  beforeEach(() => {
    penchatFeedbackList.mockReset()
    penchatFeedbackList.mockResolvedValue(result)
  })

  it('shows kind counts and newest feedback without an author email', async () => {
    render(<PenchatFeedback />)
    expect(await screen.findByText('Labels are clipped.')).toBeInTheDocument()
    expect(screen.getByText('author-id')).toBeInTheDocument()
    expect(screen.getByText('Writer')).toBeInTheDocument()
    expect(screen.queryByText('paid')).not.toBeInTheDocument()
    expect(screen.queryByText('author@example.test')).not.toBeInTheDocument()
    const counts = screen.getByRole('region', { name: 'Counts by figure kind' })
    expect(within(counts).getByText('3')).toBeInTheDocument()
    expect(within(counts).getByText('1')).toBeInTheDocument()
    expect(penchatFeedbackList).toHaveBeenCalledWith({
      page: 1, limit: 20, vote: undefined, kind: undefined,
    })
  })

  it('filters by vote and figure kind', async () => {
    render(<PenchatFeedback />)
    await screen.findByText('Labels are clipped.')
    fireEvent.change(screen.getByLabelText('Vote'), { target: { value: 'down' } })
    fireEvent.change(screen.getByLabelText('Figure kind'), { target: { value: 'molecule' } })
    await waitFor(() => expect(penchatFeedbackList).toHaveBeenLastCalledWith({
      page: 1, limit: 20, vote: 'down', kind: 'molecule',
    }))
  })

  it('paginates the filtered list', async () => {
    penchatFeedbackList.mockResolvedValue({ ...result, total: 25 })
    render(<PenchatFeedback />)
    await screen.findByText('Labels are clipped.')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(penchatFeedbackList).toHaveBeenLastCalledWith({
      page: 2, limit: 20, vote: undefined, kind: undefined,
    }))
  })
})
