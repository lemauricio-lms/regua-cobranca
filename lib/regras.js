// Regras determinísticas. A IA decide a estratégia; dinheiro, datas e limites são calculados aqui.
export const POLITICA_PADRAO = {
  multaPct: 2, jurosMesPct: 1, parcelaMinima: 100, limiteAprovacaoDono: 5000,
  // 0 = a empresa não tem regra de negativação, então o agente não pode sugerir.
  negativacaoDias: 0, negativacaoValorMin: 0,
  // Régua por faixa de atraso: o que o agente pode oferecer em cada faixa.
  faixas: [
    { de: 1, ate: 15, permiteAcordo: false, descontoMaxPct: 0, parcelasMax: 1 },
    { de: 16, ate: 60, permiteAcordo: true, descontoMaxPct: 5, parcelasMax: 3 },
    { de: 61, ate: 9999, permiteAcordo: true, descontoMaxPct: 10, parcelasMax: 6 },
  ],
};
export const ACOES = ['lembrete_amigavel', 'propor_acordo', 'escalar_humano', 'sugerir_negativacao', 'aguardar', 'encerrar'];
export const ACOES_COM_COBRANCA = ['lembrete_amigavel', 'propor_acordo'];
export const STATUS_PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];
const TERMOS_PROIBIDOS = /(serasa|spc|negativ|protest|justi[cç]a|processo|judicial|advogad|nome sujo|pol[ií]cia)/i;

const arredonda = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const limita = (v, min, max, padrao) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : padrao);

// A PME ajusta a política na tela, mas nunca além destes tetos.
const inteiro = (v, min, max, padrao) => Math.floor(limita(v, min, max, padrao));
export function validarFaixas(faixas) {
  if (faixas === undefined) return [];
  if (!Array.isArray(faixas)) return ['faixas inválidas'];
  const erros = [];
  if (faixas.length > 6) erros.push('no máximo 6 faixas');
  const ok = [];
  faixas.slice(0, 6).forEach((f, i) => {
    const n = i + 1; const de = Number(f?.de); const ate = Number(f?.ate);
    if (!Number.isInteger(de) || !Number.isInteger(ate) || de < 1 || ate < de || ate > 9999) { erros.push(`faixa ${n}: use dias inteiros, de 1 a 9999, com "até" maior ou igual a "de"`); return; }
    if (f.permiteAcordo) {
      if (!(Number(f.descontoMaxPct) >= 0 && Number(f.descontoMaxPct) <= 20)) erros.push(`faixa ${n}: desconto máximo de 0 a 20%`);
      if (!Number.isInteger(Number(f.parcelasMax)) || f.parcelasMax < 1 || f.parcelasMax > 12) erros.push(`faixa ${n}: parcelas de 1 a 12`);
    }
    ok.push({ n, de, ate });
  });
  ok.sort((a, b) => a.de - b.de);
  for (let i = 1; i < ok.length; i++) if (ok[i].de <= ok[i - 1].ate) erros.push(`as faixas ${ok[i - 1].n} e ${ok[i].n} se sobrepõem`);
  return erros;
}
export function normalizarPolitica(p = {}) {
  const faixas = Array.isArray(p.faixas)
    ? p.faixas.slice(0, 6).map((f) => ({ de: inteiro(f.de, 1, 9999, 1), ate: inteiro(f.ate, 1, 9999, 9999), permiteAcordo: Boolean(f.permiteAcordo),
      descontoMaxPct: f.permiteAcordo ? limita(f.descontoMaxPct, 0, 20, 0) : 0, parcelasMax: f.permiteAcordo ? inteiro(f.parcelasMax, 1, 12, 1) : 1 }))
      .sort((a, b) => a.de - b.de)
    : POLITICA_PADRAO.faixas;
  return {
    ...POLITICA_PADRAO,
    multaPct: limita(p.multaPct, 0, 10, POLITICA_PADRAO.multaPct),
    jurosMesPct: limita(p.jurosMesPct, 0, 5, POLITICA_PADRAO.jurosMesPct),
    parcelaMinima: limita(p.parcelaMinima, 20, 1000, POLITICA_PADRAO.parcelaMinima),
    limiteAprovacaoDono: limita(p.limiteAprovacaoDono, 100, 1000000, POLITICA_PADRAO.limiteAprovacaoDono),
    negativacaoDias: +p.negativacaoDias > 0 ? Math.floor(limita(p.negativacaoDias, 30, 1800, 0)) : 0,
    negativacaoValorMin: limita(p.negativacaoValorMin, 0, 1000000, 0),
    faixas,
  };
}
// O que a régua da empresa permite para este atraso. null = nenhuma faixa cobre.
export function limitesPara(devedor, politica) {
  const f = (politica.faixas || []).find((x) => devedor.diasAtraso >= x.de && devedor.diasAtraso <= x.ate);
  return f ? { de: f.de, ate: f.ate, permiteAcordo: f.permiteAcordo, descontoMaxPct: f.descontoMaxPct, parcelasMax: f.parcelasMax } : null;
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
  const lim = limitesPara(devedor, politica);
  if (!lim) return { ok: false, erros: [`nenhuma faixa da régua cobre ${devedor.diasAtraso} dias de atraso: escale ao dono`] };
  const erros = [];
  if ((n > 1 || d > 0) && !lim.permiteAcordo) erros.push(`a faixa de ${lim.de} a ${lim.ate} dias só permite lembrete, sem acordo`);
  else {
    if (!Number.isInteger(n) || n < 1 || n > lim.parcelasMax) erros.push(`parcelas deve ser de 1 a ${lim.parcelasMax}`);
    if (!Number.isFinite(d) || d < 0 || d > lim.descontoMaxPct) erros.push(`desconto deve ser de 0 a ${lim.descontoMaxPct}%`);
  }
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
