# Material único: um modelo, um resolvedor, um armazém de texturas (B1)

Desenho de 2026-11-23. **Nenhum código de produção muda nesta ficha.** Público: quem implementa em fichas pequenas (B2, B3,
B4). Convenções: `pvitest.sh` = `~/hestia-tools/pvitest.sh <arquivos de teste>`; valores de teste são literais; nada de
Rust sem a marca **[RUST]**; o que só se prova com GPU leva **[GPU]**. Leitura prévia: `TEXTURAS-SLOTS.md`, `W9-TS.md`,
`W9-BIBLIOTECA.md`, `W9-COBERTURA.md`, `UV-CONVENCAO.md`, `CONTRATO-CENA.md §3.4–3.5, §3.10, §4`.

## 0. Decisões (resumo)

1. `MaterialUnico` é um tipo **derivado em tempo de execução**, nunca persistido. O formato salvo (`Material`,
   `FurnitureMaterial`, `MATERIAIS_DE_COMPONENTE`) não muda; três adaptadores puros o convertem. Logo nenhum projeto antigo precisa
   de migração de material.
2. Um único `resolverMaterial(ctx, alvo)` (puro) serve parede, piso, escada, abertura, bloco, componente e vidro. Hoje a lógica
   mora em `sceneExport.materialDaCena`, na síntese de `comp_*`, na síntese de vidro e em `sceneBlocos` (`materialDoAsset`,
   `#ds`, `#nu`).
3. **Id de saída**: `idBase` legado + sufixos determinísticos (`#nu`, `#ds`, `#<tipoVidro>`) + `~<hash12>` só quando há
   sobreposição. O id legado continua porque `Project.render.materialOverrides` (§3.10) usa o id do material, e porque a suíte
   atual compara ids literais. O hash de conteúdo (`chaveDeConteudo`) é a identidade da **deduplicação** e do `~`; não renomeia
   materiais existentes.
4. Um único armazém de texturas por hash de conteúdo substitui `texturasLocais.ts` + `texturasBlocos.ts` e passa a materializar
   as procedurais (`proc:`, `basica:`, acabamentos `comp_*`) em PNG determinístico.
5. Sobreposição por instância = dado opcional na instância (`sobreposicoes`), comando do modelo com desfazer, esquema 31. O
   painel do render só despacha esse comando; o contrato do sidecar não muda: a diferença sai como delta de
   entidade/material que `diffScene` (`packages/plugin-api/src/sceneSync.ts`) já calcula.
6. Contrato: só mudanças aditivas. O serde do Rust não usa `deny_unknown_fields` (conferido em `scene.rs`), então um campo novo
   opcional é ignorado por um sidecar antigo. Tudo que exige Rust fica na §5.2.

## 1. Modelo único

Arquivo novo: `packages/model/src/materialUnico.ts` (exportar em `packages/model/src/index.ts`). Sem dependência de
`@hestia/render` (a fronteira de pacotes proíbe).

```ts
export type SlotTextura = 'cor' | 'normal' | 'rugosidade' | 'metal' | 'ao' | 'emissivo' | 'alfa';
export type FonteTextura =
  | { tipo: 'catalogo'; imagemId: string }            // `Material.aparencia.textura.imagemId` (catálogo online)
  | { tipo: 'embutida'; sha256: string }               // `FurnitureTexture.sha256` (bytes no asset)
  | { tipo: 'procedural'; receita: string }            // 'proc:tijolo...' | 'basica:Wood022' | 'comp_carvalho'
  | { tipo: 'usuario'; sha256: string };               // reservado ao painel B5; mesma chave de armazém
export interface TexturaRef { fonte: FonteTextura }    // o espaço de cor vem do slot: cor = srgb, o resto = linear
export interface Mapeamento {
  modo: 'uv-da-malha' | 'planar-mundo';
  sizeM: number;            // metros por repetição (planar) ou informativo (uv-da-malha)
  rotacaoGraus: number; deslocamentoM: [number, number]; repetir: boolean;
}
export type Proveniencia = 'catalogo' | 'embutida' | 'procedural' | 'usuario' | 'cor-simples';
export interface MaterialUnico {
  nome: string;
  cor: string;                     // #rrggbb, multiplica a textura de cor (CONTRATO §3.4)
  gloss: number;                   // 0..1; o contrato converte por `glossDoContrato` (W9r)
  rugosidade?: number;             // explícita (aparencia.rugosidade); se existe, gloss do contrato = 1 - rugosidade
  metal: number; opacidade: number; // 0..1
  emissivo?: { cor: string; forca: number };   // só dado; nada o consome (v2)
  duplaFace: boolean; normalEscala: number;    // 1 = padrão
  texturas: Partial<Record<SlotTextura, TexturaRef>>;
  mapeamento: Mapeamento;          // só vale com textura
  proveniencia: Proveniencia;
}
```

