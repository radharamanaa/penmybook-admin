import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../api.js', () => ({
  api: {
    analyticsConversations: vi.fn(),
    analyticsBooks: vi.fn(),
    analyticsLive: vi.fn(),
    analyticsBooksList: vi.fn(),
    analyticsGenreCounts: vi.fn(),
    analyticsSourceAttribution: vi.fn(),
    spendByBooks: vi.fn(),
    analyticsPenchatSpend: vi.fn(),
  },
}))

import Analytics from './Analytics.jsx'
import { api } from '../api.js'

const BOOK_WITH_USAGE = {
  book_id: 'book-1',
  book_title: 'Alpha',
  status: 'completed',
  created_at: '2026-10-21T12:00:00Z',
  estimated_cost_usd: 1.5,
  calls: {
    firecrawl: 4,
    firecrawl_failed: 1,
    firecrawl_mode: { markdown: 3, markdown_summary: 1, json: 0 },
    perplexity: 6,
    perplexity_failed: 0,
    tavily: 0,
    tavily_failed: 0,
    content_safety: 12,
    content_safety_failed: 2,
  },
  tokens_by_bucket: {
    planning: { input_tokens: 1000, output_tokens: 100, cached_input_tokens: null },
    generation: { input_tokens: 5000, output_tokens: 400 },
    research: {
      input_tokens: 900, output_tokens: 90, perplexity_input_tokens: 400, perplexity_output_tokens: 60,
    },
    guard: { input_tokens: 300, output_tokens: 20, cached_input_tokens: 100 },
  },
}

function mockScreen(books) {
  api.analyticsConversations.mockResolvedValue({
    conversation_count: 0, converted_to_book: 0, avg_cost_usd: 0, total_cost_usd: 0,
  })
  api.analyticsBooks.mockResolvedValue({
    books_generated: 0, avg_total_tokens: 0, avg_images_per_book: 0, avg_cost_usd: 0, total_cost_usd: 0,
  })
  api.analyticsLive.mockResolvedValue({
    books_planning: 0, books_generating: 0, books_chapters_complete: 0, books_publishing: 0, total_in_flight: 0,
  })
  api.analyticsGenreCounts.mockResolvedValue({
    n: 8, legacy_finished_unreliable: 0,
    today: { started: {}, finished: {} },
    this_week: { started: {}, finished: {} },
    weeks: [],
  })
  api.analyticsSourceAttribution.mockResolvedValue({
    days: ['2026-12-10'],
    sources: ['direct', 'hn'],
    signups: [
      { day: '2026-12-10', source: 'direct', count: 1 },
      { day: '2026-12-10', source: 'hn', count: 0 },
    ],
    first_chats: [
      { day: '2026-12-10', product: 'penchat', source: 'direct', count: 1 },
      { day: '2026-12-10', product: 'pencreate', source: 'hn', count: 2 },
    ],
  })
  api.analyticsBooksList.mockResolvedValue({ total: books.length, books })
  api.spendByBooks.mockResolvedValue({ degraded: false, charges: [] })
  const row = {
    day: '2026-12-10', product: 'pencreate', chat: 1, research: 0.1, figures: 0.2,
    scene_pictures: 0.3, scene_illustrations: 0.4, animations: 0.5, diagram_animations: 0.6, explainers: 0.7,
    total: 3.8, animations_made: 2, unpriced_parts: 0, per_animation: 1.9,
  }
  api.analyticsPenchatSpend.mockResolvedValue({ rows: [row], totals: [{ ...row, day: 'period' }] })
}

async function expandBook(title) {
  const user = userEvent.setup()
  await screen.findByText(title)
  const toggle = screen.getByRole('button', { name: `Show calls and tokens for ${title}` })
  await user.click(toggle)
  return { user, toggle }
}

const rowOf = (table, label) => within(table).getByText(label).closest('tr')
const cellsOf = (tr) => within(tr).getAllByRole('cell').map((td) => td.textContent)

