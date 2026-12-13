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
4. Experiência do cliente: "ajude a deixar o app mais amigável [...] muito fluida e mais intuitiva possível".
   Depois, ajustes de produto meus: "separados em colunas, cada coluna um status" e a mudança da lógica
   da coluna "Precisam da sua decisão".
5. Regras de cobrança editáveis: pedi um modal para alterar, incluir e excluir regras e pedi que a IA
   fosse crítica. Ela recomendou o modal, mas contra regras livres em texto (não dá para garantir em
   código) e propôs parâmetros editáveis mais uma régua por faixa de atraso. Aceitei.

## Onde eu corrigi ou discordei da IA
- Negativação: a IA definiu sozinha que o agente poderia sugeri-la após 90 dias de atraso e, no teste,
  sugeriu negativar uma dívida de R$ 150. Discordei: essa decisão é da empresa credora e depende das
  regras internas dela, ou da falta delas. Agora o prazo e o valor mínimo são configurados pela empresa;
  sem regra, o caso vai para o dono decidir.
- Coluna "Precisam da sua decisão": a IA entregou só o texto "Nada foi preparado para este cliente.
  Resolva primeiro com ele...". Discordei: a coluna pedia uma decisão e o usuário não decidia nada.
  Propus o botão de WhatsApp, e a IA ampliou para decisões reais por caso (contestada, valor acima do
  limite, negativação), que o agente passa a respeitar.
- Simular pagamento: o código escrito pela IA recusava os IDs do Asaas, que têm underline.
  Testei, reportei o erro e a validação foi corrigida.
- Aprovar cobrança: a falha aparecia no topo da página, fora da vista, e parecia que nada
  acontecia. Reportei e o erro passou a aparecer no próprio cartão.

## Revisão da própria IA durante a construção
- O plano inicial previa consultar CNPJ na BrasilAPI. Na construção, a IA trocou por feriados,
  para não associar dívidas fictícias a empresas reais.
