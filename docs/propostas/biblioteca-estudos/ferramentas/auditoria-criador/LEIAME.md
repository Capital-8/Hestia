# Auditoria das peças no criador

Cada família foi aberta no estado real do criador, editada campo a campo, desfeita, salva em arquivo e no projeto, e relida.
`AUD` é a variável de ambiente com o caminho da lista de ids, por exemplo `AUD=/tmp/oficina/ferr/aud_obra.json`.

| Arquivo | O que faz |
| --- | --- |
| `aud1.mts` | Lista as famílias que mudaram em relação à `main` |
| `aud2.test.ts` | Abre, edita, desfaz, salva e relê cada família |
| `aud3.test.ts` | Campos de texto, pontos com fórmula e ações do criador |
| `aud4.test.ts` | Captura da imagem do móvel |
| `aud5.test.tsx` | Painéis do corpo desenhados fora do navegador |
| `aud_obra*.json` | Lote 1: lista e resultados |
| `aud_marc*.json` | Marcenaria: lista e resultados |
| `aud_ban*.json` | Banheiro e cozinha: lista e resultados |

Os resultados do lote 1 são de antes das três correções do criador (veio em pé, pontos com fórmula e edredom), já feitas em
`feat/biblioteca-integrada`.
