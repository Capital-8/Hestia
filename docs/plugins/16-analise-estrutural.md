# Plugin de referência: análise estrutural

`plugins-exemplo/analise-estrutural/` (id `dev.hestia.analise-estrutural`, runtime `script`) é a vitrine de
engenharia da plataforma nova: um plugin de pré-dimensionamento estrutural feito **só como suplemento**, sem
tocar no núcleo do Hestia, usando as portas da API 3.

## O que demonstra

- **`model.read`** (`ctx.model.read`): extrai pilares, vigas e sapatas do `Project`, com tipos
  (`columnTypes`/`beamTypes`/`footingTypes`), materiais (`material.fisico` de `14-dados-estruturais.md`) e
  seções calculadas no Worker (mesmas fórmulas de `structuralProps.ts`).
- **`jobs.run`**: o comando **Analisar estrutura** roda em `ctx.jobs.run`, reporta progresso e respeita
  `signal.aborted` (cancelamento não publica overlay nem resumo).
- **`view.overlay`**: publica `{ layers: [{ kind: 'elements', colors }], legend }` com cores por taxa de
  utilização (verde/amarelo/vermelho) e legenda **Taxa de utilização**.
- **`plugindata.rw`** (`ctx.data`): guarda o resumo `ultimoResultado` (JSON puro) no projeto.
- **`io.export`**: exportador `relatorioHtml` (`.html`, `text/html`) gera relatório pt-BR autocontido com CSS
  inline, resumo, tabela por elemento, legendas, data e escape de nomes.
- **`ctx.assets` + `.wasm`**: solver próprio em Rust (`no_std`/cdylib) carregado por
  `ctx.assets.bytes('wasm/solver.wasm')` + `WebAssembly.instantiate`, com fallback JS idêntico se o asset
  faltar/falhar.

## Premissas e limitações

É **pré-dimensionamento simplificado**, não projeto/norma: vigas biapoiadas com `q = peso próprio + 5 kN/m`
(`M = qL²/8`, `V = qL/2`, flecha `5qL⁴/(384EI)` vs `L/250`, tensão `M/W` vs resistência do material); pilares com
`N` estimado pelas reações `qL/2` das vigas ligadas ao nó/nível (ou 50 kN padrão) + peso próprio, utilização
`N/(A·fc)` e esbeltez `L/r` vs 140; sapatas com pressão `N/A` vs 200 kPa. Estados: ok ≤ 75%, atenção até 100%,
crítico > 100%. Defaults de materiais ausentes: concreto C25, aço, madeira e alumínio. Sem combinações
normativas, FEM/matriz de rigidez, flambagem detalhada, sismo/vento, excentricidades nem armadura. Detalhes no
`README.md` do plugin.

O fonte Rust mora **fora** da pasta do plugin (extensão `.rs` não entra no `.hestiapkg`), em
`docs/plugins/anexos/analise-estrutural/solver.rs`; o pacote leva só `wasm/solver.wasm`. Build a partir da raiz:

```bash
rustc --target wasm32-unknown-unknown -O --crate-type cdylib \
  docs/plugins/anexos/analise-estrutural/solver.rs \
  -o plugins-exemplo/analise-estrutural/wasm/solver.wasm
```

## Como rodar e testar

```bash
npm run suplementos:empacotar -- --validar analise-estrutural
npx vitest run tests/plugins/analise-estrutural.test.ts tests/sdk.test.ts
npx tsc -p tsconfig.json --noEmit
```

Para usar no app: instale a pasta (ou `dist/analise-estrutural.hestiapkg`), conceda as permissões e clique em
**Analisar estrutura**; para o relatório, exporte como **Relatório estrutural (.html)**. O teste
`tests/plugins/analise-estrutural.test.ts` usa `ctx` mock (pórtico de 2 pilares, 2 vigas e 2 sapatas) e cobre
overlay/legenda, relatório HTML com escape, fallback sem WASM, projeto vazio, cancelamento e determinismo.
