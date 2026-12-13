# Régua: agente de cobrança para PME

**App:** https://regua-cobranca-two.vercel.app/ (o código de acesso vai por e-mail)
**Repositório:** https://github.com/lemauricio-lms/regua-cobranca

Quem vende a prazo cobra sem método, sem tempo e com medo de perder o cliente. O agente lê a carteira, decide a próxima ação para cada dívida, redige a mensagem e deixa a cobrança pronta para o dono aprovar.

## Como usar

1. Entre com o código de acesso (validado na hora).
2. Ajuste, se quiser, as **regras de cobrança** em "Editar regras" (janela, sem trocar de tela): a **régua por faixa de atraso** (em cada faixa: permite acordo, desconto e parcelas máximos), multa, juros, parcela mínima, limite que exige a sua decisão e, opcionalmente, a regra de negativação. Sem regra de negativação, o agente nunca sugere negativar. Depois de salvar, analise a carteira de novo.
3. Clique em **Analisar minha carteira**. Os clientes aparecem num quadro de quatro colunas:
   - **Prontos para você aprovar**: mensagem editável (com botão copiar) e acordo calculado. "Aprovar e gerar cobrança" cria a cobrança no sandbox do Asaas.
   - **Precisam da sua decisão**: o agente não age sozinho. O dono escolhe: falar com o cliente no WhatsApp, "Já resolvi, pode cobrar" (dívida contestada), "Liberar o agente a cobrar" (valor acima do limite) ou, na negativação, "Tentar um acordo antes" ou "Negativar (simulado)".
   - **Em andamento**: acompanha o status; no sandbox é possível simular o pagamento.
   - **Concluídos**: quitado ou decidido. O cartão muda de coluna conforme o estado.

## O que a IA faz e o que o código faz

| Claude (decide) | Código (garante) | Humano (autoriza) |
| --- | --- | --- |
| Ação, prioridade, parcelamento, desconto, texto | Multa, juros, valores, datas, limites da política | Gerar a cobrança; decidir os casos difíceis (contestação, valor alto, negativação) |

Ferramentas do agente: `listar_carteira`, `consultar_selic`, `simular_acordo`, `registrar_proposta`.
O agente não tem ferramenta que crie cobrança ou envie mensagem.

## APIs reais

| API | Uso |
| --- | --- |
| Claude (Messages, tool use) | Raciocínio do agente |
| Asaas (sandbox) | Cliente, cobrança, status, pagamento simulado |
| Banco Central, SGS 432 | Selic, custo do dinheiro parado |
| BrasilAPI, feriados | Vencimento em dia útil |

## Publicar

1. Importe o repositório na Vercel (Framework: Other, sem build).
2. Cadastre as variáveis de `env.example` em Settings > Environment Variables.
3. Deploy. Se mudar uma variável, faça Redeploy.

## Testes

`npm test` (Node 20 ou mais). Roda sem chaves e sem rede, com as APIs simuladas. São 16 testes: régua por faixa, regras de política, mensagens, parcelas, negativação por regra e decisões do dono.

## Decisões técnicas

- **Sem framework e sem dependências:** menos superfície de erro, código curto e legível.
- **Guardrails em código, não só no prompt:** desconto, parcelas, contestação, valor alto, negativação e texto da mensagem são validados. O motivo da rejeição volta para o agente corrigir.
- **Proposta assinada (HMAC):** o navegador não consegue alterar valor ou parcelas.
- **Decisão do dono como entrada validada:** "resolvido", "liberar" e "sem negativação" são os únicos valores aceitos pela API e só valem para ids da carteira. O agente recebe a escolha como `decisao_do_dono`.
- **Negativação por regra da empresa:** sem prazo e valor mínimo definidos, o agente não pode sugerir. Mesmo com regra, a negativação é só um registro simulado.
- **Régua por faixa de atraso no código:** o servidor valida as faixas (sem sobreposição, no máximo 6, tetos de 20% e 12 parcelas), calcula o que cabe em cada dívida (`limites`) e recusa qualquer proposta fora dela. Atraso sem faixa vai para o dono. Regras livres em texto ficaram de fora de propósito: não dá para garantir em código o que não é estruturado.
- **Idempotência:** `externalReference` evita cobrança duplicada.
- **Privacidade:** CPF não é enviado ao modelo.
- **Custo:** código de acesso em todas as rotas e limite de 12 voltas por execução.
- **Sandbox travado no código:** não há como apontar para produção por configuração.
- **CNPJ ficou de fora:** ligar dívidas fictícias a empresas reais seria inadequado.

## Limites conhecidos

- As regras ficam só no navegador (localStorage), sem usuário nem histórico de mudanças.
- O botão "Recomeçar demonstração" (no topo) apaga as decisões e cobranças da sessão, e a carteira volta ao ponto de partida. As regras editadas são mantidas.
- A carteira tem 8 clientes fictícios. Dois já nascem com histórico, para as quatro colunas terem cartão: a Oficina Dois Irmãos (pagamento já recebido) e a Padaria Bom Pão (boleto emitido, ainda não pago). Não há cobrança real por trás deles.
- Carteira fictícia e fixa, sem banco de dados: o acompanhamento e as decisões ficam só na sessão do navegador.
- O botão de WhatsApp abre a conversa com texto pronto, sem número: o dono escolhe o contato. A Régua não envia nada.
- As decisões do dono não têm registro de quem decidiu nem quando (auditoria fica para produção).
- Envio de mensagem é simulado.
- Status é consultado sob demanda, sem webhook.
- O filtro de termos na mensagem é simples; o dono revisa o texto antes de usar.
- A mensagem pode ser editada na tela e a edição não é revalidada.
- Multa, juros e prazos são parâmetros de exemplo, sem validação jurídica.
