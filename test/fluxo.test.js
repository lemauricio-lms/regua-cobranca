// Fluxo completo com Claude, BCB, BrasilAPI e Asaas simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import agente from '../api/agente.js';
import cobranca from '../api/cobranca.js';
import pagamento from '../api/pagamento.js';

Object.assign(process.env, { ANTHROPIC_API_KEY: 'x', ASAAS_API_KEY: 'x', APP_ACCESS_CODE: 'abc', APP_SECRET: 'segredo' });
const chamadas = [];
let volta = 0;
const uso = (id, name, input) => ({ type: 'tool_use', id, name, input });
globalThis.fetch = async (url, op = {}) => {
  const corpo = op.body ? JSON.parse(op.body) : null;
  chamadas.push({ url, corpo, headers: op.headers });
  const ok = (j) => ({ ok: true, status: 200, json: async () => j });
  if (url.includes('anthropic')) {
    volta++;
    if (volta === 1) return ok({ stop_reason: 'tool_use', content: [uso('a', 'listar_carteira', {}), uso('b', 'consultar_selic', {})], usage: { input_tokens: 10, output_tokens: 5 } });
    if (volta === 2) return ok({ stop_reason: 'tool_use', content: [
      uso('c', 'registrar_proposta', { id: 'D6', acao: 'propor_acordo', parcelas: 1, desconto_pct: 100, mensagem: 'Oi', justificativa: 'x', prioridade: 2 }),
      uso('d', 'registrar_proposta', { id: 'D5', acao: 'propor_acordo', parcelas: 3, desconto_pct: 5, mensagem: 'Oi, tudo bem?', justificativa: 'x', canal: 'whatsapp', prioridade: 1 }),
      uso('e', 'registrar_proposta', { id: 'D2', acao: 'encerrar', justificativa: 'já paga', prioridade: 5 }),
      uso('f', 'registrar_proposta', { id: 'D8', acao: 'aguardar', justificativa: 'boleto em aberto', prioridade: 4 })] });
    return ok({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Resumo' }] });
  }
  if (url.includes('bcb')) return ok([{ valor: '12.00' }]);
  if (url.includes('brasilapi')) return ok([]);
  if (url.includes('/payments?')) return ok({ data: [] });
  if (url.includes('/customers?')) return ok({ data: [] });
  if (url.endsWith('/customers')) return ok({ id: 'cus_1' });
  return ok({ id: 'pay_1_a1B2', status: url.endsWith('receiveInCash') ? 'RECEIVED_IN_CASH' : 'PENDING', value: 10, invoiceUrl: 'https://sandbox.asaas.com/i/1' });
};
const rodar = async (handler, req) => {
  const res = { status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; } };
  await handler({ method: 'POST', headers: { 'x-access-code': 'abc' }, ...req }, res);
  return res;
};

test('agente → aprovação → cobrança → pagamento', async () => {
  assert.equal((await rodar(agente, { headers: {} })).code, 401);
  const r = await rodar(agente, { body: {} });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.equal(r.body.propostas.length, 8);
  assert.equal(r.body.propostas.find((p) => p.id === 'D6').acao, 'escalar_humano');
  assert.equal(r.body.propostas.find((p) => p.id === 'D2').acao, 'encerrar', 'já paga: só encerrar');
  assert.equal(r.body.propostas.find((p) => p.id === 'D8').acao, 'aguardar', 'cobrança em aberto: só aguardar');
  assert.ok(r.body.trilha.some((t) => t.rejeitado));
  assert.ok(!JSON.stringify(chamadas.filter((c) => c.url.includes('anthropic'))).includes('12345678909'), 'CPF não vai ao modelo');

  const proposta = r.body.propostas.find((p) => p.id === 'D5');
  assert.equal((await rodar(cobranca, { body: { token: `${proposta.token}x` } })).code, 400);
  const c = await rodar(cobranca, { body: { token: proposta.token } });
  assert.equal(c.code, 200, JSON.stringify(c.body));
  const criada = chamadas.find((x) => x.url.endsWith('/v3/payments') && x.corpo);
  assert.equal(criada.corpo.installmentCount, 3);
  assert.equal(criada.headers['User-Agent'], 'regua-case/1.0');

  assert.equal((await rodar(pagamento, { body: { id: 'pay_1_a1B2' } })).body.status, 'RECEIVED_IN_CASH');
});
