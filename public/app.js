const $ = (s) => document.querySelector(s);
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso) => iso.split('-').reverse().join('/');
const ler = (loja, k, padrao) => { try { return JSON.parse(loja.getItem(k)) ?? padrao; } catch { return padrao; } };
const salvar = (loja, k, v) => { try { loja.setItem(k, JSON.stringify(v)); } catch { /* armazenamento indisponível */ } };
const PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];

const ACAO = {
  lembrete_amigavel: ['Lembrete amigável', 'azul'], propor_acordo: ['Propor acordo', 'azul'],
  escalar_humano: ['Precisa da sua decisão', 'ambar'], sugerir_negativacao: ['Avaliar negativação', 'verm'],
  aguardar: ['Aguardar o pagamento', 'cinza'], encerrar: ['Quitado', 'verde'] };
const GRUPOS = [
  ['pronto', 'Prontos para você aprovar', 'Revise a mensagem e aprove. Só então a cobrança é criada.'],
  ['decisao', 'Precisam da sua decisão', 'O agente não age sozinho nestes casos.'],
  ['andamento', 'Em andamento', 'Já existe cobrança: falta o cliente pagar.'],
  ['concluido', 'Concluídos', 'Nada mais a fazer.']];

const estado = { regras: null, padrao: null, regrasMudaram: false, codigo: ler(sessionStorage, 'codigo', ''), dividas: [], resultado: null, rodando: false, passo: 0,
  cobrancas: ler(sessionStorage, 'cobrancas', {}),
  decisoes: ler(sessionStorage, 'decisoes', {}), locais: ler(sessionStorage, 'locais', {}), limite: 5000 }; // id da dívida -> { pid, status, link, parcelas }

