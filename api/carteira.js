import { DEVEDORES } from '../lib/carteira.js';
import { calcularDivida, POLITICA_PADRAO } from '../lib/regras.js';

export default function handler(req, res) {
  res.status(200).json({ politica: POLITICA_PADRAO,
    dividas: DEVEDORES.map(({ cpf, ...d }) => ({ ...d, calculo: calcularDivida(d, POLITICA_PADRAO) })) });
}
