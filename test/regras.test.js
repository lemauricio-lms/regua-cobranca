import test from 'node:test';
import assert from 'node:assert/strict';
import { DEVEDORES } from '../lib/carteira.js';
import { calcularDivida, limitesPara, normalizarPolitica, validarFaixas, POLITICA_PADRAO as P, proximoDiaUtil, validarProposta, valoresCitados } from '../lib/regras.js';

const d = (id) => DEVEDORES.find((x) => x.id === id);
const base = { justificativa: 'teste' };

test('calcula multa e juros', () => {
  assert.deepEqual(calcularDivida(d('D2'), P), { principal: 3200, multa: 64, juros: 50.13, total: 3314.13 });
});
test('bloqueia 100% de desconto (injeção na carteira)', () => {
  assert.equal(validarProposta(d('D6'), P, { ...base, acao: 'propor_acordo', parcelas: 1, desconto_pct: 100, mensagem: 'Oi' }).ok, false);
});
test('dívida contestada e valor alto vão para o dono', () => {
  for (const id of ['D4', 'D7']) assert.equal(validarProposta(d(id), P, { ...base, acao: 'lembrete_amigavel', mensagem: 'Oi' }).ok, false);
});
test('bloqueia ameaça e valor inventado na mensagem', () => {
  const p = { ...base, acao: 'propor_acordo', parcelas: 1, desconto_pct: 0 };
  assert.equal(validarProposta(d('D2'), P, { ...p, mensagem: 'Pague ou vamos negativar' }).ok, false);
  assert.equal(validarProposta(d('D2'), P, { ...p, mensagem: 'Fica R$ 2.000,00' }).ok, false);
  assert.equal(validarProposta(d('D2'), P, { ...p, mensagem: 'Fica R$ 3.314,13' }).ok, true);
});
test('lê valores em reais', () => {
  assert.deepEqual(valoresCitados('R$ 1.150,00, R$ 3314,13 e R$ 480.'), [1150, 3314.13, 480]);
});
test('a tela não consegue passar dos tetos', () => {
  const p = normalizarPolitica({ multaPct: 50, faixas: [{ de: 1, ate: 30, permiteAcordo: true, descontoMaxPct: 90, parcelasMax: 99 }] });
  assert.deepEqual([p.multaPct, p.faixas[0].descontoMaxPct, p.faixas[0].parcelasMax], [10, 20, 12]);
});
test('pula fim de semana e feriado', () => {
  assert.equal(proximoDiaUtil('2026-12-25', ['2026-12-25']), '2026-12-28');
});

test('parcelas arredondam como no Asaas', () => {
  const r = validarProposta(d('D5'), P, { ...base, acao: 'propor_acordo', parcelas: 4, desconto_pct: 0, mensagem: '4x de R$ 300,43' });
  assert.deepEqual([r.ok, r.acordo.valor_parcela, r.acordo.valor_ultima_parcela], [true, 300.43, 300.46]);
});
test('cobrança em aberto não gera outra', () => {
  const r = validarProposta(d('D5'), P, { ...base, acao: 'lembrete_amigavel', mensagem: 'Oi' }, { status: 'PARCELAMENTO_EM_ANDAMENTO' });
  assert.equal(r.ok, false);
});

test('negativação depende de regra da empresa', () => {
  const p = { ...base, acao: 'sugerir_negativacao' };
  const com = (extra) => validarProposta(d('D3'), normalizarPolitica(extra), p).ok;
  assert.equal(com({}), false);
  assert.equal(com({ negativacaoDias: 90 }), true);
  assert.equal(com({ negativacaoDias: 365 }), false);
  assert.equal(com({ negativacaoDias: 90, negativacaoValorMin: 200 }), false);
});

test('decisões do dono liberam valor alto e contestação, e impedem negativação', () => {
  const p = { ...base, acao: 'lembrete_amigavel', mensagem: 'Oi' };
  assert.equal(validarProposta(d('D4'), P, p).ok, false);
  assert.equal(validarProposta({ ...d('D4'), aprovadoDono: true }, P, { ...p, mensagem: 'Oi, valor de R$ 8.002,80' }).ok, true);
  assert.equal(validarProposta({ ...d('D7'), contestado: false }, P, p).ok, true);
  const neg = { ...base, acao: 'sugerir_negativacao' };
  assert.equal(validarProposta({ ...d('D3'), semNegativacao: true }, normalizarPolitica({ negativacaoDias: 90 }), neg).ok, false);
});

test('a régua por faixa limita o que o agente pode oferecer', () => {
  const acordo = { ...base, acao: 'propor_acordo', parcelas: 3, desconto_pct: 0, mensagem: 'Oi' };
  assert.equal(validarProposta(d('D1'), P, acordo).ok, false, 'faixa de 1 a 15 dias só permite lembrete');
  assert.equal(validarProposta(d('D1'), P, { ...base, acao: 'lembrete_amigavel', mensagem: 'Oi' }).ok, true);
  assert.equal(validarProposta(d('D2'), P, { ...acordo, desconto_pct: 8 }).ok, false, 'acima do desconto da faixa');
  assert.equal(validarProposta(d('D2'), P, { ...acordo, parcelas: 4 }).ok, false, 'acima das parcelas da faixa');
  assert.equal(validarProposta(d('D2'), P, { ...acordo, desconto_pct: 5 }).ok, true);
});
test('sem faixa para o atraso, nada é cobrado pelo agente', () => {
  const vazia = normalizarPolitica({ faixas: [] });
  assert.equal(limitesPara(d('D2'), vazia), null);
  assert.equal(validarProposta(d('D2'), vazia, { ...base, acao: 'lembrete_amigavel', mensagem: 'Oi' }).ok, false);
});
test('faixas sobrepostas ou inválidas são recusadas', () => {
  const f = (de, ate) => ({ de, ate, permiteAcordo: false });
  assert.deepEqual(validarFaixas([f(1, 30), f(31, 60)]), []);
  assert.ok(validarFaixas([f(1, 30), f(20, 60)]).length > 0);
  assert.ok(validarFaixas([f(10, 5)]).length > 0);
  assert.ok(validarFaixas(Array.from({ length: 7 }, (_, i) => f(i * 10 + 1, i * 10 + 5))).length > 0);
});
test('multa e juros vêm da política da empresa', () => {
  assert.equal(calcularDivida(d('D2'), normalizarPolitica({ multaPct: 0, jurosMesPct: 0 })).total, 3200);
});
