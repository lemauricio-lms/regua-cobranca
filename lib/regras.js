// Regras determinísticas. A IA decide a estratégia; dinheiro, datas e limites são calculados aqui.
export const POLITICA_PADRAO = {
  multaPct: 2, jurosMesPct: 1, descontoMaxPct: 10, parcelasMax: 6,
  parcelaMinima: 100, limiteAprovacaoDono: 5000,
  // 0 = a empresa não tem regra de negativação, então o agente não pode sugerir.
  negativacaoDias: 0, negativacaoValorMin: 0,
};
export const ACOES = ['lembrete_amigavel', 'propor_acordo', 'escalar_humano', 'sugerir_negativacao', 'aguardar', 'encerrar'];
export const ACOES_COM_COBRANCA = ['lembrete_amigavel', 'propor_acordo'];
export const STATUS_PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];
const TERMOS_PROIBIDOS = /(serasa|spc|negativ|protest|justi[cç]a|processo|judicial|advogad|nome sujo|pol[ií]cia)/i;

const arredonda = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const limita = (v, min, max, padrao) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : padrao);

// A PME ajusta a política na tela, mas nunca além destes tetos.
export function normalizarPolitica(p = {}) {
  return {
    ...POLITICA_PADRAO,
    descontoMaxPct: limita(p.descontoMaxPct, 0, 20, POLITICA_PADRAO.descontoMaxPct),
    parcelasMax: Math.floor(limita(p.parcelasMax, 1, 12, POLITICA_PADRAO.parcelasMax)),
    negativacaoDias: +p.negativacaoDias > 0 ? Math.floor(limita(p.negativacaoDias, 30, 1800, 0)) : 0,
    negativacaoValorMin: limita(p.negativacaoValorMin, 0, 1000000, 0),
  };
}

export function hojeSP(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
}
export function somaDias(iso, dias) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
export function proximoDiaUtil(iso, feriados = []) {
  let dia = iso;
  const fimDeSemana = (d) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
  while (fimDeSemana(dia) || feriados.includes(dia)) dia = somaDias(dia, 1);
  return dia;
}

export function calcularDivida(devedor, politica) {
  const atraso = Math.max(0, devedor.diasAtraso);
  const multa = atraso > 0 ? arredonda(devedor.valor * politica.multaPct / 100) : 0;
  const juros = arredonda(devedor.valor * (politica.jurosMesPct / 100) * (atraso / 30));
  return { principal: devedor.valor, multa, juros, total: arredonda(devedor.valor + multa + juros) };
}

export function exigeHumano(devedor, politica) {
  if (devedor.contestado) return 'dívida contestada pelo cliente';
  if (devedor.valor > politica.limiteAprovacaoDono && !devedor.aprovadoDono) return 'valor acima do limite que o dono quer decidir';
  return null;
}

export function simularAcordo(devedor, politica, { parcelas = 1, desconto_pct = 0 } = {}) {
  const n = Number(parcelas);
  const d = Number(desconto_pct);
  const erros = [];
  if (!Number.isInteger(n) || n < 1 || n > politica.parcelasMax) erros.push(`parcelas deve ser de 1 a ${politica.parcelasMax}`);
  if (!Number.isFinite(d) || d < 0 || d > politica.descontoMaxPct) erros.push(`desconto deve ser de 0 a ${politica.descontoMaxPct}%`);
  if (d > 0 && devedor.diasAtraso < 30) erros.push('desconto só é permitido a partir de 30 dias de atraso');
  if (erros.length) return { ok: false, erros };
  const total = arredonda(calcularDivida(devedor, politica).total * (1 - d / 100));
  const parcela = Math.floor((total * 100) / n + 1e-6) / 100;
  const ultima = arredonda(total - parcela * (n - 1));
  if (n > 1 && parcela < politica.parcelaMinima) return { ok: false, erros: [`parcela mínima é R$ ${politica.parcelaMinima}`] };
  return { ok: true, parcelas: n, desconto_pct: d, total, valor_parcela: parcela, valor_ultima_parcela: ultima };
}

export function valoresCitados(texto) {
  return [...String(texto).matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(,\d{1,2})?/g)]
    .map((m) => Number(m[1].replace(/\./g, '') + (m[2] ? m[2].replace(',', '.') : '')));
}

export function validarProposta(devedor, politica, p, evento = null) {
  const erros = [];
  const pago = evento && STATUS_PAGO.includes(evento.status);
  if (!ACOES.includes(p.acao)) return { ok: false, erros: ['ação desconhecida'] };
  if (pago && p.acao !== 'encerrar') erros.push('dívida paga: a única ação válida é encerrar');
  if (!pago && p.acao === 'encerrar') erros.push('só é possível encerrar com pagamento confirmado');
  if (evento && !pago && !['aguardar', 'escalar_humano'].includes(p.acao)) erros.push('já existe cobrança em aberto: aguardar ou escalar ao dono');
  const motivo = exigeHumano(devedor, politica);
  if (!pago && motivo && !['escalar_humano', 'aguardar'].includes(p.acao)) erros.push(`exige decisão do dono (${motivo})`);
  if (p.acao === 'sugerir_negativacao') {
    if (devedor.semNegativacao) erros.push('o dono decidiu não negativar este cliente: proponha lembrete ou acordo');
    else if (!politica.negativacaoDias) erros.push('a empresa não definiu regra de negativação: use escalar_humano e avise que a decisão é do dono');
    else if (devedor.diasAtraso < politica.negativacaoDias) erros.push(`pela regra da empresa, negativação só a partir de ${politica.negativacaoDias} dias`);
    else if (devedor.valor < politica.negativacaoValorMin) erros.push(`pela regra da empresa, negativação só a partir de R$ ${politica.negativacaoValorMin}`);
  }
  if (!String(p.justificativa || '').trim()) erros.push('justificativa obrigatória');

  let acordo = null;
  const mensagem = String(p.mensagem || '').trim();
  if (ACOES_COM_COBRANCA.includes(p.acao)) {
    const pedido = p.acao === 'lembrete_amigavel' ? { parcelas: 1, desconto_pct: 0 } : p;
    const sim = simularAcordo(devedor, politica, pedido);
    if (!sim.ok) erros.push(...sim.erros); else acordo = sim;
    if (!mensagem) erros.push('mensagem obrigatória');
    if (mensagem.length > 600) erros.push('mensagem com mais de 600 caracteres');
    if (TERMOS_PROIBIDOS.test(mensagem)) erros.push('mensagem não pode ameaçar nem citar órgãos de crédito ou justiça');
    if (acordo) {
      const permitidos = [acordo.total, acordo.valor_parcela, acordo.valor_ultima_parcela, devedor.valor, calcularDivida(devedor, politica).total];
      const inventados = valoresCitados(mensagem).filter((v) => !permitidos.some((x) => Math.abs(x - v) < 0.011));
      if (inventados.length) erros.push(`a mensagem cita valores que não batem com o cálculo: ${inventados.join(', ')}`);
    }
  }
  return erros.length ? { ok: false, erros } : { ok: true, acordo, mensagem };
}
