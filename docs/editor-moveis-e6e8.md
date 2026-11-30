# Editor de móveis: conferência automática (E6) e cadeado "acompanhar o tamanho" (E8)

Base: `docs/editor-moveis-fachada-0.2.7.md` e `proposta-editor-moveis.md` (§D e §F, etapas E6 e E8).
Nada foi executado nesta sessão (sem npm, vitest, tsc, eslint, app ou GPU): só código, testes e esta nota.
Medidas em milímetros; a resolução do motor entrega metros e a conversão acontece na fronteira.

## E6 — Conferência automática do móvel

### Funções puras

`packages/engine/src/componentes/conferenciaFamilia.ts` (exportado por `@hestia/engine`):

- `conferirFamilia({ familia, pecas, env, errosResolucao? })` devolve `{ achados, contagem, total, indices, pecasConferidas, nomes }`.
- Cada `AchadoConferencia` tem `tipo`, `gravidade`, `pecas` (ids canônicos, com `#indice` nas repetidas), `indices`,
  `pecaId`/`vaoId`/`parteId` (o alvo do clique), `mm` e, nas medidas inválidas, `detalhe`.

Tipos conferidos:

| Tipo | Regra |
|---|---|
| `fora_do_contorno` | peça fora do envelope L×A×P, com a folga própria de porta/frente/tampo/lateral de acabamento (`diagnosticoDeGeometria`, reaproveitado) |
| `atravessa` | duas peças ocupando o mesmo volume (mesmo diagnóstico) |
| `porta_cobre_gaveta` | o par é porta × frente de gaveta no mesmo plano: o móvel teria duas frentes no mesmo lugar |
| `gaveta_colide` | a caixa da gaveta (`cx_gav_lat*/tras/fundo`) atravessa uma peça que não é gaveta |
| `gaveta_sem_espaco` | a caixa compilada ficou com menos de 40 mm de altura ou 100 mm de profundidade (o espaço não comporta a gaveta) |
| `gaveta_medida` | frente de gaveta fora da faixa usual de 264 a 1200 mm (aviso, não erro) |
| `porta_bate` | a folha de giro, aberta até 90°, encontra outra folha ou uma peça que avança à frente do corpo |
| `medida_invalida` | problemas de `validarFamilia` e erros da resolução (medidas, fórmulas, referências) |

Decisões da conferência:

- **Um problema, um achado.** Pares de porta × gaveta e de caixa de gaveta × peça são classificados no tipo próprio e
  saem de `atravessa`; o giro também não repete um par que a geometria já acusou.
- **Giro**: simulação plana (x, y) da folha girando em torno do eixo vertical no canto da frente do lado da dobradiça,
  de 0° a 90° em passos de 2°, com SAT (eixos separadores) contra o retângulo da outra folha/peça e checagem do z.
  A folha é identificada pelo id da compilação: `cx_frente_*` (fachada) e `cx_porta_*` (porta por espaço), com o lado
  da dobradiça que a compilação usa (1 folha: `abre`/`dobradicaLado`; 2 folhas: bordas externas; N: primeira metade à
  esquerda, segunda à direita). Peças paradas só entram se avançarem à frente do corpo (`y < 0`); peças do corpo não
  geram falso positivo. A tolerância é 1 mm (encostar não é bater).
- **Gaveta**: as peças de uma gaveta são agrupadas pelo sufixo do id (`cx_gav_frente_<sufixo>` ↔ `cx_gav_latE_<sufixo>`)
  e pelo `indice` da repetição. A largura usual é a da frente; "sem espaço" olha a altura/profundidade da lateral.
- **Medidas inválidas**: texto do validador/resolução preservado em `detalhe` (o lugar, `peca:...`, `parametro:...`,
  é o que permite selecionar a peça). Erros ficam no topo da lista.

### Interface

- `apps/web/src/ui/familia/FamiliaConferencia.tsx` substitui o bloco "Validação" no painel de propriedades:
  - cabeçalho "Conferência" com a contagem e abre/fecha (`conferenciaAberta` no store);
  - lista rolável de itens clicáveis; o clique seleciona a peça (`selecionarPeca`), o espaço (`vaoSel`) ou a parte da
    fachada (`parteSel`) — o 3D e a vista 2D já destacam a seleção;
  - textos em `famf_conf_*` (pt/en), com `nomes` vindo da resolução.
- `FamiliaFaixa.tsx` ganhou o painel "Conferência" com o botão "Conferir (n)", contagem em selo e salto até a lista.
- Custo: `conferirFamilia` é memoizado por render (`useConferencia`); o mesmo cálculo alimenta a faixa e o painel.