Funções puras do mesmo arquivo: `chaveDeConteudo(m): string` (12 hex), `canonico(m): string`,
`aplicarSobreposicao(m, o): MaterialUnico` (§4) e `paraSceneMaterial(id, m): SceneMaterial` (nomes: `cor→color`, `metal→metalness`,
`opacidade→opacity`, `duplaFace→doubleSided`, `normalEscala→normalScale`; slots `cor|normal|rugosidade → color|normal|roughness`;
`mapeamento.modo → uvSource` (`planar-mundo` = omitido, `uv-da-malha` = `'mesh'`)). Slots `metal|ao|emissivo|alfa` ficam no
`MaterialUnico` e **não** viram contrato (§5.2).

**Forma canônica** (`canonico`): JSON sem espaços, chaves em ordem alfabética em todos os níveis, números arredondados a 4
casas, `proveniencia` e `nome` excluídos, e **omitindo os valores padrão** (`duplaFace:false`, `normalEscala:1`, `emissivo`
ausente, `rugosidade` ausente, `texturas` vazio e então também `mapeamento`). `chaveDeConteudo = blake3OfText(canonico).slice(0, 12)`
(`blake3OfText` já existe em `packages/model/src/blake3.ts`). Valores travados:
`{cor:'#ff0000',gloss:0.5,metal:0,opacidade:1}` → `{"cor":"#ff0000","gloss":0.5,"metal":0,"opacidade":1}` → `8168754991c3`; o mesmo
com `duplaFace:true` → `{"cor":"#ff0000","duplaFace":true,"gloss":0.5,"metal":0,"opacidade":1}` → `d913375f4ae6`; vidro fumê
sobre cinza `gloss 0.5` → `{"cor":"#5f6368","gloss":0.5,"metal":0,"opacidade":0.55}` → `871c2915d9d3`. `gloss: 0.50004` dá a
mesma chave que `0.5`.

### 1.1 Como os três caminhos entram sem perda

| Campo | (1) Material do projeto (`Material`) | (2) Bloco (`FurnitureMaterial` + `FurnitureTexture`) | (3) Componente (`MATERIAIS_DE_COMPONENTE`) |
|---|---|---|---|
| `cor` | `m.color` (hoje; `aparencia.cor` entra só no passo B2.6) | `fm.color`; vira `#ffffff` quando a textura embutida é enviada (igual a hoje, `sceneBlocos.ts:325`) | `m.color` |
| `gloss` / `rugosidade` | `m.gloss`; `aparencia.rugosidade` → `rugosidade` | `1 - fm.roughness` (padrão 0,1) | `m.gloss` |
| `metal` | `0` (hoje perde `aparencia.metal`; B2.6 corrige) | `min(1, fm.metallic)` | `aparencia.metal` (só quando > 0) |
| `opacidade` | `m.opacity` | `fm.opacity` | `m.opacity` |
| `texturas.cor/normal/rugosidade` | catálogo (`mapasDaTextura`, `sceneTexturas.ts`) | `cor` = `textures[fm.textureIndex]` embutida; os outros slots nascem vazios (o modelo guarda UM índice; ver B6) | `cor` procedural quando o acabamento tem receita em `texturasMobiliario.ts` (hoje o contrato não a recebe) |
| `mapeamento` | `planar-mundo`, `sizeM = escalaMetros`, rotação, deslocamento, repetir | `uv-da-malha`, `sizeM = sizeM[0] ?? 1` (o segundo valor já se perde hoje), sem rotação/deslocamento | `planar-mundo`, `sizeM = 1/1,35 = 0,7407` (o 3D usa triplanar com escala 1,35; `materiais3d.ts`) |
| `duplaFace` | `false` | do grupo (`FurnitureMeshGroup.doubleSided`) | `false` |
| `proveniencia` | `catalogo` (ou `procedural` se o `imagemId` começa com `proc:`/`basica:`) | `embutida` | `procedural` |

Variantes de vidro tingido: não são um quarto caminho, são `aplicarVariante(m, tipo)` sobre o caminho (1): `cor`, `opacidade` e `gloss` do tipo
em `APARENCIA_VIDRO` (`glassAppearance.ts`), `gloss` do material base quando o tipo não define.

## 2. `resolverMaterial`

Arquivo novo: `apps/web/src/plugins/resolverMaterial.ts` (as tabelas `APARENCIA_VIDRO` e `MATERIAIS_DE_COMPONENTE` vêm de
`@hestia/render` e entram **injetadas** em `ctx`, o resolvedor continua puro e testável em node).

