import { it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../api.js', () => ({
  api: {
    getConfig: vi.fn(async () => ({ sections: { tiers: [] }, overrides: {}, env_defaults: {}, metadata: {} })),
  },
}))

import ConfigSection from './ConfigSection.jsx'

it('Q5: the Tiers & caps intro names every kind of setting on the page', async () => {
  render(
    <MemoryRouter initialEntries={['/config/tiers']}>
      <Routes><Route path="/config/:section" element={<ConfigSection />} /></Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByText(
    'Chapter limits, planning token caps, conversation caps, publish attempt cap, team sign-up, '
    + 'AI pictures, voice minutes and planner limits.',
  )).toBeInTheDocument()
})
