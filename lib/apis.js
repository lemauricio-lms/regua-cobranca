// Integrações externas. O Asaas está travado no sandbox de propósito.
const ASAAS = 'https://api-sandbox.asaas.com/v3';

async function json(url, opcoes = {}) {
  const r = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(opcoes.timeout || 10000) });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detalhe = corpo?.errors?.map((e) => e.description).join('; ') || corpo?.error?.message || '';
    throw new Error(`HTTP ${r.status} em ${new URL(url).host} ${detalhe}`.trim());
  }
  return corpo;
}

export async function consultarSelic() {
  const [ultimo] = await json('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json');
  const anual = Number(ultimo.valor);
  return { selic_ao_ano_pct: anual, equivalente_ao_mes_pct: +(((1 + anual / 100) ** (1 / 12) - 1) * 100).toFixed(3), fonte: 'Banco Central, SGS 432' };
}

export async function consultarFeriados(ano) {
  const lista = await json(`https://brasilapi.com.br/api/feriados/v1/${ano}`);
  return lista.map((f) => f.date);
}

function asaas(caminho, { method = 'GET', body } = {}) {
  return json(`${ASAAS}${caminho}`, {
    method,
    headers: { access_token: process.env.ASAAS_API_KEY, 'User-Agent': 'regua-case/1.0', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    timeout: 20000,
  });
}

export async function criarCobranca({ devedor, ref, total, parcelas, vencimento }) {
  // Idempotência: clicar duas vezes não gera duas cobranças.
  const existente = await asaas(`/payments?externalReference=${encodeURIComponent(ref)}`);
  if (existente.data?.length) return { ...existente.data[0], reaproveitada: true };

  const clientes = await asaas(`/customers?externalReference=${devedor.id}`);
  const cliente = clientes.data?.[0] || await asaas('/customers', {
    method: 'POST',
    body: { name: devedor.nome, cpfCnpj: devedor.cpf, externalReference: devedor.id, notificationDisabled: true },
  });
  const base = { customer: cliente.id, dueDate: vencimento, externalReference: ref, description: `Acordo ${devedor.id} (teste)` };
  const body = parcelas > 1
    ? { ...base, billingType: 'BOLETO', installmentCount: parcelas, totalValue: total }
    : { ...base, billingType: 'UNDEFINED', value: total };
  return asaas('/payments', { method: 'POST', body });
}

export const consultarPagamento = (id) => asaas(`/payments/${id}`);
export const consultarParcelas = (id) => asaas(`/installments/${encodeURIComponent(id)}/payments`);
export const simularPagamento = (p, data) => asaas(`/payments/${p.id}/receiveInCash`, {
  method: 'POST', body: { paymentDate: data, value: p.value, notifyCustomer: false },
});

export function chamarClaude(corpo) {
  return json('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
    timeout: 90000,
  });
}
