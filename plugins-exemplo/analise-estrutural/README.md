# Análise estrutural (plugin de referência)

Suplemento de referência do Hestia (runtime `script`, id `dev.hestia.analise-estrutural`) que faz um
**pré-dimensionamento estrutural simplificado** de pilares, vigas e sapatas lidos do modelo, pinta o resultado
no viewport com `ctx.overlay`, guarda o resumo em `ctx.data` e exporta um relatório HTML completo.

> **Aviso:** é um cálculo didático/plausível de pré-dimensionamento. **Não substitui** projeto estrutural,
> combinações normativas, análise matricial/FEM, flambagem detalhada de pilares, sismo/vento nem detalhamento de
> armadura. Use como vitrine da plataforma e ponto de partida para um solver seu.

## O que demonstra (portas usadas)

| Permissão | Porta | Uso neste plugin |
|---|---|---|
| `model.read` | `ctx.model.read()` | lê a cópia congelada do projeto (`elements`, tipos de pilar/viga/sapata, níveis, materiais e `material.fisico`) |
| `plugindata.rw` | `ctx.data` | grava o resumo `ultimoResultado` (JSON puro) no projeto |
| `jobs.run` | `ctx.jobs.run` | comando **Analisar estrutura** roda como tarefa com progresso e cancelamento cooperativo (`signal.aborted`) |
| `view.overlay` | `ctx.overlay.set` | colore os elementos por taxa de utilização (verde/amarelo/vermelho) com legenda |
| `io.export` | exportador `.html` | relatório `text/html` autocontido em pt-BR, com CSS inline e nomes escapados |
| `ui.commands`, `ui.ribbon` | contribuições | comando **Analisar estrutura** na busca e botão na aba Suplementos |
| — | `ctx.assets` + `wasm/solver.wasm` | solver próprio em Rust/WASM (sem permissão extra; asset do próprio pacote) |

O plugin é **só um suplemento**: não altera o núcleo do Hestia, não grava no modelo e não pede `model.write`.

## Instalar e usar

1. Valide/empacote e instale `plugins-exemplo/analise-estrutural/` (ou `dist/analise-estrutural.hestiapkg`) em
   **Suplementos > Gerenciar suplementos > Instalar suplemento (.hestiapkg)** ou **Instalar de uma pasta**.
2. Conceda as permissões pedidas (veja a tabela acima) e ative.
3. Clique em **Analisar estrutura** na aba Suplementos (ou use o comando pela busca). A tarefa aparece na barra de
   status com progresso e botão de cancelar. Ao terminar:
   - os pilares, vigas e sapatas ficam coloridos no viewport 3D conforme a taxa de utilização;
   - a legenda **Taxa de utilização** mostra OK / Atenção / Crítico;
   - o resumo fica em `ctx.data` (`ultimoResultado`);
   - a caixa de resultado mostra total, elemento crítico, contagem de avisos e motor (WASM ou fallback JS).
4. Para o relatório, use **Exportar** e escolha **Relatório estrutural (.html)** (extensão `html`, MIME
   `text/html`).

Se o projeto não tiver pilares, vigas nem sapatas, o plugin devolve uma mensagem amigável e não mexe no overlay.

## Premissas do cálculo

Padrões em `PADROES` (em `main.js`):

- **Materiais:** usa `material.fisico` do projeto (`densidade` kg/m³, `resistenciaCompressao`/`resistenciaTracao`
  e `moduloElasticidade` em MPa). Campos ausentes caem em defaults documentados por categoria: concreto C25
  (2400 kg/m³, fc 25 MPa, ft 2,5 MPa, E 28.000 MPa), aço (7850, 250/400, 200.000 MPa), madeira (600, 20/15,
  9.500 MPa) e alumínio (2700, 110/150, 70.000 MPa).
- **Seções:** mesmas fórmulas de `packages/model/src/structuralProps.ts` (`rect`, `round`, `i-section`,
  `t-section`), com as dimensões dos tipos do projeto e fallback para os catálogos padrão.
