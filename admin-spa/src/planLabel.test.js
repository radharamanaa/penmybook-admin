import { describe, expect, it } from 'vitest'
import { planLabel, tierLabel } from './planLabel.js'

describe('planLabel (a plan code from entitlements)', () => {
  it('names every paid plan, Primer included, and no plan as Free', () => {
    expect(planLabel('primer')).toBe('Primer')
    expect(planLabel('writer')).toBe('Writer')
    expect(planLabel('publisher')).toBe('Publisher')
    expect(planLabel(null)).toBe('Free')
  })
})

describe('tierLabel (the tier a PenChat record stores)', () => {
  it('shows a label, never the raw tier', () => {
    expect(tierLabel('free')).toBe('Free')
    expect(tierLabel('primer')).toBe('Primer')
    expect(tierLabel('paid')).toBe('Writer')
    expect(tierLabel('premium')).toBe('Publisher')
  })

  it('still reads a record written with the plan code', () => {
    expect(tierLabel('writer')).toBe('Writer')
  })

  it('shows a dash when the record has no plan, and an unknown value as it is', () => {
    expect(tierLabel('')).toBe('—')
    expect(tierLabel(undefined)).toBe('—')
    expect(tierLabel('gold')).toBe('gold')
  })
})
