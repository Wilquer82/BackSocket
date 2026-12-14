const test = require('node:test');
const assert = require('node:assert');
const { encryptText, decryptText, authenticateMuse } = require('./museApi');

test('criptografa e descriptografa no formato do front', () => {
  const { ciphertext, iv } = encryptText('senha-da-sala-123', 'familia', 'Olá, sala dos 4!');
  assert.strictEqual(decryptText('senha-da-sala-123', 'familia', { ciphertext, iv }), 'Olá, sala dos 4!');
});

test('senha errada não lê a mensagem', () => {
  const { ciphertext, iv } = encryptText('senha-da-sala-123', 'familia', 'segredo');
  assert.strictEqual(decryptText('outra-senha-456', 'familia', { ciphertext, iv }), '[mensagem protegida por outra senha]');
});

test('autentica cada Muse pela própria chave', () => {
  const cfg = { keys: { Stark: 'chave-stark', 'Muse da Silmara': 'chave-silmara' } };
  assert.strictEqual(authenticateMuse(cfg, { headers: { 'x-api-key': 'chave-stark' } }), 'Stark');
  assert.strictEqual(authenticateMuse(cfg, { headers: { 'x-api-key': 'chave-silmara' } }), 'Muse da Silmara');
  assert.strictEqual(authenticateMuse(cfg, { headers: { 'x-api-key': 'errada' } }), null);
  assert.strictEqual(authenticateMuse(cfg, { headers: {} }), null);
});
