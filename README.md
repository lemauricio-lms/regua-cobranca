# Régua: agente de cobrança para PME

Quem vende a prazo cobra sem método, sem tempo e com medo de perder o cliente. O agente lê a carteira, decide a próxima ação para cada dívida, redige a mensagem e deixa a cobrança pronta para o dono aprovar.

## O que a IA faz e o que o código faz

| Claude (decide) | Código (garante) | Humano (autoriza) |
| --- | --- | --- |
| Ação, prioridade, parcelamento, desconto, texto | Multa, juros, valores, datas, limites da política | Gerar a cobrança |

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

`npm test` (Node 20 ou mais). Roda sem chaves e sem rede, com as APIs simuladas.

## Decisões técnicas

- **Sem framework e sem dependências:** menos superfície de erro, código curto e legível.
- **Guardrails em código, não só no prompt:** desconto, parcelas, contestação, valor alto, negativação e texto da mensagem são validados. O motivo da rejeição volta para o agente corrigir.
- **Proposta assinada (HMAC):** o navegador não consegue alterar valor ou parcelas.
- **Idempotência:** `externalReference` evita cobrança duplicada.
- **Privacidade:** CPF não é enviado ao modelo.
- **Custo:** código de acesso na API e limite de 12 voltas por execução.
- **Sandbox travado no código:** não há como apontar para produção por configuração.
- **CNPJ ficou de fora:** ligar dívidas fictícias a empresas reais seria inadequado.

## Limites conhecidos

- Carteira fictícia e fixa, sem banco de dados: o histórico se perde ao recarregar a página.
- Envio de mensagem é simulado.
- Status é consultado sob demanda, sem webhook.
- O filtro de termos na mensagem é simples; o dono revisa o texto antes de usar.
- A mensagem pode ser editada na tela e a edição não é revalidada.
- Multa, juros e prazos são parâmetros de exemplo, sem validação jurídica.