```ts
export interface ContextoMaterial {
  materiais: Readonly<Record<Id, Material>>;
  componentes: Readonly<Record<Id, Material>>;                 // MATERIAIS_DE_COMPONENTE
  vidro: Readonly<Record<string, { color: string; opacity: number; gloss?: number }>>; // APARENCIA_VIDRO
  assets: Readonly<Record<Id, FurnitureAsset>>;
  catalogo: TexturasCatalogo | null; base: string;             // como TexturasDaCena hoje
  aviso?: (a: AvisoTextura) => void;
}
export type AlvoMaterial =
  | { tipo: 'projeto'; materialId: Id; vidro?: string }        // parede/piso/escada/abertura; `vidro` = glassKind
  | { tipo: 'componente'; materialId: Id; instancia?: SobreposicoesDe }
  | { tipo: 'bloco'; assetId: Id; fmIndex: number; semUv: boolean; duplaFace: boolean; instancia?: SobreposicoesDe };
export interface MaterialResolvido { id: string; chave: string; material: MaterialUnico; scene: SceneMaterial; texturas: TexturaRef[] }
export function resolverMaterial(ctx: ContextoMaterial, alvo: AlvoMaterial, slot?: string): MaterialResolvido | null;
```

Algoritmo (ordem fixa; cada passo é uma função pura exportada, testada isolada):

1. **Base.** `projeto`: `ctx.materiais[id]` (inexistente → `null`, o chamador cai no material principal, como hoje em
   `materialDoGrupo`). `componente`: `ctx.materiais[id] ?? ctx.componentes[id]` (o projeto vence, como `materialNoProjeto`/W9-BIBLIOTECA
   pendência 2). `bloco`: `ctx.materiais[fm.id]` convertido; sem ele, `deMaterialDeBloco(fm)`; **se o material do projeto já tem textura de
   catálogo, ela vence a embutida** (regra atual, `sceneBlocos.ts` `materiaisBase.get(fm.id)?.textures?.length`).
2. **Vidro.** `alvo.vidro` conhecido em `ctx.vidro` → `aplicarVariante`; desconhecido → ignora (cai no base, como hoje). Sufixo `#<tipo>`.
3. **Malha.** `semUv` → remove `texturas` de `modo: 'uv-da-malha'` (sufixo `#nu`); `duplaFace` → `duplaFace: true` (sufixo `#ds`). Ordem dos
   sufixos como hoje: `#nu` depois `#ds`; vidro antes (`<base>#<tipo>`).
4. **Sobreposição** (§4), só se `alvo.instancia?.[slot]` existir: `ajuste` → `aplicarSobreposicao`; `ref` → `deMaterialDoProjeto(ctx.materiais[ref])`
   mantendo `duplaFace`/`semUv` do passo 3. Sobreposição com `ref` inexistente: ignora e chama `ctx.aviso({codigo:'sobreposicao_orfa',…})`.
5. **Saída.** `chave = chaveDeConteudo(material)`; `id = idBase + sufixos + (sobreposição ? '~' + chave : '')`. Dois alvos com mesmo `idBase`,
   sufixos e sobreposição normalizada geram o MESMO `id`; o exportador guarda `Map<id, MaterialResolvido>` e emite cada id uma vez
   (hoje isso é feito à mão em quatro lugares). Ids legados diferentes com conteúdo igual **não** se fundem (decisão 0-3).

Casos que viram teste de unidade (`resolverMaterial.test.ts`, valores literais):

- Projeto `mat_a` cor `#808080`, gloss 0,5, sem textura: `id = 'mat_a'`, `scene = {id:'mat_a',name,color:'#808080',gloss:0.375,opacity:1}` (W9r: `0,75 × 0,5`; sem chaves extras).
- Vidro `mat_vidro` + `smoke`: `id = 'mat_vidro#smoke'`, `color '#5f6368'`, `opacity 0.55`, `gloss` do base (`0,75 ×`). `kind: 'desconhecido'`: `id = 'mat_vidro'`.
- Bloco `fm.id='m1'`, `semUv`, `duplaFace`: `id = 'm1#nu#ds'`, sem `textures`, `doubleSided: true`.
- Sobreposição `{tipo:'ajuste', cor:'#ff0000'}` sobre cinza `#808080` gloss 0,5 opaco: `id = 'm1~8168754991c3'`, chave `8168754991c3` (a canônica da §1).
- Idempotência: `resolverMaterial` duas vezes com a mesma entrada devolve objetos `toEqual`; a entrada não é mutada (`Object.freeze` profundo no teste).

## 3. Armazém único de texturas

