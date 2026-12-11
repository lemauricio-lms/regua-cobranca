import { DEVEDORES } from '../lib/carteira.js';
import { criarCobranca } from '../lib/apis.js';
import { autorizar, verificar } from '../lib/seguranca.js';

// Único caminho que cria cobrança. Só é chamado por um clique humano e só aceita proposta assinada pelo servidor.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  if (!autorizar(req, res)) return;
  const proposta = verificar(req.body?.token);
  if (!proposta) return res.status(400).json({ erro: 'Proposta inválida ou expirada. Rode o agente de novo.' });
  try {
    const devedor = DEVEDORES.find((d) => d.id === proposta.id);
    const p = await criarCobranca({ devedor, ...proposta });
    res.status(200).json({ pagamento_id: p.id, status: p.status, link: p.invoiceUrl, reaproveitada: Boolean(p.reaproveitada) });
  } catch (e) {
    console.error(e);
    res.status(502).json({ erro: `Falha no Asaas: ${e.message}` });
  }
}
