# Registro do uso de IA

## Ferramentas
- Claude (app): análise do desafio, plano, código, testes e rascunho do README.
- Claude API (claude-sonnet-5-5): o agente dentro do produto.

## Principais prompts
1. Envio do PDF do desafio: "Se liga no desafio q teremos q fazer pra eu ser aprovado"
2. "Sim, fechamos em cobrança....faz sentido principalmente pq é o q tenho feito hoje [...]"
3. Ajustes durante os testes reais: "deu esse erro" (print do erro 401 da Anthropic);
   "Cliquei em Aprovar e gerar cobrança e nada aconteceu";
   "Quando clico em simular pagamento, dá a mensagem de id inválido".

## Onde eu corrigi ou discordei da IA
- Negativação: a IA definiu sozinha que o agente poderia sugeri-la após 90 dias de atraso e, no teste,
  sugeriu negativar uma dívida de R$ 150. Discordei: essa decisão é da empresa credora e depende das
  regras internas dela, ou da falta delas. Agora o prazo e o valor mínimo são configurados pela empresa;
  sem regra, o caso vai para o dono decidir.
- Simular pagamento: o código escrito pela IA recusava os IDs do Asaas, que têm underline.
  Testei, reportei o erro e a validação foi corrigida.
- Aprovar cobrança: a falha aparecia no topo da página, fora da vista, e parecia que nada
  acontecia. Reportei e o erro passou a aparecer no próprio cartão.

## Revisão da própria IA durante a construção
- O plano inicial previa consultar CNPJ na BrasilAPI. Na construção, a IA trocou por feriados,
  para não associar dívidas fictícias a empresas reais.