describe('Analytics per-book calls and tokens', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows daily source counts for signups and first chats by product', async () => {
    mockScreen([])
    render(<Analytics />)

    expect(await screen.findByText('First PenChat chats')).toBeInTheDocument()
    const table = screen.getAllByRole('table')[0]
    expect(cellsOf(rowOf(table, 'direct'))).toEqual(['2026-12-10', 'direct', '1', '1', '0'])
    expect(cellsOf(rowOf(table, 'hn'))).toEqual(['2026-12-10', 'hn', '0', '0', '2'])
  })

  it('shows PenCreate spend and period totals', async () => {
    mockScreen([])
    render(<Analytics />)

    const heading = await screen.findByText('PenChat and PenCreate spend (USD)')
    const panel = heading.closest('.panel')
    const rows = within(panel).getAllByRole('row')
    expect(within(rows[1]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '2026-12-10', 'PenCreate', '$1.00', '$0.10', '$0.20', '$0.30', '$0.40', '$0.50',
      '$0.60', '$0.70', '$3.80', '2', '$1.90',
    ])
    expect(within(panel).getByText(/a chat's cost counts on the day/)).toBeInTheDocument()
    expect(within(panel).getByText('Period total')).toBeInTheDocument()
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a dash for a spend part an older curator does not send (explainers, 13 Dec 2026)', async () => {
    mockScreen([])
    const { explainers: _left, ...older } = (await api.analyticsPenchatSpend()).rows[0]
    api.analyticsPenchatSpend.mockResolvedValue({ rows: [older], totals: [{ ...older, day: 'period' }] })
    render(<Analytics />)

    const heading = await screen.findByText('PenChat and PenCreate spend (USD)')
    const rows = within(heading.closest('.panel')).getAllByRole('row')
    expect(within(rows[1]).getAllByRole('cell').map((cell) => cell.textContent)[9]).toBe('—')
  })

  it('warns when some costs could not be priced (audit, 11 Dec 2026)', async () => {
    mockScreen([])
    const row = {
      day: '2026-12-10', product: 'pencreate', chat: 1, research: 0, figures: 0, scene_pictures: 0,
      scene_illustrations: 0, animations: 0, diagram_animations: 0, total: 1, animations_made: 1,
      unpriced_parts: 2, per_animation: 1,
    }
    api.analyticsPenchatSpend.mockResolvedValue({ rows: [row], totals: [{ ...row, day: 'period' }] })
    render(<Analytics />)

    const heading = await screen.findByText('PenChat and PenCreate spend (USD)')
    const panel = heading.closest('.panel')
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      '2 costs in this period could not be priced; the totals are incomplete. See PENCHAT_COST_PRICING_FAILED in the curator logs.',
    )
  })

  it('is collapsed by default and expands to both tables', async () => {
    mockScreen([BOOK_WITH_USAGE])
    render(<Analytics />)
    await screen.findByText('Alpha')
    expect(screen.queryByText('Calls by system')).not.toBeInTheDocument()

    const { toggle } = await expandBook('Alpha')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Calls by system')).toBeInTheDocument()
    expect(screen.getByText('Tokens by category')).toBeInTheDocument()

    const [callsTable, tokensTable] = screen.getAllByRole('table').slice(-2)
    expect(cellsOf(rowOf(callsTable, 'Firecrawl'))).toEqual(['Firecrawl', '4', '1'])
    expect(cellsOf(rowOf(callsTable, 'Perplexity'))).toEqual(['Perplexity', '6', '0'])
    expect(cellsOf(rowOf(callsTable, 'markdown'))).toEqual(['mode: markdown', '3', '—'])
    expect(cellsOf(rowOf(callsTable, 'markdown_summary'))).toEqual(['mode: markdown_summary', '1', '—'])

    expect(cellsOf(rowOf(tokensTable, 'Writing'))).toEqual(['Writing', '5,000', '—', '400'])
    expect(cellsOf(rowOf(tokensTable, 'Planning'))).toEqual(['Planning', '1,000', '—', '100'])
    expect(cellsOf(rowOf(tokensTable, 'Safety checks'))).toEqual(['Safety checks', '300', '100', '20'])
    expect(cellsOf(rowOf(tokensTable, 'Research'))).toEqual(['Research', '900', '—', '90'])
    expect(within(tokensTable).getAllByRole('row').map((tr) => tr.firstChild.textContent)).toEqual(
      ['Category', 'Writing', 'Planning', 'Research', 'Perplexity', 'Safety checks'],
    )
  })

  it('hides systems with no requests and modes with a zero count', async () => {
    mockScreen([BOOK_WITH_USAGE])
    render(<Analytics />)
    await expandBook('Alpha')
    const [callsTable] = screen.getAllByRole('table').slice(-2)
    expect(within(callsTable).queryByText('Tavily')).not.toBeInTheDocument()
    expect(within(callsTable).queryByText('Serper')).not.toBeInTheDocument()
    expect(within(callsTable).queryByText('Prompt Shields')).not.toBeInTheDocument()
    expect(within(callsTable).queryByText('json')).not.toBeInTheDocument()
  })

  it('shows failed counts per system', async () => {
    mockScreen([BOOK_WITH_USAGE])
    render(<Analytics />)
    await expandBook('Alpha')
    const [callsTable] = screen.getAllByRole('table').slice(-2)
    expect(cellsOf(rowOf(callsTable, 'Azure Content Safety'))).toEqual(['Azure Content Safety', '12', '2'])
  })

  it('shows the fallback text when a row has no calls or tokens', async () => {
    const { calls: _calls, tokens_by_bucket: _tokens, ...olderRow } = BOOK_WITH_USAGE
    mockScreen([
      { ...olderRow, book_id: 'book-old', book_title: 'Older' },
      { ...olderRow, book_id: 'book-empty', book_title: 'Empty', calls: {}, tokens_by_bucket: {} },
    ])
    render(<Analytics />)
    await expandBook('Older')
    expect(screen.getByText('No call data recorded')).toBeInTheDocument()
    await expandBook('Empty')
    expect(screen.getAllByText('No call data recorded')).toHaveLength(2)
    expect(screen.queryByText('Calls by system')).not.toBeInTheDocument()
  })

  it('shows the cached input the edit bot and the planner record', async () => {
    mockScreen([{
      ...BOOK_WITH_USAGE,
      tokens_by_bucket: {
        planning: { input_tokens: 4000, output_tokens: 50, cached_input_tokens: 3500 },
        editing: { input_tokens: 9000, output_tokens: 30, cached_input_tokens: 8000 },
      },
    }])
    render(<Analytics />)
    await expandBook('Alpha')
    const [, tokensTable] = screen.getAllByRole('table').slice(-2)
    expect(cellsOf(rowOf(tokensTable, 'Planning'))).toEqual(['Planning', '4,000', '3,500', '50'])
    expect(cellsOf(rowOf(tokensTable, 'Editing'))).toEqual(['Editing', '9,000', '8,000', '30'])
  })

  it('shows research dollars when recorded and not recorded when the key is absent', async () => {
    mockScreen([
      { ...BOOK_WITH_USAGE, research_cost_usd: 0.0041, calls: { ...BOOK_WITH_USAGE.calls, perplexity_search_fast: 4, perplexity_answer: 2 } },
      { ...BOOK_WITH_USAGE, book_id: 'book-old', book_title: 'Older', research_cost_usd: null },
    ])
    render(<Analytics />)
    await expandBook('Alpha')
    expect(screen.getByText('Research (Perplexity): $0.0041')).toBeInTheDocument()
    expect(screen.getByText('fast search')).toBeInTheDocument()
    expect(screen.getByText('answer')).toBeInTheDocument()
    expect(screen.getByText(/compare dollars, not tokens/)).toBeInTheDocument()
    await expandBook('Older')
    expect(screen.getByText('Research (Perplexity): not recorded')).toBeInTheDocument()
  })

  it('collapses again', async () => {
    mockScreen([BOOK_WITH_USAGE])
    render(<Analytics />)
    const { user } = await expandBook('Alpha')
    const hide = screen.getByRole('button', { name: 'Hide calls and tokens for Alpha' })
    await user.click(hide)
    expect(screen.queryByText('Calls by system')).not.toBeInTheDocument()
    expect(screen.queryByText('Tokens by category')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show calls and tokens for Alpha' }))
      .toHaveAttribute('aria-expanded', 'false')
  })
})
