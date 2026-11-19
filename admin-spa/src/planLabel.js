// entitlements' effective paid plan on a user row (`subscriptionPlan`); no plan is Free.
const PLAN_LABELS = { writer: 'Writer', publisher: 'Publisher' }
const FREE_PLAN_LABEL = 'Free'

export function planLabel(subscriptionPlan) {
  if (!subscriptionPlan) return FREE_PLAN_LABEL
  return PLAN_LABELS[subscriptionPlan] ?? subscriptionPlan
}
