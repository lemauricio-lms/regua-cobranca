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

const estado = { codigo: ler(sessionStorage, 'codigo', ''), dividas: [], resultado: null, rodando: false, passo: 0,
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

// ---------- Regras da empresa ----------
function politica() {
  const ativa = $('#neg-ativa').checked;
  return { descontoMaxPct: +$('#desconto').value, parcelasMax: +$('#parcelas').value,
    negativacaoDias: ativa ? Math.max(30, +$('#neg-dias').value || 90) : 0, negativacaoValorMin: ativa ? +$('#neg-valor').value || 0 : 0 };
}
function atualizarRegras() {
  const p = politica();
  $('#neg-campos').hidden = !$('#neg-ativa').checked;
  $('#regras-resumo').textContent = `Desconto até ${p.descontoMaxPct}% · até ${p.parcelasMax}x · ${p.negativacaoDias ? `negativa após ${p.negativacaoDias} dias` : 'sem negativação'}`;
  salvar(localStorage, 'regras', { d: $('#desconto').value, p: $('#parcelas').value, a: $('#neg-ativa').checked, nd: $('#neg-dias').value, nv: $('#neg-valor').value });
}
function restaurarRegras() {
  const s = ler(localStorage, 'regras', null);
  if (s) { $('#desconto').value = s.d; $('#parcelas').value = s.p; $('#neg-ativa').checked = s.a; $('#neg-dias').value = s.nd; $('#neg-valor').value = s.nv; }
  for (const i of ['#desconto', '#parcelas', '#neg-ativa', '#neg-dias', '#neg-valor']) $(i).addEventListener('input', atualizarRegras);
  atualizarRegras();
}

// ---------- Entrada ----------
function mostrar(app) { $('#gate').hidden = app; $('#app').hidden = !app; $('#sair').hidden = !app; }
function sair(msg = '') {
  estado.codigo = ''; salvar(sessionStorage, 'codigo', ''); mostrar(false); $('#erro-codigo').textContent = msg; $('#codigo').focus();
}
async function carregar() {
  const { dividas, politica: pol } = await api('api/carteira');
  estado.dividas = dividas; estado.limite = pol?.limiteAprovacaoDono ?? 5000; mostrar(true); renderTudo();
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
    rastro.replaceChildren(
      el('ol', { className: 'passos' }, el('li', { className: 'feito', textContent: 'Aprovado' }), el('li', { className: 'feito', textContent: 'Cobrança criada' }),
        el('li', { className: pago ? 'feito' : 'atual', textContent: pago ? (parcelado ? '1ª parcela paga' : 'Pago') : 'Aguardando pagamento' })),
      pago && parcelado ? el('p', { className: 'nota', textContent: 'Analise a carteira de novo para acompanhar as demais parcelas.' }) : null,
      el('div', { className: 'acoes', style: 'margin-top:0' }, el('a', { className: 'btn sec', href: cb.link, target: '_blank', rel: 'noopener', textContent: 'Abrir cobrança' }), atualizar, simular), erro);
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
  estado.rodando = true; estado.passo = 0; renderTudo();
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

restaurarRegras();
if (estado.codigo) carregar().catch(() => sair()); else mostrar(false);
