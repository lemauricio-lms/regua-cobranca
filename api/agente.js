import { DEVEDORES } from '../lib/carteira.js';
import { rodarAgente } from '../lib/agente.js';
import { consultarFeriados, consultarPagamento } from '../lib/apis.js';
import { ACOES_COM_COBRANCA, hojeSP, normalizarPolitica, proximoDiaUtil, somaDias } from '../lib/regras.js';
import { assinar, autorizar } from '../lib/seguranca.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  if (!autorizar(req, res)) return;
  try {
    const politica = normalizarPolitica(req.body?.politica);
    const avisos = [];

    // Acompanhamento: o status vem do Asaas, não do navegador.
    const eventos = {};
    for (const item of (req.body?.acompanhar || []).slice(0, DEVEDORES.length)) {
      if (!/^pay_[A-Za-z0-9]+$/.test(item.pagamento_id || '')) continue;
      const p = await consultarPagamento(item.pagamento_id);
      const id = String(p.externalReference || '').split('_')[0];
      eventos[id] = { cobranca_criada: true, status: p.status, vencimento: p.dueDate, valor: p.value };
    }

    const resultado = await rodarAgente({ devedores: DEVEDORES, politica, eventos });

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
