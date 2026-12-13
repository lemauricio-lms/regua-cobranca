import { DEVEDORES } from '../lib/carteira.js';
import { calcularDivida, POLITICA_PADRAO } from '../lib/regras.js';
import { autorizar } from '../lib/seguranca.js';

export default function handler(req, res) {
  if (!autorizar(req, res)) return;
  res.status(200).json({ politica: POLITICA_PADRAO,
    dividas: DEVEDORES.map(({ cpf, ...d }) => ({ ...d, calculo: calcularDivida(d, POLITICA_PADRAO) })) });
}
