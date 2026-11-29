import assert from 'node:assert/strict';
import test from 'node:test';

import { positiveRate, resolveCommissionRate } from '../apps/web/src/lib/commission';

test('uma taxa a zero é substituída pelo default', () => {
  assert.equal(positiveRate(0, 0.1), 0.1);
  assert.equal(positiveRate('0', 0.1), 0.1);
  assert.equal(positiveRate(null, 0.2), 0.2);
});

test('taxas válidas são mantidas', () => {
  assert.equal(positiveRate(0.15, 0.1), 0.15);
  assert.equal(positiveRate('0.2', 0.1), 0.2);
});

test('trial com comissão configurada a zero cobra 10%', () => {
  assert.equal(
    resolveCommissionRate({ commissionRate: 0.2, trialCommissionRate: 0 }, true),
    0.1
  );
});

test('fora do trial, comissão normal a zero cobra 20%', () => {
  assert.equal(
    resolveCommissionRate({ commissionRate: 0, trialCommissionRate: 0.1 }, false),
    0.2
  );
});
