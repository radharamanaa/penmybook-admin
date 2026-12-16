// entitlements' effective paid plan on a user row (`subscriptionPlan`); no plan is Free.
const PLAN_LABELS = { primer: 'Primer', writer: 'Writer', publisher: 'Publisher' }
const FREE_PLAN_LABEL = 'Free'
// PenChat feedback and unmet-request records store the curator's tier, not the plan code.
const TIER_LABELS = { free: FREE_PLAN_LABEL, primer: 'Primer', paid: 'Writer', premium: 'Publisher' }
const NO_PLAN_LABEL = '—'

export function planLabel(subscriptionPlan) {
  if (!subscriptionPlan) return FREE_PLAN_LABEL
  return PLAN_LABELS[subscriptionPlan] ?? subscriptionPlan
}

export function tierLabel(storedPlan) {
  if (!storedPlan) return NO_PLAN_LABEL
  return TIER_LABELS[storedPlan] ?? PLAN_LABELS[storedPlan] ?? storedPlan
}