- **Vigas:** viga biapoiada, carga uniforme `q = peso próprio da seção (A × densidade × g / 1000) + 5 kN/m`
  (carga de uso/piso configurável em `PADROES.cargaUsoVigaKNm`). Comprimento real com arco quando `sag ≠ 0`.
  `M = qL²/8`, `V = qL/2`, flecha `5qL⁴/(384EI)`, tensão `M/Wx`. Utilização = máximo entre
  `tensão / fc` e `flecha / (L/250)`.
- **Pilares:** carga `N = reação das vigas que chegam ao nó (qL/2 por extremidade ligada ao pilar no nível) +
  peso próprio`; se nenhuma viga chegar, adota `PADROES.cargaPadraoPilarKN` (50 kN) + peso próprio. Utilização =
  máximo entre `N/(A·fc)` e `esbeltez (L/r mínimo) / 140`.
- **Sapatas:** `N = carga do pilar (por `columnId` ou proximidade em planta) + peso próprio da sapata`; pressão
  média `N/A` comparada com `PADROES.tensaoAdmissivelSoloKPa` (200 kPa).
- **Estados:** `ok` até 75% (`#22c55e`), `atencao` de 75% a 100% (`#f59e0b`), `critico` acima de 100%
  (`#ef4444`). Ligações viga–pilar e sapata–pilar usam tolerância em planta de 0,3 m.

## Limitações

- Pré-dimensionamento simplificado: sem combinações de ações normativas, sem análise matricial/FEM, sem
  redistribuição, sem efeitos de segunda ordem/flambagem detalhada, sem sismo/vento, sem excentricidades em
  sapatas, sem verificação de cisalhamento/punção/detalhamento de armadura.
- As vigas são tratadas isoladamente como biapoiadas (não há continuidade entre vãos) e o momento usa o eixo
  forte (`Wx`).
- No concreto, a resistência adotada para flexão/compressão é `fc` (simplificação didática); não há fatores de
  segurança parciais.
- O overlay `elements` depende da cena 3D montada e das malhas por elemento; a legenda é dado de UI. A taxa por
  elemento fica no resumo HTML e em `ultimoResultado`.
- Sem `view.overlay` concedido, a análise roda e guarda o resumo, mas não pinta o viewport.
- O solver WASM é escalar e pequeno; se o asset faltar ou falhar, o plugin usa um fallback JavaScript com as
  mesmas fórmulas.

## Estrutura e build do WASM

```
plugins-exemplo/analise-estrutural/
├── manifest.json
├── main.js              (ES module autocontido; roda no Worker)
├── README.md
└── wasm/solver.wasm     (asset embutido no .hestiapkg; binário compilado)
```

O **fonte Rust** fica **fora da pasta do plugin** (o pacote só aceita extensões permitidas e `.rs` é recusado),
em `docs/plugins/anexos/analise-estrutural/solver.rs`. Para regerar o binário a partir da raiz do repositório:

```bash
rustup target add wasm32-unknown-unknown   # uma vez
rustc --target wasm32-unknown-unknown -O --crate-type cdylib \
  docs/plugins/anexos/analise-estrutural/solver.rs \
  -o plugins-exemplo/analise-estrutural/wasm/solver.wasm
```

O `solver.rs` é `#![no_std]`/`cdylib`, sem dependências externas, e exporta `momento_viga`,
`cortante_viga`, `flecha_viga`, `tensao_normal`, `tensao_axial`, `pressao_contato` e `utilizacao` em `f64`.
O `main.js` carrega por `ctx.assets.bytes('wasm/solver.wasm')` + `WebAssembly.instantiate`.

## Validar e testar

```bash
npm run suplementos:empacotar -- --validar analise-estrutural
npx vitest run tests/plugins/analise-estrutural.test.ts tests/sdk.test.ts
npx tsc -p tsconfig.json --noEmit
```
