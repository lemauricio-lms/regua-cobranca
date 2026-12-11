import { consultarPagamento, simularPagamento } from '../lib/apis.js';
import { hojeSP } from '../lib/regras.js';
import { autorizar } from '../lib/seguranca.js';

export default async function handler(req, res) {
  if (!autorizar(req, res)) return;
  const id = req.method === 'POST' ? req.body?.id : req.query?.id;
  if (!/^pay_[A-Za-z0-9_]+$/.test(id || '')) return res.status(400).json({ erro: `ID de cobrança inválido: ${String(id).slice(0, 40)}` });
  try {
    let p = await consultarPagamento(id);
    if (req.method === 'POST') p = await simularPagamento(p, hojeSP()); // só existe no sandbox
    res.status(200).json({ pagamento_id: p.id, status: p.status });
  } catch (e) {
    console.error(e);
    res.status(502).json({ erro: `Falha no Asaas: ${e.message}` });
  }
}