## E8 — Cadeado "acompanhar o tamanho"

### Funções puras

`packages/model/src/familia/caixariaCadeado.ts` (exportado por `@hestia/model`):

- `estadoCadeadoDaPeca(f, pecaId, eixo)` → `'acompanha' | 'fixa'` (fixa quando há `fixaOrigem`/`fixaExtensao` no eixo).
- `alternarCadeadoDaPeca(f, pecaId, eixo, origemAtualMm, extensaoAtualMm)`:
  - acompanha → `fixarMedidaDaPeca(..., so: eixo)`, gravando a medida atual como absoluta;
  - fixa → `soltarAjusteDaPeca(f, pecaId, eixo)`, limpando o fixo e o ajuste relativo daquele eixo (volta à fórmula,
    como "Voltar ao automático"). É UM passo de desfazer na tela.
- `estadoCadeadoDaDivisao(f, vaoId, itemId)` → proporcional = acompanha; `fixo_*` = fixa.
- `alternarCadeadoDaDivisao(f, vaoId, itemId, espacoMm, spanMm, espMm)`:
  - proporcional → `fixo_inicio` na cota atual (mm);
  - fixa → proporcional com a fração que mantém a posição atual.
- `posicoesDaDivisao(...)` é uma conveniência de leitura para a tela/testes.

Integração com o que já existia: o cadeado usa exatamente `caixaria.ajustes` (relativo × `fixa*`), portanto
"Fixar medida"/"Voltar ao automático" continuam válidos e o histórico é um passo só. Sem fórmula visível: só o cadeado.

### Interface

- `FamiliaPecaMedidas.tsx`: um cadeado por cota (largura/profundidade/altura, ou espessura no eixo da chapa), ao lado do
  campo de medida. Solto = acompanha o móvel; travado = medida fixa. A linha de dica explica o gesto.
- `FamiliaCaixariaFacil.tsx` (`EditorItemDivisao`): cadeado ao lado do nome da prateleira/divisória; o "Avançado"
  continua com o modo (proporcional/fixo) e a cota em mm.
- O aviso de peça que sai do móvel já aparece na conferência (E6), inclusive quando a medida fixa é a causa.

## i18n

Chaves novas `famf_conf_*` e `famf_cadeado_*` em `apps/web/src/editor/i18n/areas/familias-facil-*.ts`.
Português e inglês traduzidos. Os outros cinco idiomas receberam o texto inglês como **pendência de tradução**
(comentário no arquivo), para manter a paridade de chaves e marcadores exigida por `familiasFacil.test.ts`; a revisão
dos sete idiomas fica para a etapa E13.

## Testes (para o coordenador rodar)

- `packages/model/src/familia/caixariaCadeado.test.ts` — literais: prateleira de 800 mm com 764 mm; travada continua
  764 quando L vira 1200; solta volta a conter `L` na fórmula; trava só um eixo; divisão 720 → cota 333, vira fixa,
  mantém 333 com A=900, solta e acompanha em A=1000.
- `packages/engine/src/componentes/conferenciaFamilia.test.ts` — literais: caixa/estante sem achados; peça empurrada
  200 mm para fora; gaveta de 216 mm (faixa 264..1200); gaveta sem caixa em vão de 45,7 mm (caixa de 2,7 mm) e em vão
  de 29,75 mm (dimensão ≤ 0 vira "sem espaço", não medida inválida); fachada sobre gaveta (2 achados, sem `atravessa`
  duplicado); prateleira atravessando a caixa da gaveta; porta sobreposta × porta embutida no mesmo espaço batendo ao
  abrir; parâmetro L=5000 como medida inválida.

## Limites conhecidos

- O giro é uma checagem plana de 90° por passos de 2°: não modela a espessura da porta fechando contra o batente nem
  arcos de 110°/180°; portas de correr não giram (entram apenas como peça parada no caminho de uma porta de giro).
- Peças de módulos aninhados (`aninhados`) não entram na conferência desta família (não estão em `resolucao.pecas`).
- A faixa 264..1200 mm é um aviso de medida usual de frente de gaveta, não um erro de fabricação.
- Gaveta de fachada continua só frente (E4/0.2.8); por isso a conferência de caixa usa apenas `cx_gav_*` (gaveta
  completa por espaço).
- `FamiliaValidacao.tsx` ficou sem uso (substituído por `FamiliaConferencia.tsx`) e foi mantido no repositório.
