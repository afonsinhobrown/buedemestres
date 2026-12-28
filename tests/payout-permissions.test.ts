import test from 'node:test'
import assert from 'node:assert/strict'
import { FIELD_BY_KEY, canEditSettingGroup } from '../apps/web/src/lib/platform-settings-shared'

test('só o superadmin mexe na aprovação dos saques', () => {
  const field = FIELD_BY_KEY instanceof Map
    ? FIELD_BY_KEY.get('payout_require_approval')
    : FIELD_BY_KEY['payout_require_approval']
  assert.ok(field)
  assert.equal(canEditSettingGroup(field.group, false), false)
  assert.equal(canEditSettingGroup(field.group, true), true)
})

test('o admin continua sem acesso aos sócios e com acesso ao resto', () => {
  assert.equal(canEditSettingGroup('socios', false), false)
  assert.equal(canEditSettingGroup('estornos', false), true)
})