Arquivos novos em `apps/web/src/render/integracao/`: `limitesTextura.ts`, `avisosTextura.ts`, `armazemTexturas.ts`,
`proceduraisParaPng.ts`; em `packages/render/src/model3d/`: `pngDeterministico.ts`. `texturasLocais.ts` e `texturasBlocos.ts`
**ficam como fachadas** que reexportam os mesmos símbolos públicos (`prepararTexturasParaSidecar`, `prepararTexturasDeBlocos`,
`texturaLocalDeBloco`, `esquecerCacheTexturasLocais`, `esquecerTexturasDeBlocos`, `avisoDeTexturaDeBloco`, `gravarTexturaNoDesktop`,
`nomeDaTexturaLocal`, `TEXTURA_LIMITE_BYTES`, `TEXTURA_TIMEOUT_MS`): os testes atuais continuam valendo sem edição.

- **Limites** (`limitesTextura.ts`, fonte única; os nomes antigos viram reexportação): `TEXTURA_LIMITE_BYTES = 33_554_432`,
  `TEXTURA_LADO_MAX = 8192`, `TEXTURA_ORCAMENTO_BYTES = 268_435_456`, `TEXTURA_TIMEOUT_MS = 20_000`. Custo decodificado
  `ceil(w·h·4·4/3)`; sem dimensões, `byteLength × 8` (regra atual de `custoDecodificadoDeTextura`).
- **Avisos** (`avisosTextura.ts`): `CodigoAvisoTextura` = os 7 de hoje (`indice_invalido | formato_invalido | acima_do_limite |
  dimensao_acima_do_limite | orcamento_excedido | ausente_no_projeto | gravacao_falhou`) + `uri_invalida | host_nao_permitido |
  http_erro | download_falhou | procedural_falhou | sobreposicao_orfa`. `AvisoTexturaBloco` vira alias de `AvisoTextura`. Um só
  `avisarUmaVez(aviso, saida)` com a chave `codigo|textureId|materialId` (a de `avisoDeTexturaDeBloco` hoje); o texto `detalhe`
  das mensagens atuais fica idêntico. Hoje os avisos do catálogo vão em texto cru e se repetem a cada cena; passam a sair uma
  vez por sessão.
- **Chave do armazém** (`Map` da sessão): `cat:<textureId>|<etag>` (catálogo), `emb:<sha256>` (embutida),
  `proc:<receita>@<versaoGerador>` (procedural); valor `{ nome, blake3 }`. Gravação única `gravarTexturaNoDesktop` (o gravador
  duplicado deixa de existir); `nome` mantém o formato atual (`<textureId sanitizado>.jpg|png`, `bloco-<32hex>.png|jpg`) para
  a `uri` do contrato não mudar. Dois ids com os mesmos bytes compartilham o arquivo (índice `blake3 → nome`).
- **Orçamento**: continua contando só o que o TS conhece em dimensões (embutidas e procedurais). O catálogo (dimensões
  desconhecidas até gravar) fica fora da conta, como hoje; os mais repetidos têm prioridade.
- **API única**: `prepararTexturas(conteudo, project, deps)` faz catálogo (https de host permitido), embutidas (`bloco-…`,
  `sha256:` provisório) e procedurais; as duas funções atuais chamam-na. Idempotente; sem pendência devolve o próprio objeto.
- **Procedurais → PNG**: `codificarPngRgba(w, h, rgba): Uint8Array` em `pngDeterministico.ts`: assinatura PNG, IHDR 8 bits RGBA, UM
  IDAT com zlib em blocos **armazenados** (sem compressão, sem `CompressionStream`, para os bytes não dependerem do motor), CRC-32
  e Adler-32 próprios, IEND. Prova literal (1×1 vermelho opaco, 73 bytes):
  `89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c48900000010494441547801010500faff00ff0000ff050001fffa5c88d10000000049454e44ae426082`;
  2×2 (`ff0000ff 00ff00ff 0000ffff ffffffff`) tem 86 bytes e começa em `89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d24`;
  todo PNG termina em `0000000049454e44ae426082`. `proceduraisParaPng.ts` converte: (a) acabamentos `comp_*`: os pixels RGBA de
  `obterTexturasAcabamento(id).map` (`DataTexture`, 128×128, já puro) → PNG, receita = id do acabamento; (b) `proc:` (canvas 2D
  de retângulos sem suavização, 256×256): `getImageData` → PNG; (c) `basica:<id>` (`.webp` do app): decodificar por
  `createImageBitmap` + `OffscreenCanvas` → PNG (decodificador injetável para teste). Falha → `procedural_falhou` e o material
  fica na cor. Só o slot `cor`; o relevo (`bumpMap`) vira `normal` num passo futuro (§7).

## 4. Sobreposições por instância

**Dados** (`packages/model/src/sobreposicoes.ts`, tipos reexportados por `types.ts`):

