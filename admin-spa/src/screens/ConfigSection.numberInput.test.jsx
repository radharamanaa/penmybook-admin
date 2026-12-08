import { it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// Owner, 8 Dec 2026: "Why did you give drop downs? Why not text boxes?" — a whole-number setting is typed (any value
// inside its range, e.g. 5), with the old preset steps kept as suggestions.
const putConfigSection = vi.fn(async () => ({}))
vi.mock('../api.js', () => ({
  api: {
    getConfig: vi.fn(async () => ({
      sections: { tiers: ['PENCHAT_ANIMATIONS_FREE_PER_DAY', 'ENABLE_SUBTOPIC_TOC'] },
      overrides: {},
      env_defaults: { PENCHAT_ANIMATIONS_FREE_PER_DAY: 2, ENABLE_SUBTOPIC_TOC: false },
      metadata: {
        PENCHAT_ANIMATIONS_FREE_PER_DAY: {
          type: 'number', min: 1, max: 100, options: [1, 9, 17, 25], description: 'PenChat, Free: animations per day.',
        },
        ENABLE_SUBTOPIC_TOC: { type: 'bool', options: [true, false], description: 'Two-level contents.' },
      },
    })),
    putConfigSection: (...args) => putConfigSection(...args),
  },
}))

import ConfigSection from './ConfigSection.jsx'

function renderTiers() {
  render(
    <MemoryRouter initialEntries={['/config/tiers']}>
      <Routes><Route path="/config/:section" element={<ConfigSection />} /></Routes>
    </MemoryRouter>,
  )
}

it('types any whole number inside the range and saves it as a number', async () => {
  renderTiers()
  const box = await screen.findByRole('spinbutton')

  expect(box).toHaveAttribute('min', '1')
  expect(box).toHaveAttribute('max', '100')
  expect(box).toHaveAttribute('step', '1')
  expect(box).toHaveValue(2)
  fireEvent.change(box, { target: { value: '5' } })
  fireEvent.click(screen.getByRole('button', { name: /Apply 1 change/ }))

  await vi.waitFor(() => expect(putConfigSection).toHaveBeenCalledWith('tiers', { PENCHAT_ANIMATIONS_FREE_PER_DAY: 5 }))
})

it('keeps true/false settings as a two-choice list', async () => {
  renderTiers()
  expect(await screen.findByRole('combobox')).toHaveValue('false')
})

it('decides whole numbers from the curator flag, and from the range and presets when an older curator sends none', async () => {
  const { wholeNumber } = await import('./ConfigSection.jsx')
  expect(wholeNumber({ integer: false, min: 1, max: 60, options: [1, 2, 3] })).toBe(false)
  expect(wholeNumber({ integer: true, min: 1, max: 100 })).toBe(true)
  expect(wholeNumber({ min: 1, max: 100, options: [1, 9, 17] })).toBe(true)
  expect(wholeNumber({ min: 0.5, max: 0.99, options: [0.5, 0.549] })).toBe(false)
  expect(wholeNumber({ min: 0, max: 1000 })).toBe(false)
})