// Todo texto entra por textContent: nada vindo da IA ou da carteira vira HTML.
function el(tag, props = {}, ...filhos) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...filhos.filter((f) => f != null && f !== false));
  return n;
}
function aviso(texto) {
  const t = $('#toast'); t.textContent = texto; t.classList.add('on');
  clearTimeout(aviso.t); aviso.t = setTimeout(() => t.classList.remove('on'), 2200);
}
async function api(url, corpo) {
  const r = await fetch(url, { method: corpo ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-access-code': estado.codigo }, body: corpo && JSON.stringify(corpo) });
  const dados = await r.json().catch(() => ({ erro: `Algo deu errado (erro ${r.status}). Tente de novo em instantes.` }));
  if (!r.ok) throw Object.assign(new Error(dados.erro || 'Algo deu errado.'), { status: r.status });
  return dados;
}

// ---------- Regras de cobrança (modal) ----------
const regrasPadrao = (pol) => ({ multaPct: pol.multaPct, jurosMesPct: pol.jurosMesPct, parcelaMinima: pol.parcelaMinima,
  limiteAprovacaoDono: pol.limiteAprovacaoDono, negativacaoAtiva: false, negativacaoDias: 90, negativacaoValorMin: 0,
  faixas: structuredClone(pol.faixas) });
function politica() {
  const r = estado.regras;
  return { multaPct: +r.multaPct, jurosMesPct: +r.jurosMesPct, parcelaMinima: +r.parcelaMinima, limiteAprovacaoDono: +r.limiteAprovacaoDono,
    negativacaoDias: r.negativacaoAtiva ? Math.max(30, +r.negativacaoDias || 90) : 0, negativacaoValorMin: r.negativacaoAtiva ? +r.negativacaoValorMin || 0 : 0,
    faixas: r.faixas.map((f) => ({ de: +f.de, ate: +f.ate, permiteAcordo: !!f.permiteAcordo, descontoMaxPct: +f.descontoMaxPct, parcelasMax: +f.parcelasMax })) };
}
function atualizarBarra() {
  const r = estado.regras; if (!r) return; const n = r.faixas.length;
  $('#regras-resumo').textContent = `${n} ${n === 1 ? 'faixa' : 'faixas'} de atraso · multa ${r.multaPct}% · juros ${r.jurosMesPct}% ao mês · ${r.negativacaoAtiva ? `negativa após ${r.negativacaoDias} dias` : 'sem negativação'}`;
}
function validarRegras(r) {
  const erros = []; const faixa = (v, min, max) => v !== '' && Number.isFinite(+v) && +v >= min && +v <= max;
  if (!faixa(r.multaPct, 0, 10)) erros.push('Multa: de 0 a 10%.');
  if (!faixa(r.jurosMesPct, 0, 5)) erros.push('Juros: de 0 a 5% ao mês.');
  if (!faixa(r.parcelaMinima, 20, 1000)) erros.push('Parcela mínima: de R$ 20 a R$ 1.000.');
  if (!faixa(r.limiteAprovacaoDono, 100, 1000000)) erros.push('Limite de aprovação do dono: a partir de R$ 100.');
  if (r.negativacaoAtiva && !faixa(r.negativacaoDias, 30, 1800)) erros.push('Negativação: de 30 a 1.800 dias.');
  if (r.faixas.length > 6) erros.push('No máximo 6 faixas.');
  const ok = [];
  r.faixas.forEach((f, i) => {
    const n = i + 1; const de = +f.de; const ate = +f.ate;
    if (!Number.isInteger(de) || !Number.isInteger(ate) || de < 1 || ate < de || ate > 9999) { erros.push(`Faixa ${n}: dias inteiros, de 1 a 9999, com "até" maior ou igual a "de".`); return; }
    if (f.permiteAcordo) {
      if (!faixa(f.descontoMaxPct, 0, 20)) erros.push(`Faixa ${n}: desconto de 0 a 20%.`);
      if (!Number.isInteger(+f.parcelasMax) || +f.parcelasMax < 1 || +f.parcelasMax > 12) erros.push(`Faixa ${n}: parcelas de 1 a 12.`);
    }
    ok.push({ n, de, ate });
  });
  ok.sort((a, b) => a.de - b.de);
  for (let i = 1; i < ok.length; i++) if (ok[i].de <= ok[i - 1].ate) erros.push(`As faixas ${ok[i - 1].n} e ${ok[i].n} se sobrepõem.`);
  return erros;
}
function cobertura(r) {
  const fs = r.faixas.map((f) => [+f.de, +f.ate]).filter(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a).sort((a, b) => a[0] - b[0]);
  if (!fs.length) return 'Sem faixas: nenhuma cobrança é preparada pelo agente e todos os clientes vão para a sua decisão.';
  const buracos = []; let prox = 1;
  for (const [a, b] of fs) { if (a > prox) buracos.push(`${prox} a ${a - 1}`); prox = Math.max(prox, b + 1); }
  if (prox <= 9999) buracos.push(`${prox} a 9999`);
  return buracos.length ? `Atrasos sem faixa (${buracos.join(', ')} dias) vão para a sua decisão.` : 'Todos os atrasos têm uma faixa.';
}
function abrirRegras(inicial) {
  const r = structuredClone(inicial ?? estado.regras);
  const corpo = $('#corpo-regras'); const salvarBtn = $('#salvar-regras'); const cob = el('p', { className: 'nota', role: 'status' });
  const checar = () => { const e = validarRegras(r); $('#erros-regras').textContent = e.join(' '); salvarBtn.disabled = e.length > 0; cob.textContent = cobertura(r); };
  const campo = (chave, rotulo, props, ajuda) => {
    const i = el('input', { type: 'number', value: r[chave], ...props }); i.oninput = () => { r[chave] = i.value; checar(); };
    return el('label', {}, rotulo, i, ajuda ? el('small', { textContent: ajuda }) : null);
  };
  const faixas = el('div', { className: 'faixas' });
  const linha = (f, i) => {
    const num = (chave, rotulo, props) => { const x = el('input', { type: 'number', value: f[chave], ...props }); x.oninput = () => { f[chave] = x.value; checar(); }; return el('label', {}, rotulo, x); };
    const acordo = el('input', { type: 'checkbox', checked: f.permiteAcordo });
    const desc = num('descontoMaxPct', 'Desconto máx. (%)', { min: 0, max: 20, step: 0.5, disabled: !f.permiteAcordo });
    const parc = num('parcelasMax', 'Parcelas máx.', { min: 1, max: 12, disabled: !f.permiteAcordo });
    acordo.onchange = () => { f.permiteAcordo = acordo.checked; desc.querySelector('input').disabled = parc.querySelector('input').disabled = !acordo.checked; checar(); };
    return el('div', { className: 'faixa' }, el('strong', { textContent: `Faixa ${i + 1}` }),
      num('de', 'De (dias)', { min: 1 }), num('ate', 'Até (dias)', { min: 1, max: 9999 }),
      el('label', { className: 'check' }, acordo, 'Permite acordo'), desc, parc,
      el('button', { type: 'button', className: 'link', textContent: 'Excluir', onclick: () => { r.faixas.splice(i, 1); desenhar(); } }));
  };
  const desenhar = () => {
    faixas.replaceChildren(...r.faixas.map(linha),
      el('button', { type: 'button', className: 'sec', textContent: '+ Adicionar faixa', disabled: r.faixas.length >= 6, onclick: () => {
        const ult = Math.max(0, ...r.faixas.map((f) => +f.ate || 0)); const de = Math.min(ult + 1, 9999);
        r.faixas.push({ de, ate: Math.min(de + 29, 9999), permiteAcordo: false, descontoMaxPct: 0, parcelasMax: 1 }); desenhar(); } }));
    checar();
  };
  const neg = el('input', { type: 'checkbox', checked: r.negativacaoAtiva });
  const negCampos = el('div', { className: 'campos', hidden: !r.negativacaoAtiva }, campo('negativacaoDias', 'Negativar a partir de (dias)', { min: 30 }), campo('negativacaoValorMin', 'Valor mínimo da dívida (R$)', { min: 0 }));
  neg.onchange = () => { r.negativacaoAtiva = neg.checked; negCampos.hidden = !neg.checked; checar(); };
  corpo.replaceChildren(
    el('h3', { textContent: 'Régua por faixa de atraso' }),
    el('p', { className: 'ajuda', textContent: 'Em cada faixa você define o que o agente pode oferecer. Use 9999 em "até" para não ter limite. Desconto só vale a partir de 30 dias de atraso.' }),
    faixas, cob,
    el('h3', { textContent: 'Regras gerais' }),
    el('div', { className: 'campos' }, campo('multaPct', 'Multa por atraso (%)', { min: 0, max: 10, step: 0.1 }), campo('jurosMesPct', 'Juros (% ao mês)', { min: 0, max: 5, step: 0.1 }),
      campo('parcelaMinima', 'Parcela mínima (R$)', { min: 20 }, 'Abaixo disso o agente não parcela.'), campo('limiteAprovacaoDono', 'Valor que exige a sua decisão (R$)', { min: 100 }, 'Dívidas acima disso vão para você.')),
    el('label', { className: 'check' }, neg, 'Minha empresa negativa clientes inadimplentes'),
    el('p', { className: 'ajuda', textContent: 'Sem regra, o agente nunca sugere negativar: a decisão fica com você.' }), negCampos);
  desenhar();
  $('#padrao-regras').onclick = () => abrirRegras(regrasPadrao(estado.padrao));
  $('#form-regras').onsubmit = (e) => {
    e.preventDefault(); if (validarRegras(r).length) return;
    estado.regras = r; estado.limite = +r.limiteAprovacaoDono; salvar(localStorage, 'regras2', r); atualizarBarra(); $('#modal-regras').close();
    if (estado.resultado) { estado.regrasMudaram = true; renderTopo(); }
    aviso('Regras salvas. Analise a carteira de novo para aplicar.');
  };
  if (!$('#modal-regras').open) $('#modal-regras').showModal();
}
$('#abrir-regras').onclick = () => abrirRegras();
$('#fechar-regras').onclick = $('#cancelar-regras').onclick = () => $('#modal-regras').close();
$('#modal-regras').addEventListener('click', (e) => { if (e.target === $('#modal-regras')) $('#modal-regras').close(); });

// ---------- Entrada ----------
function mostrar(app) { $('#gate').hidden = app; $('#app').hidden = !app; $('#sair').hidden = !app; $('#recomecar').hidden = !app; }
function sair(msg = '') {
  estado.codigo = ''; salvar(sessionStorage, 'codigo', ''); mostrar(false); $('#erro-codigo').textContent = msg; $('#codigo').focus();
}
async function carregar() {
  const { dividas, politica: pol } = await api('api/carteira');
  estado.dividas = dividas; estado.padrao = pol; estado.limite = pol.limiteAprovacaoDono;
  const salvas = ler(localStorage, 'regras2', null);
  estado.regras = salvas && Array.isArray(salvas.faixas) ? salvas : regrasPadrao(pol);
  estado.limite = +estado.regras.limiteAprovacaoDono;
  atualizarBarra(); mostrar(true); renderTudo();
}
$('#form-codigo').onsubmit = async (e) => {
  e.preventDefault();
  estado.codigo = $('#codigo').value.trim(); $('#erro-codigo').textContent = '';
  const botao = e.submitter; botao.disabled = true;
  try { await carregar(); salvar(sessionStorage, 'codigo', estado.codigo); }
  catch (err) { sair(err.status === 401 ? 'Código incorreto. Confira o e-mail em que você o recebeu.' : err.message); }
  botao.disabled = false;
};
$('#sair').onclick = () => sair();
$('#recomecar').onclick = () => {
  for (const k of ['cobrancas', 'decisoes', 'locais']) { estado[k] = {}; salvar(sessionStorage, k, {}); }
  estado.resultado = null; estado.regrasMudaram = false; estado.rodando = false;
  renderTudo(); window.scrollTo({ top: 0, behavior: 'smooth' }); aviso('Demonstração reiniciada');
};

// ---------- Tela ----------
const soma = (xs) => xs.reduce((a, b) => a + b, 0);
function grupoDe(p) {
  const cb = estado.cobrancas[p.id];
  if (p.acao === 'sugerir_negativacao' && estado.locais[p.id]) return 'concluido';
  if (p.acao === 'encerrar' || (cb && PAGO.includes(cb.status) && !(cb.parcelas > 1))) return 'concluido';
  if (cb || p.acao === 'aguardar') return 'andamento';
  if (p.token) return 'pronto';
  return 'decisao';
}

function renderTopo() {
  const topo = $('#topo'); const r = estado.resultado;
  if (estado.rodando) {
    const passos = ['Lendo a carteira…', 'Consultando a Selic…', 'Simulando acordos…', 'Conferindo as regras da sua empresa…', 'Escrevendo as mensagens…'];
    topo.replaceChildren(el('div', { className: 'cartao hero' }, el('p', { className: 'girando', textContent: passos[estado.passo % passos.length] }),
      el('p', { className: 'ajuda', textContent: 'Isso leva até um minuto. Nada é enviado nem cobrado.' })));
    return;
  }
  const total = soma(estado.dividas.map((d) => d.calculo.total));
  if (!r) {
    topo.replaceChildren(el('div', { className: 'cartao hero' },
      el('h2', { textContent: `Você tem ${brl(total)} a receber de ${estado.dividas.length} clientes` }),
      el('p', { textContent: 'O agente olha cada cliente, sugere o próximo passo e escreve a mensagem. Você revisa e aprova. Nada é enviado ou cobrado sem o seu OK.' }),
      el('button', { className: 'prim grande', textContent: 'Analisar minha carteira', onclick: rodar })));
    return;
  }
  const por = (g) => r.propostas.filter((p) => grupoDe(p) === g);
  const prontos = por('pronto');
  const linhas = r.resumo.replace(/\*\*/g, '').split('\n').map((l) => l.replace(/^[-•*\d.\s]+/, '').trim()).filter(Boolean);
  topo.replaceChildren(el('div', { className: 'cartao hero' },
    estado.regrasMudaram ? el('p', { className: 'aviso-info', textContent: 'Você mudou as regras. Analise de novo para aplicar.' }) : null,
    el('h2', { textContent: prontos.length ? `${prontos.length} ${prontos.length === 1 ? 'cobrança pronta' : 'cobranças prontas'} para você aprovar` : 'Análise concluída' }),
    el('div', { className: 'kpis' },
      kpi(brl(soma(prontos.map((p) => p.acordo?.total || 0))), 'em cobranças prontas'),
      kpi(String(por('decisao').length), 'precisam da sua decisão'),
      kpi(String(por('andamento').length), 'em andamento'),
      kpi(String(por('concluido').length), 'concluídos')),
    linhas.length ? el('p', { className: 'comece-titulo', textContent: 'Por onde começar' }) : null,
    linhas.length ? el('ul', { className: 'comece' }, ...linhas.map((l) => el('li', { textContent: l }))) : null,
    el('p', { className: 'ajuda', textContent: 'Você mexeu nas regras ou algo mudou? ' }, el('button', { className: 'link', textContent: 'Analisar de novo', onclick: rodar }))));
}
const kpi = (n, t) => el('div', { className: 'kpi' }, el('strong', { textContent: n }), el('span', { textContent: t }));

function renderLista() {
  const lista = $('#lista'); const r = estado.resultado;
  if (estado.rodando) { lista.replaceChildren(...[1, 2, 3].map(() => el('div', { className: 'esqueleto' }))); return; }
  if (!r) {
    lista.replaceChildren(el('div', { className: 'grupo' }, el('h2', {}, 'Sua carteira ', el('span', { className: 'contagem', textContent: estado.dividas.length }))),
      el('div', { className: 'carteira' }, ...estado.dividas.map((d) => cartao(d, null))));
    return;
  }
  const colunas = GRUPOS.map(([g, titulo, sub]) => {
    const itens = r.propostas.filter((p) => grupoDe(p) === g);
    return el('section', { className: `coluna ${g}`, ariaLabel: titulo },
      el('header', { className: 'col-topo' }, el('h2', {}, titulo, ' ', el('span', { className: 'contagem', textContent: itens.length })), el('p', { textContent: sub })),
      ...(itens.length ? itens.map((p) => cartao(estado.dividas.find((d) => d.id === p.id), p)) : [el('p', { className: 'vazio', textContent: 'Nenhum cliente aqui.' })]));
  });
  lista.replaceChildren(el('div', { className: 'quadro' }, ...colunas));
}

// Decisões do dono para os casos que o agente não resolve sozinho.
function decisao(d, p) {
  const tipo = d.contestado ? 'contestada' : p.acao === 'sugerir_negativacao' ? 'negativacao' : 'valor';
  const textos = {
    contestada: 'O cliente contesta esta dívida. Converse com ele primeiro. Se ficar resolvido, o agente prepara a cobrança.',
    valor: `Valor acima do seu limite de ${brl(estado.limite)}. Você decide se o agente pode preparar a cobrança.`,
    negativacao: 'Sua regra de negativação foi atingida. Você decide: negativar ou tentar um acordo antes. Nada é enviado sem o seu OK.' };
  const decidir = (valor) => { estado.decisoes[d.id] = valor; salvar(sessionStorage, 'decisoes', estado.decisoes); aviso('Decisão registrada. Analisando de novo…'); rodar(); };
  const zap = el('a', { className: 'btn sec', target: '_blank', rel: 'noopener', textContent: 'Falar no WhatsApp',
    href: `https://wa.me/?text=${encodeURIComponent(`Olá, ${d.nome}! Queria conversar com você sobre uma pendência e resolver da melhor forma. Podemos falar agora?`)}` });
  const botoes = {
    contestada: [el('button', { className: 'prim', textContent: 'Já resolvi, pode cobrar', onclick: () => decidir('resolvido') }), zap],
    valor: [el('button', { className: 'prim', textContent: 'Liberar o agente a cobrar', onclick: () => decidir('liberar') }), zap],
    negativacao: [el('button', { className: 'prim', textContent: 'Tentar um acordo antes', onclick: () => decidir('sem_negativacao') }), negativar(d), zap] }[tipo];
  return el('div', { className: 'decisao' }, el('p', { className: 'nota-decisao', textContent: textos[tipo] }),
    el('div', { className: 'acoes' }, ...botoes,
      el('button', { className: 'link', textContent: 'Decidir depois', onclick: (e) => e.target.closest('.card').classList.add('dispensado') })),
    el('p', { className: 'nota', textContent: 'O WhatsApp abre para você escolher o contato. Nenhuma mensagem é enviada pela Régua.' }));
}
function negativar(d) {
  const b = el('button', { className: 'sec', textContent: 'Negativar (simulado)' });
  b.onclick = () => {
    if (!b.confirmar) { b.confirmar = true; b.textContent = 'Confirmar: negativar'; setTimeout(() => { b.confirmar = false; b.textContent = 'Negativar (simulado)'; }, 4000); return; }
    estado.locais[d.id] = 'negativar'; salvar(sessionStorage, 'locais', estado.locais); renderTudo(); aviso('Decisão registrada (simulada)');
  };
  return b;
}

// Kanban: o cartão muda de coluna quando o estado dele muda.
function reposicionar(c, p) {
  if (!c.isConnected) return;
  const g = grupoDe(p); const destino = document.querySelector(`.coluna.${g}`); if (!destino) return;
  c.className = `cartao card ${g}`;
  if (c.parentElement !== destino) { destino.querySelector('.vazio')?.remove(); destino.append(c); }
  for (const col of document.querySelectorAll('.coluna')) {
    const n = col.querySelectorAll('.card').length; col.querySelector('.contagem').textContent = n;
    if (!n && !col.querySelector('.vazio')) col.append(el('p', { className: 'vazio', textContent: 'Nenhum cliente aqui.' }));
  }
  renderTopo();
}

function cartao(d, p) {
  const sev = d.diasAtraso >= 90 ? 'alto' : d.diasAtraso >= 30 ? 'medio' : '';
  const c = el('article', { className: `cartao card ${p ? grupoDe(p) : ''}` });
  c.append(el('div', { className: 'aviso-dispensa' }, el('span', { textContent: `${d.nome}: dispensado desta análise.` }),
    el('button', { className: 'link', textContent: 'Desfazer', onclick: () => c.classList.remove('dispensado') })));
  c.append(el('div', { className: 'topo-card' },
    el('div', {}, el('h3', { textContent: d.nome }), el('div', { className: 'chips' },
      el('span', { className: `chip ${sev}`, textContent: `${d.diasAtraso} dias de atraso` }),
      d.contestado ? el('span', { className: 'chip alto', textContent: 'Contestada pelo cliente' }) : null)),
    el('div', { className: 'valor' }, el('strong', { textContent: brl(d.calculo.total) }),
      el('small', { textContent: `com multa e juros · original ${brl(d.valor)}` }))));
  const ctx = [d.historico, d.observacao].filter(Boolean).join(' · ');
  if (ctx) c.append(el('p', { className: 'ctx', textContent: ctx }));
  if (!p) return c;

  const [rotulo, cor] = ACAO[p.acao];
  c.append(el('div', { className: 'reco' }, el('span', { className: `tag ${cor}`, textContent: rotulo }), el('p', { textContent: p.justificativa })));

  if (p.acordo) {
    const a = p.acordo; const vence = p.vencimento ? `vence em ${dataBR(p.vencimento)}` : '';
    const ultima = a.valor_ultima_parcela !== a.valor_parcela ? ` (a última é ${brl(a.valor_ultima_parcela)})` : '';
    c.append(el('div', { className: 'oferta' },
      el('strong', { textContent: a.parcelas > 1 ? `${a.parcelas}x de ${brl(a.valor_parcela)}${ultima}` : `${brl(a.total)} à vista` }),
      el('small', { textContent: `Total ${brl(a.total)} · ${a.desconto_pct ? `desconto de ${a.desconto_pct}%` : 'sem desconto'}${vence ? ` · 1ª parcela ${vence}` : ''}` })));
  }
  if (['escalar_humano', 'sugerir_negativacao'].includes(p.acao) && grupoDe(p) !== 'concluido') c.append(decisao(d, p));
  if (p.acao === 'sugerir_negativacao' && estado.locais[p.id]) c.append(el('div', { className: 'nota-decisao' },
    'Você decidiu negativar este cliente. Neste protótipo o registro é simulado: nenhuma negativação foi feita. ',
    el('button', { className: 'link', textContent: 'Desfazer', onclick: () => { delete estado.locais[p.id]; salvar(sessionStorage, 'locais', estado.locais); renderTudo(); } })));

  if (p.mensagem) {
    const texto = el('textarea', { value: p.mensagem, ariaLabel: `Mensagem para ${d.nome}` });
    const copiar = el('button', { className: 'sec', textContent: 'Copiar mensagem', onclick: async () => {
      try { await navigator.clipboard.writeText(texto.value); } catch { texto.select(); document.execCommand?.('copy'); }
      aviso('Mensagem copiada'); } });
    c.append(el('div', { className: 'msg' }, el('div', { className: 'msg-topo' },
      el('span', { textContent: `Mensagem sugerida para ${p.canal === 'nenhum' ? 'uso livre' : p.canal}. Você pode editar.` }), copiar), texto));
  }

  const rastro = el('div', { className: 'rastro', hidden: true });
  const erro = el('span', { className: 'erro', role: 'alert' });
  const executar = async (botao, fn) => {
    const rot = botao.textContent; botao.disabled = true; botao.textContent = 'Aguarde…'; erro.textContent = '';
    try { await fn(); } catch (e) { erro.textContent = e.message; }
    botao.disabled = false; botao.textContent = rot;
  };
  const desenhar = () => {
    const cb = estado.cobrancas[p.id]; rastro.hidden = !cb; if (!cb) return;
    const pago = PAGO.includes(cb.status); const parcelado = cb.parcelas > 1;
    const atualizar = el('button', { className: 'sec', textContent: 'Atualizar status' });
    atualizar.onclick = () => executar(atualizar, async () => { cb.status = (await api(`api/pagamento?id=${cb.pid}`)).status; salvar(sessionStorage, 'cobrancas', estado.cobrancas); desenhar(); });
    const simular = el('button', { className: 'sec', textContent: 'Simular pagamento (só no teste)', hidden: pago });
    simular.onclick = () => executar(simular, async () => { cb.status = (await api('api/pagamento', { id: cb.pid })).status; salvar(sessionStorage, 'cobrancas', estado.cobrancas); desenhar(); aviso('Pagamento simulado'); });
    rastro.replaceChildren(...[
      el('ol', { className: 'passos' }, el('li', { className: 'feito', textContent: 'Aprovado' }), el('li', { className: 'feito', textContent: 'Cobrança criada' }),
        el('li', { className: pago ? 'feito' : 'atual', textContent: pago ? (parcelado ? '1ª parcela paga' : 'Pago') : 'Aguardando pagamento' })),
      pago && parcelado ? el('p', { className: 'nota', textContent: 'Analise a carteira de novo para acompanhar as demais parcelas.' }) : null,
      el('div', { className: 'acoes', style: 'margin-top:0' }, el('a', { className: 'btn sec', href: cb.link, target: '_blank', rel: 'noopener', textContent: 'Abrir cobrança' }), atualizar, simular), erro].filter(Boolean));
    reposicionar(c, p);
  };
  if (estado.cobrancas[p.id]) desenhar();

  if (p.token && !estado.cobrancas[p.id]) {
    const aprovar = el('button', { className: 'prim', textContent: 'Aprovar e gerar cobrança' });
    const dispensar = el('button', { className: 'sec', textContent: 'Dispensar', onclick: () => c.classList.add('dispensado') });
    aprovar.onclick = () => executar(aprovar, async () => {
      const r = await api('api/cobranca', { token: p.token });
      estado.cobrancas[p.id] = { pid: r.pagamento_id, status: r.status, link: r.link, parcelas: p.acordo.parcelas };
      salvar(sessionStorage, 'cobrancas', estado.cobrancas);
      acoes.remove(); nota.remove(); desenhar(); aviso('Cobrança criada no Asaas (teste)');
    });
    const nota = el('p', { className: 'nota', textContent: 'Cria a cobrança no Asaas (ambiente de teste). A mensagem não é enviada: você copia e usa como quiser.' });
    const acoes = el('div', { className: 'acoes' }, aprovar, dispensar);
    c.append(acoes, nota);
  }
  c.append(rastro);
  return c;
}

function renderTrilha() {
  const r = estado.resultado; const t = $('#trilha'); t.hidden = !r || estado.rodando; if (!r) return;
  const nome = (id) => estado.dividas.find((d) => d.id === id)?.nome || id;
  $('#trilha ol').replaceChildren(...r.trilha.map((x) => {
    const quem = x.entrada?.id ? nome(x.entrada.id) : '';
    const texto = { listar_carteira: 'Leu a carteira', consultar_selic: 'Consultou a taxa Selic no Banco Central',
      simular_acordo: `Simulou um acordo para ${quem}`, registrar_proposta: `Registrou a proposta para ${quem}` }[x.ferramenta] || x.ferramenta;
    return el('li', { className: x.rejeitado ? 'bloq' : '', textContent: x.rejeitado ? `${texto}: as regras bloquearam (${x.erros.join('; ')})` : texto });
  }));
  $('#tecnico').textContent = `Modelo ${r.modelo} · ${r.uso.chamadas} chamadas · ${r.uso.entrada} tokens de entrada e ${r.uso.saida} de saída${r.uso.custo_usd != null ? ` · cerca de US$ ${r.uso.custo_usd}` : ''}`;
}
function renderTudo() { renderTopo(); renderLista(); renderTrilha(); }

async function rodar() {
  estado.rodando = true; estado.passo = 0; estado.regrasMudaram = false; renderTudo();
  const giro = setInterval(() => { estado.passo++; renderTopo(); }, 4000);
  try {
    const r = await api('api/agente', { politica: politica(), acompanhar: Object.values(estado.cobrancas).map((c) => ({ pagamento_id: c.pid })), decisoes: estado.decisoes });
    estado.resultado = r;
    if (r.avisos?.length) aviso(r.avisos.join(' '));
  } catch (e) {
    if (e.status === 401) { clearInterval(giro); estado.rodando = false; return sair('Sua sessão expirou. Digite o código de novo.'); }
    aviso(`Não foi possível analisar: ${e.message}`);
  }
  clearInterval(giro); estado.rodando = false; renderTudo();
  $('#topo').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

if (estado.codigo) carregar().catch(() => sair()); else mostrar(false);