```ts
export type SlotId = string;   // 'b:<contentHash[0..12]>:<fmIndex>' (bloco) | 'c:<materialId do grupo>' (componente)
export type Sobreposicao =
  | { tipo: 'ajuste'; cor?: string; gloss?: number; metal?: number; opacidade?: number;
      mapeamento?: Partial<Mapeamento>; texturas?: Partial<Record<'cor' | 'normal' | 'rugosidade', FonteTextura | null>> } // null = remove
  | { tipo: 'ref'; materialId: Id };                       // usa outro material do projeto (inclui o catálogo de materiais)
export type SobreposicoesDe = Readonly<Record<SlotId, Sobreposicao>>;
// Furniture.sobreposicoes?: SobreposicoesDe;   Component.sobreposicoes?: SobreposicoesDe;
```

- **Identidade do slot.** Bloco: `b:` + 12 primeiros hex de `asset.contentHash` + `:` + índice em `asset.materials` (o asset é imutável após
  a importação, então o índice é estável; o hash protege contra trocar o `assetId` por outro asset). Componente: `c:` + o id de material
  resolvido do grupo (`comp_corpo`, `comp_nogueira`…). Limitação aceita: trocar o acabamento da instância (`values.acabCorpo`) muda o id do
  grupo e deixa a sobreposição órfã (aviso `sobreposicao_orfa`, nunca erro). Paredes, pisos e escadas **não** usam esta estrutura: o
  pintar por face já existe (`setFacePaint`, `facePaint.ts`) e chega ao resolvedor como `materialId` do grupo.
- **`aplicarSobreposicao(m, o)`** (pura, em `materialUnico.ts`): `cor` só `#rrggbb`; `gloss/metal/opacidade` fixados em 0..1; `mapeamento`
  parcial sobre o do material; `texturas.<slot>: FonteTextura` põe, `null` remove (e `mapeamento.modo` não pode virar `uv-da-malha` num
  material sem UV: o passo 3 do resolvedor reaplica `#nu`). Não toca `proveniencia`, só a recalcula (`usuario` se `fonte.tipo==='usuario'`).
- **Comandos** (`packages/model/src/sobreposicaoCommands.ts`, no padrão de `furniture/commands.ts`: `isSobreposicaoCommand`,
  `applySobreposicaoCommand`, `sobreposicaoLabel`, registrados em `commands.ts` e `labelOf`):
  `{ type:'setSobreposicao'; alvo:{kind:'furniture'|'component'; id:Id}; slot:SlotId; valor:Sobreposicao|null; aplicarATodas?:boolean }`.
  `valor:null` remove. Validações (lançam `Error` com texto pt/en como os outros): alvo inexistente, `slot` fora de `/^(b:[0-9a-f]{12}:\d+|c:[A-Za-z0-9_]+)$/`,
  cor inválida, `ref` para material inexistente. **Desfazer/refazer** vêm de graça do `ProjectStore` (immer, um `exec` = um passo).
- **"Aplicar a todas"**: `aplicarATodas: true` copia o mesmo valor para todas as instâncias existentes com o mesmo `assetId` (bloco) ou
  `familyId` (componente), num único comando, portanto um único desfazer. Não cria padrão do asset: instâncias futuras não herdam (pergunta aberta 1).
- **Persistência e migração**. `SCHEMA_VERSION` 30 → 31 (`types.ts`); `migrations[30] = (raw) => ({ ...raw })` em `migrate.ts` (sem
  reescrita, como a 29 → 30); `normalizarSobreposicoes(project)` roda no fim de `migrateProject`: remove entradas de forma inválida (cor não
  hex, tipo desconhecido, número não finito), fixa 0..1 e preserva o resto, sem tocar projeto que não as tem (idempotente).
  Um programa 30 recusa arquivo 31 (`SchemaError`), que é o que se quer: evita perder sobreposições ao salvar. Antes de começar B4, conferir
  se outro ramo já usou 31 (os testes `esquema30.test.ts`, `renderSettings.test.ts:392` e `wallCurtainMigracao.test.ts:50` afirmam 30).
- **Do dado ao contrato** (sem tocar `plugin-api` nem Rust): `sceneBlocos.ts` lê `e.sobreposicoes` do `Furniture`; para cada parte e
  material do grupo chama `resolverMaterial(..., instancia, slotId)`. Sem sobreposição o `id` é o de hoje e a malha é a compartilhada.
  Com sobreposição, a entidade usa uma **malha de variante** com os `groups[].materialId` trocados pelo id `…~hash` (o id entra no hash HSM1 da
  malha, `meshHash.ts`, então o hash muda; cache por `(def, assinatura das sobreposições)`; instâncias com o mesmo conjunto compartilham a
  variante). Componentes: `extractElementMeshes` já devolve malha por elemento, então só os `groups` do elemento são remapeados.
  `diffScene` então emite: `material.add` do `…~hash` novo, `entity.update` da instância (a malha de variante tem hash novo) e
  `material.remove` do `…~hash` antigo, e **nada** para as outras instâncias. Custo conhecido: a geometria da instância editada é reenviada
  uma vez; o remapeamento sem reenvio (`entity.materialMap`) exige Rust e é o item C-RUST-2 (§5.2).
