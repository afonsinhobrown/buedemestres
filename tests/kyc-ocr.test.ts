import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKycDocumentText } from '../apps/web/src/lib/kyc-ocr-parse';

test('lê o BI a partir do texto OCR da frente e do verso (MRZ)', () => {
  const text = [
    'REPUBLICA DE MOCAMBIQUE',
    'BILHETE DE IDENTIDADE',
    'IOME COMPLETO',
    '1OAO MANUEL SILVA',
    'DATA DE NASCIMENTO',
    '15/03/1990',
    'JUMERO DO BI',
    '110100123456',
    'DATA DE VALIDADE',
    '20/08/2030',
    'IDMZM1101001234567<<<<<<<<<<<<<<',
    '9003152M3008202MZM<<<<<<<<<<<<<6',
    'SILVA<<JOAO<MANUEL<<<<<<<<<<<<<<<<<',
  ].join('\n');

  assert.deepEqual(parseKycDocumentText(text), {
    nome: 'Joao Manuel Silva',
    numeroDoc: '110100123456',
    dataNascimento: '15/03/1990',
    dataValidade: '20/08/2030',
  });
});

test('lê apenas o verso com MRZ TD1', () => {
  const text = [
    'IDMZM1234567890<<<<<<<<<<<<<<<<<',
    '9003152M3008202MZM<<<<<<<<<<<<<6',
    'SILVA<<JOAO<MANUEL<<<<<<<<<<<<<<<<<',
  ].join('\n');

  assert.deepEqual(parseKycDocumentText(text), {
    nome: 'Joao Manuel Silva',
    numeroDoc: '123456789',
    dataNascimento: '15/03/1990',
    dataValidade: '20/08/2030',
  });
});

test('preserva acentos e ignora NOME DO PAI no verso', () => {
  const text = [
    'REPÚBLICA DE MOÇAMBIQUE',
    'BILHETE DE IDENTIDADE',
    'NOME COMPLETO',
    'JOSÉ ANTÓNIO MACUÁCUA',
    'DATA DE NASCIMENTO 02-11-1985',
    'NÚMERO DO BI: 010203040506',
    'DATA DE VALIDADE',
    '05.01.2031',
    'NOME DO PAI',
    'ANTÓNIO JOSÉ MACUÁCUA',
  ].join('\n');

  assert.deepEqual(parseKycDocumentText(text), {
    nome: 'José António Macuácua',
    numeroDoc: '010203040506',
    dataNascimento: '02/11/1985',
    dataValidade: '05/01/2031',
  });
});

test('devolve campos vazios quando não há texto legível', () => {
  assert.deepEqual(parseKycDocumentText(''), {
    nome: null,
    numeroDoc: null,
    dataNascimento: null,
    dataValidade: null,
  });
});
