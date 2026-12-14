# Planos e registros de decisão

Estes documentos existem para **histórico**: registram o que foi planejado, decidido ou
revertido em cada iteração de uma funcionalidade. Eles **não** são a fonte da verdade do
comportamento atual.

Regras desta pasta:

- Se um plano e o código divergirem, **o código ganhou**. O ajuste vai no documento de
  referência correspondente (na raiz de [`docs/`](../README.md)), não no plano.
- Status na primeira linha é obrigatório: `plano`, `implementado`, `adiado` ou `revertido`,
  com a data ou a branch quando ajudar.
- Plano de uma funcionalidade que virou referência deve apontar para ela no topo (por
  exemplo, `../signatures-setup.md`).

| Documento                                                            | Status              | Assunto                                  |
| -------------------------------------------------------------------- | ------------------- | ---------------------------------------- |
| [`certificates-plan.md`](./certificates-plan.md)                     | plano               | primeira iteração dos certificados       |
| [`certificates-on-demand.md`](./certificates-on-demand.md)           | plano               | emissão sob demanda pelo titular         |
| [`certificates-signatures.md`](./certificates-signatures.md)         | implementado        | coleta remota de assinatura e selo PAdES |
| [`certificates-per-event-name.md`](./certificates-per-event-name.md) | implementado (v1.5) | nome por evento (`display_name`)         |
| [`certificates-event-branding.md`](./certificates-event-branding.md) | revertido           | marca do evento em `/certificados`       |