- **Como o painel (B5) usa isto**: despacha `store.exec([{ type:'setSobreposicao', … }], rótulo)`; o `cenaHost` já remonta a cena a cada
  versão do projeto. O painel não importa `plugin-api` nem conhece texturas. Ajuste contínuo (deslizar): confirmar só ao soltar; a prévia
  ao vivo usa os overrides de render do §3.10 (por material, não por instância) e não faz parte desta entrega.

## 5. Compatibilidade

### 5.1 O que não pode mudar de aparência

| Caso | Garantia | Prova |
|---|---|---|
| Asset sem `uvConvention` (legado) | continua com `v' = 1 − v` na exportação e `flipY` no 3D; `MaterialUnico` não toca UV, só `mapeamento.modo` | `sceneUvCompatibilidade.test.ts`, `sceneUvBlocos.test.ts` |
| Projeto sem `sobreposicoes` | saída byte a byte igual (ouro da B2) | `sceneOuro.test.ts` |
| Ids de material | `mat_*`, `comp_*`, `<fm.id>#ds/#nu/#nu#ds`, `<base>#<tipo>` inalterados | `sceneCoberturaAberturas`, `sceneBiblioteca`, `sceneBlocos` |
| `uri`/`id` de textura | `Bricks003:color`, `bloco-<32hex>.png` inalterados até a B3.6 | `texturasLocais.test.ts`, `texturasBlocos.test.ts` |
| `Project.render.materialOverrides` | segue por id de material; o resolvedor não o toca | `renderSettings.test.ts` |

### 5.2 Mudanças de contrato (todas aditivas; o Rust antigo ignora campo desconhecido)

TS puro, sem Rust: `SceneTexture.colorSpace?: 'srgb' | 'linear'` emitido (campo já existe no Rust; muda o hash da cena); `alphaMode`/`alphaCutoff`/
`normalScale` expostos no tipo TS (`plugin-api/src/scene.ts`); nenhum outro.

**Exigem Rust (fichas separadas, fora de B2–B4; marcar `[RUST]`):**

| Id | Mudança | Onde | **[GPU]** para validar? |
|---|---|---|---|
| C-RUST-1 | slots `metalness`/`ao`/`emissive` em `textures[].slot`; `emissive` no material | `scene.rs` (`TextureSlot`), `validate.rs`, `upload.rs`, `gbuffer.wgsl`, `screen.wgsl` | Sim (olho/ΔE) |
| C-RUST-2 | `SceneEntity.materialMap?: Record<id,id>` (troca de material por instância sem reenviar malha) | `scene.rs`, `validate.rs`, resolução de grupo | Sim, leve (um quadro) |
| C-RUST-3 | convenção do normal (`NormalDX` → GL) | `upload.rs` ou bucket `NormalGL.jpg` | Sim |
| C-RUST-4 | `alphaMode: mask` + passe transparente (E9) | `validate.rs`, `gbuffer.wgsl`, `frame_graph.rs` | Sim |

Versão: qualquer item acima sobe `SCENE_CONTRACT` (`render-scene/1.2` → `1.3`, `crates/render/render-core/src/params.rs`) e é anunciado em
`hello.features`; o TS só emite o campo novo quando a feature existe. Até lá o resolvedor mantém o dado em `MaterialUnico` e o descarta no
`paraSceneMaterial`.

## 6. Plano de fichas

Rede de segurança já existente (rodar sempre): `sceneExport.materiais`, `sceneExport.projeto`, `sceneBlocos`, `sceneCoberturaAberturas`,
`sceneCoberturaBlocos`, `sceneBiblioteca`, `sceneUvBlocos`, `sceneUvCompatibilidade`, `sceneTexturas`, `texturasSlots.lacunas` (em
`apps/web/src/plugins/`) e `texturasLocais`, `texturasBlocos`, `cenaHost` (em `apps/web/src/render/integracao/`). Comando:
`~/hestia-tools/pvitest.sh <esses arquivos>`. Todas as fichas são TypeScript; **nenhuma toca `crates/`**.

### B2: núcleo puro (tipos, chave, resolvedor), saída idêntica

- **Possui**: `packages/model/src/materialUnico.ts` (+ `.test.ts`, export em `index.ts`), `apps/web/src/plugins/resolverMaterial.ts`
  (+ `.test.ts`), `apps/web/src/plugins/sceneOuro.test.ts` + `apps/web/src/plugins/__ouro__/*.json`; edita `sceneExport.ts`,
  `sceneBlocos.ts`, `sceneTexturas.ts`.
