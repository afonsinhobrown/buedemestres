import test from 'node:test'
import assert from 'node:assert/strict'
import { FIELD_BY_KEY, canEditSettingGroup } from '../apps/web/src/lib/platform-settings-shared'
import { canSendPayouts, groupByDestination, isPlatformFault } from '../apps/web/src/lib/payout-rules'

test('só o superadmin mexe na aprovação dos saques', () => {
  const field = FIELD_BY_KEY.get('payout_require_approval')
  assert.ok(field)
  assert.equal(canEditSettingGroup(field.group, false), false)
  assert.equal(canEditSettingGroup(field.group, true), true)
})

test('o admin continua sem acesso aos sócios e com acesso ao resto', () => {
  assert.equal(canEditSettingGroup('socios', false), false)
  assert.equal(canEditSettingGroup('estornos', false), true)
})

test('admin, financeiro e superadmin enviam saques; os outros não', () => {
  for (const role of ['superadmin', 'admin', 'finance']) assert.equal(canSendPayouts(role), true)
  for (const role of ['support', 'moderator', 'provider', 'client', null]) assert.equal(canSendPayouts(role), false)
})

test('chave sem permissão ou falta de saldo não é culpa do mestre', () => {
  assert.equal(isPlatformFault(403, 'Forbidden'), true)
  assert.equal(isPlatformFault(422, 'Insufficient balance'), true)
  assert.equal(isPlatformFault(422, 'Invalid phone number'), false)
})

test('só junta saques do mesmo mestre para a mesma conta', () => {
  const base = { provider_id: 'a', method: 'mpesa', msisdn: '1', account_name: 'X', bank_name: null, account_number: null }
  const groups = groupByDestination([base, { ...base }, { ...base, msisdn: '2' }, { ...base, provider_id: 'b' }])
  assert.deepEqual(groups.map((group) => group.length), [2, 1, 1])
})
