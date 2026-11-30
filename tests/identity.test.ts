import assert from 'node:assert/strict';
import test from 'node:test';

import { emailSinteticoPorTelemovel, normalizarTelemovel } from '../apps/web/src/lib/identity';
import { RegisterSchema } from '../apps/web/src/lib/validators/auth';

test('normaliza telemóvel moçambicano em vários formatos', () => {
  assert.equal(normalizarTelemovel('+258 84 123 4567'), '+258841234567');
  assert.equal(normalizarTelemovel('258841234567'), '+258841234567');
  assert.equal(normalizarTelemovel('0841234567'), '+258841234567');
  assert.equal(normalizarTelemovel('841234567'), '+258841234567');
  assert.equal(normalizarTelemovel('123'), null);
});

test('email sintético é determinístico para contas sem e-mail', () => {
  assert.equal(
    emailSinteticoPorTelemovel('+258 84 123 4567'),
    'tel-258841234567@sememail.buedemestres.com'
  );
  assert.equal(emailSinteticoPorTelemovel(''), null);
});

test('registo aceita telemóvel sem e-mail', () => {
  const resultado = RegisterSchema.safeParse({
    full_name: 'Ana',
    email: '',
    phone: '841234567',
    password: 'palavra123',
  });
  assert.equal(resultado.success, true);
  if (resultado.success) {
    assert.equal(resultado.data.email, '');
    assert.equal(normalizarTelemovel(resultado.data.phone), '+258841234567');
  }
});

test('registo aceita e-mail sem telemóvel', () => {
  const resultado = RegisterSchema.safeParse({
    full_name: 'Ana',
    email: 'ana@exemplo.co.mz',
    phone: '',
    password: 'palavra123',
  });
  assert.equal(resultado.success, true);
});

test('registo exige pelo menos um identificador', () => {
  const resultado = RegisterSchema.safeParse({
    full_name: 'Ana',
    email: '',
    phone: '',
    password: 'palavra123',
  });
  assert.equal(resultado.success, false);
  if (!resultado.success) {
    assert.ok(resultado.error.flatten().fieldErrors.phone);
  }
});

test('registo rejeita telemóvel inválido', () => {
  const resultado = RegisterSchema.safeParse({
    full_name: 'Ana',
    email: '',
    phone: '+258 12 345 6789',
    password: 'palavra123',
  });
  assert.equal(resultado.success, false);
  if (!resultado.success) {
    assert.ok(resultado.error.flatten().fieldErrors.phone);
  }
});