- **Proibido**: `crates/`, `packages/plugin-api`, `packages/render`, `texturasLocais.ts`, `texturasBlocos.ts`, `migrate.ts`, `commands.ts`.
- **Ordem**: B2.0 gerar o ouro ANTES de qualquer edição (commit próprio): `sceneOuro.test.ts` monta o projeto de `sceneExport.projeto.test.ts`
  e grava `materials`, `textures` e, por entidade, `{id, materialIds, groups, mesh.hash}` em JSON; o teste compara com o arquivo. B2.1 tipos,
  `canonico`, `chaveDeConteudo`, `paraSceneMaterial`, `aplicarSobreposicao` (com testes das §1 e §4). B2.2 adaptadores `deMaterialDoProjeto`,
  `deMaterialDeComponente`, `deMaterialDeBloco`. B2.3 `resolverMaterial` (sem ligar sobreposição ao exportador). B2.4 `sceneExport.ts`
  passa a usar o resolvedor para projeto, depois componentes, depois vidro, rodando o ouro a cada passo. B2.5 `sceneBlocos.ts` (`materialDoAsset`,
  `#ds`, `#nu`). B2.6 (commit à parte, **muda a saída**): `aparencia.rugosidade`/`aparencia.metal` do material do projeto chegam ao contrato
  (P1 #2 de `TEXTURAS-SLOTS §4`); só materiais com esses campos mudam; atualizar o ouro e citar o diff no commit.
- **Aceite**: ouro idêntico de B2.0 a B2.5; `resolverMaterial` é o único lugar com `{ ...base, id, color: ap.color` (vidro) e com `#nu`/`#ds`
  (`grep` retorna só o resolvedor); testes da §2 verdes. **Teste B2.6**: material com `aparencia.rugosidade = 0.2` e `aparencia.metal = 0.9`
  → `gloss 0.8`, `metalness 0.9`.
- **Riscos**: `JSON` do ouro grande (guardar só hashes de malha); ordem de chaves do objeto muda o `JSON.stringify` (usar comparação
  `toEqual`, não string); não mudar a ordem de emissão `sort` por id.

### B3: armazém único de texturas e procedurais em PNG

- **Possui**: `apps/web/src/render/integracao/{limitesTextura,avisosTextura,armazemTexturas,proceduraisParaPng}.ts` (+ testes),
  `packages/render/src/model3d/pngDeterministico.ts` (+ teste, export em `index.ts`); reduz `texturasLocais.ts` e `texturasBlocos.ts`
  a fachadas; `sceneBlocos.ts` só troca as constantes por import de `limitesTextura.ts` (mesmos nomes reexportados).
- **Proibido**: `crates/`, `resolverMaterial.ts`, `packages/model`, `plugin-api` (exceto B3.6).
- **Ordem**: B3.1 `limitesTextura` + `avisosTextura` (testes atuais verdes). B3.2 `armazemTexturas` com gravação única e chave por hash.
  B3.3 `prepararTexturas` único; fachadas. B3.4 `codificarPngRgba` (independente: pode andar em paralelo a B2). B3.5 `proceduraisParaPng`
  atrás de `opcoes.procedurais` (padrão `false`; **depende de B2**: usa `FonteTextura`). B3.6 (commit à parte, **muda a saída**): ligar
  procedurais (materiais `comp_*`, `proc:`, `basica:` ganham `Color` no contrato com `planar-mundo`, `sizeM 0.7407` para acabamentos) e emitir
  `SceneTexture.colorSpace`; atualizar o ouro (só texturas/materiais afetados).
- **Aceite**: `texturasLocais.test.ts` e `texturasBlocos.test.ts` verdes sem edição em B3.1–B3.5; o PNG da §3 bate byte a byte; mesma
  textura pedida por dois materiais grava UMA vez (`gravarTextura` chamado 1×); aviso repetido na sessão chama a saída 1×; 33_554_433 bytes →
  `acima_do_limite`; largura 8193 → `dimensao_acima_do_limite`; orçamento 256 MiB respeitado (teste existente de `sceneBlocos`).
- **Riscos**: decodificar `.webp` só existe no webview (testar com decodificador injetado); `getImageData` do canvas de `proc:` deve usar
  retângulos sem suavização, senão o PNG varia por motor (se variar, só perde cache, nunca corrompe); mapa triplanar (3D) ≠ planar (render):
  paridade aproximada, aceita.

### B4: sobreposições por instância (modelo, comando, migração, exportação)

- **Possui**: `packages/model/src/{sobreposicoes,sobreposicaoCommands}.ts` (+ testes), campos em `furniture/types.ts` e `types.ts` (`Component`),
  `commands.ts` (registro), `migrate.ts`, `SCHEMA_VERSION` em `types.ts`, `sceneBlocos.ts` e `sceneExport.ts` (ligação), testes de versão
  (`esquema30.test.ts` → `esquema31.test.ts`, `renderSettings.test.ts`, `wallCurtainMigracao.test.ts`).
- **Proibido**: `crates/`, `packages/plugin-api`, `packages/render`, armazém de texturas (B3).
- **Ordem**: B4.1 tipos + `normalizarSobreposicoes` + migração 30 → 31. B4.2 comando + desfazer. B4.3 ligação em `sceneBlocos` (malha de variante
  com cache). B4.4 ligação em `sceneExport` (componentes). B4.5 "aplicar a todas".
- **Aceite (valores literais)**: projeto 30 sem campo migra para 31 sem outras diferenças (`toEqual` ao original com `schemaVersion: 31`); ajuste
  `{tipo:'ajuste', cor:'#ff0000'}` no slot `b:<12hex>:0` de uma de três instâncias do mesmo asset: a entidade editada tem
  `groups[0].materialId === 'm1~<chave>'`, as outras duas mantêm `'m1'` e a malha compartilhada (mesmo `mesh.hash`); `diffScene` entre antes e
  depois = `[material.add, entity.update]`, nada além; `undo` volta ao ouro; `aplicarATodas` põe `~` nas 3 e **um** `undo` desfaz as 3; cor
  `'vermelho'` lança; `ref` para id inexistente lança; sobreposição com slot órfão: exporta como sem sobreposição e chama `aviso` 1×
  (`sobreposicao_orfa`); arquivo com `sobreposicoes` malformadas abre e as limpa.
- **Riscos**: conflito de versão de esquema com outros ramos; malha de variante multiplica memória se o usuário edita muitas instâncias
  (aceito até C-RUST-2); limite de 64 grupos e de materiais por cena (variantes `~` contam como material).

### B5: painel de edição de textura no render (fora de escopo agora)

Depende de B2–B4. Contrato do painel: lê `resolverMaterial(...)` para mostrar o estado e despacha `setSobreposicao`; escolher imagem do
usuário exige definir o armazenamento `FonteTextura.tipo === 'usuario'` (bytes no projeto, como `FurnitureTexture`) e passa pelo armazém da B3.

### B6 (futuro, não numerada no pedido): vários mapas por material de bloco

`FurnitureMaterial.texturas?: Partial<Record<SlotTextura, number>>` (índices em `asset.textures`; `textureIndex` continua sendo a cor) e leitores
`@hestia/io` (gltf, depois skp) preenchendo `normal`/`rugosidade` (G do ORM). Sem Rust para normal/rugosidade; metal/AO/emissivo esperam C-RUST-1.

## 7. O que NÃO fazer

- Passe transparente e `alphaMode` (E9): `opacity < 1` continua sem efeito visível no render; o alfa do PNG continua descartado.
- AO, emissivo, metal e altura **por textura**, `displacement`: C-RUST-1, v2.
- Mudar ids de material existentes para hash, renomear `comp_*`, tocar `UV-CONVENCAO` ou a inversão do legado.
- Alinhar cor × tint do 3D com o contrato (item 4 de `TEXTURAS-SLOTS §4`): divergência conhecida, ficha própria.
  A fórmula de rugosidade **foi resolvida na W9r**: o contrato leva `gloss = 0,75 × gloss` quando não há
  `aparencia.rugosidade` (função única `glossDoContrato`, `resolverMaterial.ts`), de modo que `roughness = 1 − gloss` do
  sidecar iguala `1 − gloss·0,75` do 3D; com `aparencia.rugosidade` explícita continua `gloss = 1 − rugosidade`.
- Normal a partir do relevo procedural, mapa de normal do catálogo em GL (C-RUST-3), WebP no contrato, web/WASM (congelado, `DV-76`).
- Persistir `MaterialUnico`; padrão de sobreposição no asset/família; UI do painel.

## 8. Perguntas em aberto para o dono

1. **"Aplicar a todas"** vale só para as instâncias que existem hoje (decisão deste desenho) ou deve virar padrão do asset/família, valendo
   também para as próximas inseridas?
2. A sobreposição aparece **só no render** (decisão: como `Project.render.materialOverrides`) ou também no Modelo 3D? No segundo caso a B4 passa a
   mexer em `packages/render/src/model3d` (lotes por material).
3. Subir o esquema para **31** (decisão: um programa antigo recusa o arquivo) ou manter 30 e apenas aditivo, como foi com `Project.render` (`D-R-SCHEMA-BUMP = A`)?
4. Ligar por padrão (B3.6) as **texturas procedurais** nos móveis da biblioteca? Hoje o render mostra cor chapada nos acabamentos e o 3D mostra madeira/mármore
   procedural; ligar muda a aparência de todos os móveis no render.
5. Autorizar uma **janela de GPU** e fichas Rust para C-RUST-1 (metal/AO/emissivo), C-RUST-2 (`materialMap`) e C-RUST-3 (normal GL), e em que ordem
   frente ao passe transparente (E9)?
