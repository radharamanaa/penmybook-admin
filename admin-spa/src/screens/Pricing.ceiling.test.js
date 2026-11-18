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
