import { describe, expect, it } from 'vitest'
import { ACTIONS, ceilingError } from './Pricing.jsx'

const ROWS = [
  { value: 'PUBLISH_EPUB', label: 'Publish — EPUB' },
  { value: 'PUBLISH_LINKEDIN', label: 'Publish — LinkedIn PDF ($0–$10)', maxCents: 1000 },
]

describe('LinkedIn PDF price ceiling (owner, 5 Nov 2026: $0–$10)', () => {
  it('allows $0 and $10', () => {
    expect(ceilingError(ROWS, { PUBLISH_LINKEDIN: '0' })).toBeNull()
    expect(ceilingError(ROWS, { PUBLISH_LINKEDIN: '1000' })).toBeNull()
  })
  it('refuses more than $10 with a clear message', () => {
    expect(ceilingError(ROWS, { PUBLISH_LINKEDIN: '1001' })).toBe(
      'Publish — LinkedIn PDF ($0–$10): the highest allowed price is $10.00.',
    )
  })
  it('leaves rows without a ceiling alone', () => {
    expect(ceilingError(ROWS, { PUBLISH_EPUB: '99999' })).toBeNull()
  })
})

describe('AI picture price rows (owner, 11 Nov 2026)', () => {
  const row = (value) => ACTIONS.find((a) => a.value === value)

  it('offers the planner AI picture with a $5 ceiling', () => {
    expect(row('BOT_AI_PICTURE')).toMatchObject({ action: 'BOT_AI_PICTURE', category: null, maxCents: 500 })
    expect(ceilingError(ACTIONS, { BOT_AI_PICTURE: '500' })).toBeNull()
    expect(ceilingError(ACTIONS, { BOT_AI_PICTURE: '501' })).toBe(
      'Planner AI picture ($0–$5): the highest allowed price is $5.00.',
    )
  })
  it('offers the PenBee AI picture without a ceiling', () => {
    expect(row('IMAGE_GPT_REGEN')).toMatchObject({ action: 'IMAGE_GPT_REGEN', category: null })
    expect(row('IMAGE_GPT_REGEN').maxCents).toBeUndefined()
  })
})

describe('PenChat credit prices and ceilings', () => {
  const expectedRows = [
    ['PENCHAT_FIGURE', 'PenChat figure ($0–$0.50)', 50],
    ['PENCHAT_EDIT', 'PenChat edit ($0–$0.25)', 25],
    ['PENCHAT_FREEFORM_EDIT', 'PenChat animation edit ($0–$1.00)', 100],
    ['PENCHAT_PICTURE', 'PenChat picture ($0–$0.50)', 50],
    ['PENCHAT_CHAT', 'PenChat chat ($0–$1.00)', 100],
  ]

  it.each(expectedRows)('%s has an editable price with a %s ceiling', (value, label, maxCents) => {
    const row = ACTIONS.find((action) => action.value === value)
    expect(row).toMatchObject({ action: value, category: null, label, maxCents })
    expect(ceilingError(ACTIONS, { [value]: String(maxCents) })).toBeNull()
    expect(ceilingError(ACTIONS, { [value]: String(maxCents + 1) })).toBe(
      `${label}: the highest allowed price is $${(maxCents / 100).toFixed(2)}.`,
    )
  })
})
