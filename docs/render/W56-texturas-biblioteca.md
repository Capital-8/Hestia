# W56 — texturas completas da biblioteca → render (rugosidade, normal, AO, escala)

**Continuação da W48** (`W48-auditoria-materiais.md`). Fonte do projeto de teste: `~/hestia-tools/banco/teste/cena.json`
(50 materiais, 23 entidades, **0 texturas** na exportação web). Código: exportação (`buildSceneContent` →
`resolverMaterial`/`sceneTexturas`) + passo W56 `completarMapasDaBiblioteca` em
`apps/web/src/render/integracao/complementosTextura.ts`, chamado por `cenaHost.ts`; auditoria em
`auditoriaMateriais.ts` + `mapasDaBiblioteca.ts` (mesma pasta).

## 1. O que a auditoria lista agora

`auditarMapasMateriais(materiais, { biblioteca, catalogoPresente })` devolve uma linha por material com os seis slots da
ficha — `cor`, `normal`, `rugosidade`, `ao`, `metal`, `altura` — em dois lados:

| Lado | O que significa |
|---|---|
| `biblioteca` | o que o `Material` + catálogo declaram antes da exportação (`mapasDaBiblioteca.ts`) |
| `render` | o que o `SceneMaterial` do fio entrega (`estadoDeMapasDoRender`) |

Cada slot é `mapa` (textura), `escalar` (só fator: cor, `gloss`, `metalness`) ou `ausente`. A linha leva
`escalaUvM` (do `textureMapping`) e `escalaBibliotecaM` (de `aparencia.textura.escalaMetros`). Achados estáveis:
`mapa_nao_enviado`, `escala_uv_divergente`, `rugosidade_sem_mapa` e `catalogo_ausente`. O resumo conta `completos`,
`comMapaDeCor`, `comMapaDeRugosidade` e `comMapaNormal` — é o "antes/depois" da ficha.

`altura` é listada sempre do lado do render como `ausente`: o contrato `render-scene/1.3` **não tem slot de altura**
(deslocamento é v2). A biblioteca declara altura nos `comp_*` porque o 3D gera `bumpMap` (`texturasMobiliario.ts`); a
auditoria registra a perda em vez de escondê-la.

## 2. Matriz por categoria (literais do projeto de teste)

| Material | Categoria | Origem | cor | normal | rugosidade | AO | metal | altura | Escala |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| `mat_carvalho_claro` | madeira | `basica:Wood022` + catálogo | mapa | mapa | mapa | — | — | — | 1,2 m |
| `mat_marmore_carrara` | pedra | `basica:Marble001` + catálogo | mapa | mapa | escalar | — | — | — | 1,6 m |
| `mat_tijolinho_ingles` | cerâmica | `basica:Bricks051` + catálogo | mapa | mapa | mapa | — | — | — | 1,2 m |
| `mat_concreto` | concreto | cor simples | escalar | — | escalar | — | — | — | — |
| `mat_estofado` | tecido (`category: fabric`) | cor simples | escalar | — | escalar | — | — | — | — |
| `comp_corpo` | madeira | receita `comp_corpo` | mapa | — | escalar | — | — | mapa (bump 3D) | 0,7407 m |

O catálogo online entrega `Color`, `NormalDX` (convenção `dx`) e `Roughness`; **não** entrega AO, metal nem altura. O
AO/metal só existem como mapa em blocos importados (ORM do glTF: R=AO, G=rugosidade, B=metal), que a W20c já leva ao fio.
A categoria `tecido` foi acrescentada à inferência única (`categoriaMaterial.ts`: tecido/estofado/fabric/linho/algodão);
antes um `category: 'fabric'` caía em `outro` e ficava fora da lista de rugosidade texturizada.

## 3. Correção do mapeamento (W56)

Antes, um material com `aparencia.textura.imagemId = 'basica:<id>'` entrava como **procedural de cor** e o catálogo nunca
era consultado: só a cor chegava, mesmo quando o item homônimo do catálogo tinha `NormalDX.jpg`/`Roughness.jpg`.

