import { DEVEDORES } from '../lib/carteira.js';
import { rodarAgente } from '../lib/agente.js';
import { consultarFeriados, consultarPagamento, consultarParcelas } from '../lib/apis.js';
import { ACOES_COM_COBRANCA, STATUS_PAGO, hojeSP, normalizarPolitica, proximoDiaUtil, somaDias, validarFaixas } from '../lib/regras.js';
import { assinar, autorizar } from '../lib/seguranca.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  if (!autorizar(req, res)) return;
  try {
    const errosRegua = validarFaixas(req.body?.politica?.faixas);
    if (errosRegua.length) return res.status(400).json({ erro: `Régua inválida: ${errosRegua.join('; ')}` });
    const politica = normalizarPolitica(req.body?.politica);
    const avisos = [];

    // Acompanhamento: o status vem do Asaas, não do navegador.
    const eventos = {};
    const hojeBase = hojeSP();
    for (const d of DEVEDORES) {
      if (d.eventoInicial) eventos[d.id] = { cobranca_criada: true, status: d.eventoInicial.status, vencimento: somaDias(hojeBase, d.eventoInicial.vencimentoEmDias), valor: d.valor };
    }
    for (const item of (req.body?.acompanhar || []).slice(0, DEVEDORES.length)) {
      if (!/^pay_[A-Za-z0-9_]+$/.test(item.pagamento_id || '')) continue;
      const p = await consultarPagamento(item.pagamento_id);
      const id = String(p.externalReference || '').split('_')[0];
      const evento = { cobranca_criada: true, status: p.status, vencimento: p.dueDate, valor: p.value };
      if (p.installment) {
        const { data = [] } = await consultarParcelas(p.installment);
        const pagas = data.filter((x) => STATUS_PAGO.includes(x.status)).length;
        Object.assign(evento, { parcelas_pagas: pagas, parcelas_total: data.length });
        if (!data.length || pagas < data.length) evento.status = 'PARCELAMENTO_EM_ANDAMENTO';
      }
      eventos[id] = evento;
    }

    // Decisões do dono (confirmação humana): só valores conhecidos, só ids da carteira.
    const decisoes = req.body?.decisoes || {};
    const devedores = DEVEDORES.map((d) => {
      if (decisoes[d.id] === 'resolvido') return { ...d, contestado: false, decisao_do_dono: 'resolveu a contestação com o cliente' };
      if (decisoes[d.id] === 'liberar') return { ...d, aprovadoDono: true, decisao_do_dono: 'liberou a cobrança acima do limite' };
      if (decisoes[d.id] === 'sem_negativacao') return { ...d, semNegativacao: true, decisao_do_dono: 'não quer negativar este cliente' };
      return d;
    });
    const resultado = await rodarAgente({ devedores, politica, eventos });

    const hoje = hojeSP();
    let feriados = [];
    try { feriados = await consultarFeriados(hoje.slice(0, 4)); }
    catch { avisos.push('Calendário de feriados indisponível: considerando só fins de semana.'); }
    const vencimento = proximoDiaUtil(somaDias(hoje, 3), feriados);

    for (const p of resultado.propostas) {
      if (!ACOES_COM_COBRANCA.includes(p.acao) || eventos[p.id]) continue;
      p.vencimento = vencimento;
      const ref = `${p.id}_${vencimento}_${Math.round(p.acordo.total * 100)}_${p.acordo.parcelas}`;
      p.token = assinar({ id: p.id, ref, total: p.acordo.total, parcelas: p.acordo.parcelas, vencimento, exp: Date.now() + 3600_000 });
    }
    res.status(200).json({ ...resultado, avisos });
  } catch (e) {
    console.error(e);
    res.status(502).json({ erro: `Falha ao rodar o agente: ${e.message}` });
  }
}
