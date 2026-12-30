'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const { conferir, portaValida } = require('../coletor/conferir');

test('aceita somente portas TCP inteiras entre 1 e 65535', () => {
  for (const p of [1, 80, 443, 65535]) assert.equal(portaValida(p), true);
  for (const p of [0, -1, 65536, 99999, 2.5, NaN, Infinity, '443', null, undefined]) {
    assert.equal(portaValida(p), false, String(p));
  }
});

test('ignora porta inválida de um candidato sem fazer requisição', async t => {
  const h = t.mock.method(http, 'request', () => { throw new Error('requisição indevida'); });
  const s = t.mock.method(https, 'request', () => { throw new Error('requisição indevida'); });
  for (const porta of [99999, -1, 65536, 2.5, '443']) {
    const r = await conferir({ ip: '8.8.8.8', porta }, { portas: [443] });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'porta inválida');
  }
  assert.equal(h.mock.callCount(), 0);
  assert.equal(s.mock.callCount(), 0);
});

test('porta ausente não permite portas inválidas da assinatura', async t => {
  const h = t.mock.method(http, 'request', () => { throw new Error('requisição indevida'); });
  const s = t.mock.method(https, 'request', () => { throw new Error('requisição indevida'); });
  const r = await conferir({ ip: '8.8.8.8', porta: 0 }, { portas: [99999, 0, -1, 65536] });
  assert.equal(r.ok, false);
  assert.equal(h.mock.callCount(), 0);
  assert.equal(s.mock.callCount(), 0);
});

test('mantém a conferência normal em portas válidas, sem tocar a rede', async t => {
  const { EventEmitter } = require('node:events');
  const chamadas = [];
  const requisicao = opcoes => {
    chamadas.push(opcoes.port);
    const req = new EventEmitter();
    req.end = () => req.emit('error', new Error('simulado'));
    return req;
  };
  t.mock.method(http, 'request', requisicao);
  t.mock.method(https, 'request', requisicao);
  await conferir({ ip: '8.8.8.8', porta: 0 }, { portas: [99999, 443, -1] });
  assert.deepEqual(chamadas, [443, 443]);
});