Agora um passo puro, `completarMapasDaBiblioteca` (`apps/web/src/render/integracao/complementosTextura.ts`), roda na
view Render **depois** de `buildSceneContent` (`cenaHost.ts`): para cada material `basica:<id>` com cor no fio, procura
`catalogo:<id>` e acrescenta **só normal e rugosidade** (a cor continua sendo o `.webp` empacotado, que é a cor do 3D),
com o **mesmo `textureMapping`** do material — escala, rotação, deslocamento e repetição — e registra as `SceneTexture`
referenciadas (`colorSpace: linear`; normal com `normalConvention: 'dx'`). Um slot já preenchido (mapa de bloco, por
exemplo) vence; material com `uvSource: 'mesh'` ou sem cor no fio não é tocado. Sem catálogo, nada muda (a cor procedural
continua; o material fica na rugosidade escalar). `cenaHost.texturasDaCena` passou a disparar o download do catálogo
também quando o projeto só tem `basica:` (antes só `catalogo:`); a view reenvia a cena quando ele chega.

Escalas conferidas: madeiras 1,2 m, piso 1,5 m, tijolos 1,2 m, mármore 1,6 m, granito 1,0 m e acabamentos `comp_*` a
`1/1,35 = 0,7407 m` — todas dentro de 0,05–5 m e iguais entre biblioteca e render.

## 4. Rugosidade procedural ±0,05 — decisão

A ficha deixava opcional gerar uma variação de baixa frequência (`±0,05`) quando não há mapa de rugosidade. **Não foi
ligada nesta frente**: exigiria uma nova receita procedural de PNG linear no armazém (`proceduraisParaPng.ts`/
`armazemTexturas.ts`), um slot `roughness` extra por material e um checkpoint de GPU para provar que ±0,05 não vira
mancha nem altera o look atual. A auditoria já marca exatamente onde ela entraria (`rugosidade_sem_mapa`: concreto,
tecido e o mármore sem `Roughness` no catálogo). Fica como ajuste isolado, sem mudar o contrato.

## 5. Provas (CPU)

- `apps/web/src/render/integracao/auditoriaMapasMateriais.test.ts` — declaração por categoria, antes/depois (6 materiais),
  escala divergente, ORM de bloco, complemento (mesmo objeto sem catálogo; slots + `SceneTexture` com catálogo),
  `imagemUsaCatalogo` e determinismo. Literais: carvalho 1,2 m com normal+rugosidade; mármore 1,6 m só normal;
  `comp_corpo` com altura perdida; resumo depois = `comMapaDeCor 4, comMapaNormal 3, comMapaDeRugosidade 2`.
- `apps/web/src/render/integracao/cenaHost.test.ts` — inalterado, mas roda o caminho real (`montarCenaDoProjeto`) com o
  passo novo.

```bash
~/hestia-tools/pvitest.sh apps/web/src/render/integracao/auditoriaMapasMateriais.test.ts \
  apps/web/src/render/integracao/cenaHost.test.ts
```

## 6. Limitações e riscos

- A exportação **web** (DV-76) não carrega o catálogo: nela os mapas de normal/rugosidade continuam ausentes e a
  auditoria reporta `catalogo_ausente`. O ganho é no desktop, onde o catálogo está em cache.
- Concreto e tecido do projeto não têm textura de origem (nem `basica:`, nem catálogo): não há mapa a enviar; só a
  rugosidade escalar existe. O mesmo vale para AO/metal de catálogo (não há arquivo).
- Altura/deslocamento continua fora do contrato 1.3 (v2); normal/rugosidade são o que o fio aceita hoje.
- Nenhum passe, shader ou crate Rust foi tocado; a validação visual (normal `dx` e brilho da rugosidade) é de GPU e fica
  para o checkpoint do coordenador.
