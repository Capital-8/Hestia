# Teste dos 12 móveis

Mede quantos passos 12 móveis reais, que não estão na biblioteca, pedem no criador de hoje. O resultado e as referências estão no fim de [proposta.md](../proposta.md).

**Como conta:** passo é um clique ou arrasto, um número digitado ou uma fórmula digitada. Cada script chama as mesmas funções que a tela chama. Os cliques foram lidos no código, não medidos na tela. A estimativa de "depois" foi feita à mão.

| Pasta | Móveis |
| --- | --- |
| `estante-berco-casinha` | `estante.mts`, `berco.mts`, `casinha.mts` |
| `adirondack-bancada-buffet` | `adir.mts`, `banc.mts`, `buf.mts` |
| `arara-tamborete-concha` | `arara.mts`, `tam.mts`, `tres.mts` |
| `balcao-windsor-mesa` | `m1.mts` (balcão curvo), `m2.mts` (Windsor), `m3.mts` (mesa orgânica), `m4.mts` (a mesma mesa só pelo motor) |
| `relacoes` | Ensaio de peças que acompanham a medida sem fórmula. `rel.mts` é a ideia e `t1.mts` é a mesa de 12 peças |

Nos outros de `relacoes`: `t2`, `t4` e `t6` medem tempo, `t3` testa peça inclinada, `t5c` tenta adivinhar relações em móveis prontos (59% de acerto) e `t7` testa cortes repetidos.

Rode da raiz de um checkout de `feat/biblioteca-integrada`, com esta pasta no mesmo lugar e as dependências instaladas:

```
npx vite-node docs/propostas/criador-avancado/teste-12-moveis/balcao-windsor-mesa/m3.mts
```
