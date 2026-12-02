# Contrato dos módulos

Todos os módulos são ESM puro (`.js`, sem dependências externas, sem build) para rodar no Node
e embutir em um único HTML. Funções **puras e determinísticas**: mesma entrada e mesma semente,
mesma saída. Nenhum módulo lê arquivo nem rede; recebem os dados por argumento.

Formatos: `contratos/*.schema.json`. Exemplos válidos: `contratos/exemplos/`.
Unidades: metros, m², graus. Eixos: x = leste, y = norte, origem no canto SO do lote.
Texto de interface, ids de regra e mensagens em português; nomes de código em português sem acento.

## Assinaturas

| Módulo (arquivo) | Função | Entrada | Saída |
|---|---|---|---|
| `src/regras.js` | `carregarRegras(json, sobrescritas?)` → `Regras` | JSON de regras | objeto com `valor(id)`, `dura(id)`, `todas()` |
| `src/layout/gerar.js` | `gerarCandidatos(brief, regras, n)` | brief, regras | `Layout[]` só com `pavimentos`, `comodos`, `paredes`. `aberturas`, `escadas` vazias. Reserva o vazio da escada como cômodo `tipo: "escada"` por pavimento |
| `src/aberturas/aberturas.js` | `colocarAberturas(layout, brief, regras)` | layout | layout com `aberturas` de portas e janelas, janelas presas a `fachadas.eixos` |
| `src/escadas/escadas.js` | `colocarEscadas(layout, brief, regras)` | layout com vazios de escada | layout com `escadas` preenchida e verificada |
| `src/fachada/fachada.js` | `gerarFachada(layout, brief, regras)` | layout | layout com `fachadas.eixos` e `fachadas.elementos` |
| `src/validacao/validar.js` | `validar(layout, brief, regras)` | layout completo | `{ violacoes, avisos, pontuacao }` (cada achado cita o id da regra) |
| `src/render/svg.js` | `planta(layout, pavimento)`, `elevacao(layout, face)` | layout | string SVG |
| `src/render/tres.js` | `montarCena(layout, THREE)` | layout | `THREE.Group` (three.js é injetado, não importado) |
| `src/ia/brief.js` | `pedidoParaBrief({ pedido, chave, modelo, fetch })` | texto livre | brief **validado** contra o esquema, com laço de reparo |
| `src/pipeline.js` | `gerar(brief, regras, { n })` | brief | `Layout[]` ordenados por pontuação, já com `meta` |

Ordem do pipeline: `gerarCandidatos` → `gerarFachada` (cria os eixos) → `colocarAberturas` →
`colocarEscadas` → `validar` → ordenar. Candidato com violação **dura** é descartado; se todos
forem descartados, devolver o menos ruim com as violações listadas (nunca ficar mudo).

## Regras de convivência entre módulos

1. Um módulo só escreve nos campos que lhe cabem na tabela. Não altera `comodos` nem `paredes`
   fora de `gerarCandidatos`.
2. Número que decide algo vem de `Regras`, nunca literal no código.
3. Penalidade e violação sempre citam o `id` da regra e explicam em uma frase.
4. v1 só trata geometria ortogonal. Entrada fora disso deve falhar com mensagem clara.
5. Todo módulo traz testes em `testes/` (`node --test`), usando os exemplos de `contratos/exemplos/`
   e briefs adicionais em `testes/briefs/`.
6. Mudar um contrato só com acordo do integrador; avisar em `docs/DECISOES.md`.
