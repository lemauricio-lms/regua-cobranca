import { createHmac, timingSafeEqual } from 'node:crypto';

const igual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// Protege os créditos de IA e a conta sandbox: sem o código de acesso, nada roda.
export function autorizar(req, res) {
  const faltando = ['ANTHROPIC_API_KEY', 'ASAAS_API_KEY', 'APP_ACCESS_CODE', 'APP_SECRET'].filter((v) => !process.env[v]);
  if (faltando.length) { res.status(500).json({ erro: `Variáveis não configuradas na Vercel: ${faltando.join(', ')}` }); return false; }
  if (!igual(req.headers['x-access-code'] || '', process.env.APP_ACCESS_CODE)) { res.status(401).json({ erro: 'Código de acesso inválido' }); return false; }
  return true;
}

const assinatura = (dados) => createHmac('sha256', process.env.APP_SECRET).update(dados).digest('base64url');

export function assinar(obj) {
  const dados = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${dados}.${assinatura(dados)}`;
}

export function verificar(token, agora = Date.now()) {
  const [dados, mac] = String(token || '').split('.');
  if (!dados || !mac || !igual(mac, assinatura(dados))) return null;
  const obj = JSON.parse(Buffer.from(dados, 'base64url').toString());
  return obj.exp > agora ? obj : null;
}
