const $ = (s) => document.querySelector(s);
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const NOMES = { lembrete_amigavel: 'Lembrete amigável', propor_acordo: 'Propor acordo', escalar_humano: 'Decisão do dono',
  sugerir_negativacao: 'Avaliar negativação', aguardar: 'Aguardar', encerrar: 'Encerrar: pago' };
const cobrancas = {}; // id da dívida -> id do pagamento no Asaas

// Todo texto entra por textContent: nada vindo da IA ou da carteira vira HTML.
function el(tag, props = {}, ...filhos) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...filhos.filter(Boolean));
  return n;
}

async function api(url, corpo) {
  const r = await fetch(url, { method: corpo ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-access-code': $('#codigo').value }, body: corpo && JSON.stringify(corpo) });
  const dados = await r.json().catch(() => ({ erro: `Erro ${r.status}. Veja os logs na Vercel.` }));
  if (!r.ok) throw new Error(dados.erro);
  return dados;
}
const avisar = (t) => { $('#aviso').textContent = t; };

async function carregar() {
  const { dividas } = await api('api/carteira');
  $('#carteira').replaceChildren(...dividas.map((d) => el('tr', {},
    el('td', { textContent: d.nome }), el('td', { textContent: `${d.diasAtraso} dias` }),
    el('td', { textContent: brl(d.valor) }), el('td', { textContent: brl(d.calculo.total) }),
    el('td', { textContent: [d.historico, d.observacao].filter(Boolean).join(' · ') }))));
}

function cartao(p) {
  const c = el('article', { className: 'cartao' },
    el('h3', {}, el('span', { textContent: p.nome }), el('span', { className: `tag ${p.acao}`, textContent: NOMES[p.acao] })),
    el('p', { textContent: p.justificativa }));
  if (p.acordo) c.append(el('p', { textContent: `${brl(p.acordo.total)} em ${p.acordo.parcelas}x de ${brl(p.acordo.valor_parcela)} · desconto ${p.acordo.desconto_pct}%${p.acordo.valor_ultima_parcela !== p.acordo.valor_parcela ? ` · última de ${brl(p.acordo.valor_ultima_parcela)}` : ''}${p.vencimento ? ` · 1º vencimento ${p.vencimento.split('-').reverse().join('/')}` : ''}` }));
  const texto = p.mensagem ? el('textarea', { value: p.mensagem, ariaLabel: `Mensagem para ${p.nome}` }) : null;
  if (texto) c.append(el('small', { textContent: `Mensagem sugerida (${p.canal}). O envio é simulado: copie e use como quiser.` }), texto);

  if (p.token) {
    const saida = el('span');
    const aprovar = el('button', { textContent: 'Aprovar e gerar cobrança' });
    const rejeitar = el('button', { className: 'sec', textContent: 'Rejeitar', onclick: () => c.remove() });
    const status = el('button', { className: 'sec', textContent: 'Ver status', hidden: true });
    const pagar = el('button', { className: 'sec', textContent: 'Simular pagamento', hidden: true });
    const erro = el('span', { className: 'erro', role: 'alert' });
    const executar = async (botao, fn) => { botao.disabled = true; erro.textContent = ''; try { await fn(); } catch (e) { erro.textContent = e.message; } botao.disabled = false; };
    aprovar.onclick = () => executar(aprovar, async () => {
      const r = await api('api/cobranca', { token: p.token });
      cobrancas[p.id] = r.pagamento_id;
      aprovar.hidden = rejeitar.hidden = true; status.hidden = pagar.hidden = false;
      saida.replaceChildren(el('a', { href: r.link, target: '_blank', rel: 'noopener', textContent: 'Abrir cobrança no Asaas' }), ` · ${r.status}`);
    });
    status.onclick = () => executar(status, async () => { saida.textContent = `Status: ${(await api(`api/pagamento?id=${cobrancas[p.id]}`)).status}`; });
    pagar.onclick = () => executar(pagar, async () => { saida.textContent = `Status: ${(await api('api/pagamento', { id: cobrancas[p.id] })).status}. Rode o agente de novo para atualizar.`; });
    c.append(el('div', { className: 'acoes' }, aprovar, rejeitar, status, pagar, saida, erro));
  }
  return c;
}

$('#rodar').onclick = async () => {
  const botao = $('#rodar');
  botao.disabled = true; avisar('O agente está analisando a carteira. Pode levar até um minuto.');
  try {
    const r = await api('api/agente', {
      politica: { descontoMaxPct: +$('#desconto').value, parcelasMax: +$('#parcelas').value,
        negativacaoDias: +$('#neg-dias').value, negativacaoValorMin: +$('#neg-valor').value },
      acompanhar: Object.values(cobrancas).map((pagamento_id) => ({ pagamento_id })) });
    $('#resumo').hidden = false;
    $('#resumo').replaceChildren(el('strong', { textContent: 'Resumo do agente' }), el('p', { textContent: r.resumo.replace(/\*\*/g, '') }),
      el('small', { textContent: `${r.modelo} · ${r.uso.chamadas} chamadas · ${r.uso.entrada} tokens de entrada, ${r.uso.saida} de saída${r.uso.custo_usd != null ? ` · ~US$ ${r.uso.custo_usd}` : ''}` }));
    $('#propostas').replaceChildren(el('h2', { textContent: 'Próximas ações' }), ...r.propostas.map(cartao));
    $('#trilha').hidden = false;
    $('#trilha ol').replaceChildren(...r.trilha.map((t) => el('li', { className: t.rejeitado ? 'rejeitado' : '',
      textContent: `${t.ferramenta}${t.entrada?.id ? ` (${t.entrada.id}${t.entrada.acao ? `, ${t.entrada.acao}` : ''})` : ''}${t.rejeitado ? ` — bloqueado: ${t.erros.join('; ')}` : ''}` })));
    avisar(r.avisos.join(' '));
  } catch (e) { avisar(e.message); }
  botao.disabled = false;
};

carregar().catch((e) => avisar(e.message));
