import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canConfirmPayment,
  canFailPayment,
  canFailPaymentAfterGrace,
} from '../apps/web/src/lib/job-payment-state'

test('uma falha só é aplicada a pagamentos ainda pendentes', () => {
  assert.equal(canFailPayment('pending_payment'), true)
  assert.equal(canFailPayment('failed'), false)
  assert.equal(canFailPayment('held'), false)
  assert.equal(canFailPayment('released'), false)
})

test('uma confirmação tardia promove failed para held', () => {
  assert.equal(canConfirmPayment('pending_payment'), true)
  assert.equal(canConfirmPayment('failed'), true)
  assert.equal(canConfirmPayment('held'), false)
  assert.equal(canConfirmPayment('released'), false)
})

test('a corrida confirmação/falha nunca desfaz um pagamento retido', () => {
  assert.equal(canFailPayment('held'), false)
  assert.equal(canConfirmPayment('held'), false)
})

test('um pagamento em processamento só falha após 10 minutos', () => {
  const now = new Date('2026-11-29T12:00:00.000Z').getTime()
  const created = new Date(now - 9 * 60_000).toISOString()

  assert.equal(canFailPaymentAfterGrace('pending_payment', created, now), false)
  assert.equal(
    canFailPaymentAfterGrace('pending_payment', created, now + 60_000),
    true
  )
  assert.equal(canFailPaymentAfterGrace('held', created, now + 600_000), false)
})
