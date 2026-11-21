# Registro único de decisões — gate F0 (F0.22 · atualizado na F0.35)

**Task:** F0.22 (consolidação normativa) · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Atualização:** F0.35 (incorporação das propostas F0.29/F0.30) · 2026-11-21 — ver §7.
**Corrige:** item 9 do Top 10 e §2.2/§2.4 da `REVISAO-CONSISTENCIA.md` (C23/C24; duplicidades U5/D8, U13/D2,
D5/D14/U9, D9/camadas).
**Regra:** este é o **registro único**. Os IDs originais (`D*`, `U*`, `C*`, `A*`, `G*`) continuam válidos como
**aliases** para rastreabilidade; o ID estável é `D-<tema>`.

Legenda de status:
- **FECHADA** — decisão tomada nesta consolidação; o comportamento já está escrito na spec indicada.
- **FECHADA (ratificar)** — proposta fechada; o dono ratifica no gate F0 sem reabrir o desenho.
- **ADIADA** — fora da v1, com dono e fase.
- **PENDENTE (dono)** — só o dono decide; bloqueia o gate se não houver ratificação.

> **Vocabulário único (F0.35).** A partir da §7 o status usa três valores, equivalentes aos anteriores:
> **`ratificada`** = FECHADA (inclui “FECHADA (ratificar)” já confirmada pelo dono); **`pendente de ratificação`** =
> proposta fechada com desenho pronto, faltando só o “sim” do dono (= “FECHADA (ratificar)”); **`aberta`** = sem
> desenho fechado ou adiada com fase/dono (= ADIADA/PENDENTE). As tabelas de §1–§3 mantêm a grafia original.

Legenda de dono: **DONO** = dono do produto; **ARQ** = arquitetura/protocolo; **UI** = produto/UI;
**RENDER** = time de render; **COORD** = coordenador do plano; **IO** = import/export.

---

## 0. Sumário e contagem de pendências (F0.35)

| § | Conteúdo | IDs |
|---|---|---|
| 1 | Decisões que fecham o gate F0 | `D-LAYOUT-PALCO` … `D-PRESET-MAPA` (16) |
| 1.1 | Escopo de terreno/vegetação/água | `D-ESCOPO-TERRENO` |
| 2 | Decisões fechadas por consolidação normativa | `D-ATMOSFERA-NORMATIVA` … `D-F0.23-PARCIAL` (21) |
| 3 | Decisões adiadas (dono e fase) | 19 IDs (as duas da F1 saíram para §7.2) |
| 4 | Duplicidades resolvidas | 8 pares |
| 5 | Pendências do dono no gate | `D-ESCOPO-TERRENO`, `D-APROVACAO-SPECS` |
| 6 | Critérios de pronto do registro | checklist |
| 7 | **Incorporações F0.35** — `Project.render` (9 × `D-R-*`), F1 técnica (3 × `D-*`), conflitos `C-R1…C-R9` | 12 + 9 conflitos |

**Contagem de pendências de ratificação: 14.**
- **12 novas** (§7): 9 `D-R-*` + `D-WEB-BUDGETS` + `D-TEXTURA-WEB` + `D-SHM-IPC`. Dessas, **9 bloqueiam** a fase
  indicada (`D-R-BLOCO`, `D-R-SCHEMA-BUMP`, `D-R-OUTPUT`, `D-R-HDRI-HASH`, `D-R-OVERRIDE`, `D-R-VALIDACAO`,
  `D-WEB-BUDGETS`, `D-TEXTURA-WEB`, `D-SHM-IPC`) e **3 não bloqueiam** (`D-R-IFC`, `D-R-SEED`, `D-R-PRESETS`).
- **2 pré-existentes** (§5): `D-ESCOPO-TERRENO` e `D-APROVACAO-SPECS`, ambas bloqueantes.
- Conflitos `C-R*` no snapshot de 2026-11-21: **abertos C-R4, C-R5, C-R6, C-R7** (4); **resolvidos** C-R1, C-R2,
  C-R8, C-R9; **parcial** C-R3 (localização corrigida, falta `hash`). Detalhe em §7.3. (C-R9 foi corrigido pela
  F0.34 durante a janela desta task; a premissa “C-R9 real” valia no início, não no snapshot final.)

---

## 1. Decisões que fecham o gate F0 (§2.2 da revisão)

| ID estável | Aliases | Tema | Decisão | Status | Dono | Critério de pronto |
|---|---|---|---|---|---|---|
| `D-LAYOUT-PALCO` | D2, U13 | Aba Render em palco inteiro × split | **Palco inteiro na v1** (uma sessão, um canvas, um painel); split é v2 | FECHADA | UI | UI §2/§13 e FLUXO §3 sem “split na v1” |
| `D-STILL-ABA` | D3, D11 | Still sobrevive a trocar de aba / segundo plano | **Cancela com confirmação**; sem segundo plano na v1 | FECHADA | UI/RENDER | FLUXO §3.3/E6 e UI §9 iguais |
| `D-BACKEND-MORNO` | D4 | Backend “morno” por 60 s | **Para** ao fechar a view na v1; medir boot no F1 | FECHADA | ARQ | FLUXO §3, ARQUITETURA §3 |
| `D-CAMADAS` | D9, C? | Camadas na v1 | **Contrato aceito, implementação v2**; v1 recusa `layers` não vazio com `unsupported_feature` | FECHADA | ARQ/RENDER | CONTRATO §4.4/§8, PROTOCOLO §3.6/§4.4, SCHEMAS §2.3; teste 20 sai do gate F1/F4 (C16) |
| `D-CAMERA-PERSISTE` | D10 | Câmera persiste na sessão | **Sim** via `sessionStorage`; job nunca é retomado | FECHADA | UI | FLUXO §5.3 |
| `D-HDRI` | D5, D14, U9 | Onde vive o HDRI | **Caminho relativo + hash** em `<projeto>/Render/`; embutir é v2; seletor + chip + “Religar…” | FECHADA | UI/ARQ | FLUXO §5.5, CONTRATO §3.5 |
| `D-EDIT-TOOLS` | U1 | Ferramentas de edição no Render | **Desabilitar** com “Volte à edição”; “Fechar render” é a saída | FECHADA | UI | UI §9/§13 |
| `D-HUD` | U2 | HUD auto-ocultar | **6 s** para dicas; linha de estado sempre visível | FECHADA | UI | UI §6 |
| `D-PAINEL-ESTREITO` | U3 | Painel no estreito | **Folha inferior** com puxador | FECHADA | UI | UI §2.4 |
| `D-GALERIA-TELA` | U4 | Galeria em tela cheia | **Tela cheia na view** | FECHADA | UI | UI §8.1 |
| `D-MATERIAIS-ORDEM` | U6 | Ordem dos materiais | **Uso na cena**, depois nome | FECHADA | UI | UI §7.7 |
| `D-SAFE-FRAME` | U11 | Safe frame automático | **Automático** sempre que o aspecto diferir, com toggle | FECHADA | UI | UI §7.9 |
| `D-TERRENO-ENTIDADE` | C2 | Terreno: entidade × bloco | **Entidade `kind:"terrain"`** (como o exemplo), com `terrain.entityId` | FECHADA | RENDER/ARQ | CONTRATO §3.2/§3.8 |
| `D-LIMITES-GPU` | C8 | Limites exatos por GPU | **Anunciar no `hello`** e calibrar no F1/F2 | FECHADA (ratificar) | ARQ | CONTRATO §7.1, PROTOCOLO §2.1 |
| `D-WEBGPU` | A3, A4 | WebGPU: limites e qualidade | **Anunciar limites; sem fallback silencioso; medir cedo** | FECHADA (ratificar) | ARQ | ARQUITETURA §4.4, BENCHMARK §5.1 |
| `D-PRESET-MAPA` | G1, G4 | Rótulo de `RenderQuality` e mapa dos presets | **Adotar os 5 nomes canônicos** (`draft/medium/high/ultra/capture`) e a tabela F0.16 §7 reconciliada; o rótulo do Enscape não dirige o Hestia | FECHADA | RENDER | SCHEMAS §3 + SPEC-QUALIDADE §7 |

> **Movidas na F0.35.** `D-TEXTURA-WEB` deixou esta tabela (era `ADIADA (F1)`) e virou proposta fechada
> (**pendente de ratificação**) em §7.2; `D-WEB-BUDGETS` e `D-SHM-IPC` saíram de §3 pelo mesmo motivo. O status
> anterior de cada uma está registrado em §7.2, sem duplicar a decisão.

### 1.1 Escopo de terreno/vegetação/água (C17)

| ID estável | Aliases | Decisão | Status | Dono |
|---|---|---|---|---|
| `D-ESCOPO-TERRENO` | C17, F0.15 §7 | **v1 = terreno apenas** (entidade + `ground.mode` project/plane/none). **Grama e água = v2/F6.** | **RATIFICADA pelo dono em 2026-11-21 (opção A)** | DONO |

- Escrito em PLANO (fase/portão), CONTRATO §3.8/§8, VALIDACAO §4 e BENCHMARK §1.1.
- Se o dono escolher a opção B (grama/água na v1), a decisão exige: campos `water`/`vegetation`/`terrain.layers`
  no contrato, fase/portão próprios e um caso de benchmark. **Não** se declara v1 sem esses três.
- A infraestrutura de alpha-test pode existir no renderer, mas **não é feature anunciada** na v1.

---

## 2. Decisões fechadas por consolidação normativa (F0.22)

| ID estável | Aliases | Tema | Decisão | Onde |
|---|---|---|---|---|
| `D-ATMOSFERA-NORMATIVA` | C01 | Qual spec de atmosfera vence | **V2 + COMPLEMENTO normativas**; v1 histórica | SCHEMAS §0; notas de topo das 3 specs; UI/FLUXO/BENCHMARK (topo) |
| `D-SHADER-CODEC` | C02 | Codec dos shaders | **Resolvido** (F0.9, `CR` + `+0x0A`); lacuna 4 fechada | SHADER-CODEC; INVENTARIO §2.1; SPEC-ATMOSFERA §6 |
| `D-JOB-SCHEMA` | C03, C04 | Request/response de job | **Um schema**: `output` no pedido, `outputs[]` no `done`, pins obrigatórios | SCHEMAS §2; PROTOCOLO §3.6; FLUXO §6.1; BENCHMARK §3.1 |
| `D-QUALIDADE-5` | C05, C06 | Taxonomia `capture` × `ultra` | **5 valores canônicos**; `capture` não é alias de `ultra` | SCHEMAS §3; UI §7.11; FLUXO §6.3; BENCHMARK §3.1/§5.1; SPEC-QUALIDADE §7 (F0.16) |
| `D-PRESET-RECONCILIA` | C06 | F0.16 × F0.13/F0.14 | **4 cascatas**, PCSS 4/8/8/8/8 taps por preset, GI off na v1, FXAA v2 | SCHEMAS §3.2; F0.16 §7; F0.13 §6.1; F0.14 §7.3 |
| `D-GATE-LOCAL` | C07 | Gate local × paridade | **Dois gates**: local (golden + revisão + orçamento) e paridade (Windows pós-F4) | BENCHMARK §4.3.1/§4.3.2/§9; VALIDACAO §1/§2 |
| `D-EXPOSICAO-STILL` | C10 | Still determinístico × auto-exposição | **Auto off ou EV congelado e registrado**; `exposureEv` no `done` | SCHEMAS §4; PROTOCOLO §4.5; UI §7.9; CONTRATO §4.7 |
| `D-COR-GBUFFER` | C09 | Ingestão linear × GBuffer sRGB | **Working space linear-sRGB**; GBuffer `Rgba8UnormSrgb` (sRGB 8-bit) com decode **EOTF exata** no consumo; tint em linear | SCHEMAS §0; SPEC-COLOR-MANAGEMENT §7.2/§7.3; CONTRATO §2.4; SPEC-MATERIAIS §8.1 |
| `D-ALINHAMENTO-BLOB` | C11 | Offsets alinhados a 16 | Exemplo corrigido: posições 0–35, padding até 48, índices em 48, `byteLength` 60 | CONTRATO §3.3/§9.1 |
| `D-CAPACIDADES` | C12 | `events.subscribe` no `welcome` | **Incluído** em `granted`; `render.preview` quando aplicável | PROTOCOLO §2.2 |
| `D-ORCAMENTO-ATMOSFERA` | C13 | 6 ms × 7 ms | **≤ 6 ms** para `draft`…`ultra` (gate F3 em `high`); **≤ 7 ms** para `capture` | SCHEMAS §3.2; BENCHMARK §5.1/§5.4/§7 |
| `D-ORDEM-POS` | C14 | Sharpen × bloom | **Bloom antes de sharpen** em v1 e v2; tonemap depois | SPEC-POST §9.2 |
| `D-PANORAMA-VIDEO-FIO` | C15 | Shapes de panorama/vídeo | PROTOCOLO é normativo; FLUXO §8 é **pseudocódigo** | FLUXO §8; PROTOCOLO §3.7/§3.8 |
| `D-CENA-REF` | C18 | `.hip` × `.json` | `REF-praca-v1.json` (formato Hestia) | BENCHMARK §3.1/§6 |
| `D-HORIZONTES` | C19 | Opções de horizonte na UI | Enum = os **8 assets** + `off` | SCHEMAS §1.1; UI §7.4 |
| `D-ESTADO-VAZIO` | C20 | “vazio” × `idle` | `idle` é o estado; “vazio” é variante (`emptyReason`) | UI §9.9/§9.1 |
| `D-AMOSTRAS` | C21 | “1 amostra” | Não existe; usar `samples: 32` ou `0` | SCHEMAS §2.3; ARQUITETURA §9 |
| `D-M2` | C25 | Fórmula do ΔE | RGB→linear→XYZ D65→Lab→ΔE2000 | BENCHMARK §4.1 |
| `D-RESIDUOS` | C26 | Resíduos editoriais | Corrigidos os três apontados | UI §10.2; INVENTARIO §2.1/§2.2 |
| `D-PRESETS-FONTE` | C23 | F0.16 órfã em UI/FLUXO/PROTOCOLO/BENCHMARK | **`SPEC-QUALIDADE-PRESETS` (F0.16) citada nos quatro** | SCHEMAS §0; UI topo/§7.11; FLUXO topo/§5.2/§6.3; PROTOCOLO §3.5; BENCHMARK topo/§5.1 |
| `D-F0.23-PARCIAL` | C24 | Estado real da F0.23 | **Entregue** (F0.43): script + fixtures + `docs/render/CI.md` + npm `check:render-contracts`; `--strict` → APROVADO (exit 0) — ressalva: `cargo fmt`/`clippy` reprovam (`CI.md §1.1`) | PLANO §Primeira onda; ESTADO-ATUAL §3 |

> **Atestação F0.28 (N01).** Os itens de §2 que dependiam de documento de produto — `C01`, `C03`, `C04`, `C05`,
> `C07`, `C10`, `C13`, `C18`, `C19`, `C20`, `C23`, `C25` — ficam **PARCIAL (F0.28)** até o gate conferir o diff no
> arquivo citado. A F0.28 aplicou o diff; não promoveu nenhum a FECHADO. `C24` ficava **PARCIAL** enquanto a F0.23
> não entregava `CI.md`/npm — condição cumprida e reconciliada a **FECHADO** na F0.43 (`CI.md` + npm existem,
> `--strict` APROVADO, exit 0); `C17` continua pendente de ratificação do dono.

---

## 3. Decisões adiadas (com dono e fase)

| ID estável | Aliases | Tema | Fase | Dono |
|---|---|---|---|---|
| `D-PRESETS-USUARIO` | D8, U5 | Presets editáveis pelo usuário | v2 | UI |
| `D-RESTAURAR-CAPTURA` | D7 | Restaurar câmera/settings da galeria | v2 | UI |
| `D-GALERIA-WEB-QUOTA` | D6 | Galeria web sem quota | F4 | UI/ARQ |
| `D-COLABORACAO` | D12 | Colaboração no render | v2 | DONO |
| `D-AUDIO-VIDEO` | D13 | Áudio no vídeo | F5/v2 | RENDER |
| `D-DATEPICKER` | U7 | Date picker | F3 | UI |
| `D-FUSO` | U8 | Fuso horário | F3 | UI |
| `D-FPS` | U10 | FPS sempre visível | F1 | UI |
| `D-CORES-STATUS` | U12 | Cores de status | F1 | UI |
| `D-AJUDA` | U14 | Overlay de ajuda | F1 | UI |
| `D-METALNESS-UI` | C4 | `metalness` na UI | v2 | UI |
| `D-PATCH-PARCIAL` | C5 | Patch parcial de entidade | v2 | ARQ |
| `D-INSTANCING` | C6 | Instancing por hash | v2 | RENDER |
| `D-VISIBILIDADE` | C7 | Categorias de visibilidade | v2 | ARQ |
| `D-DOUBLE-SIDED-UI` | C9 | `doubleSided`/`normalScale` na UI | v2 | UI |
| `D-CENA-GRANDE` | C10 (contrato) | Cena > 512 MiB | v2 | ARQ |
| `D-FFMPEG` | A11 | FFmpeg: licença, build, codecs | F5 | RENDER |
| `D-ASSETS-STREAMING` | F0.24 | Assets, texturas e streaming | F0 (spec) / F4 (orçamento) | RENDER |
| `D-ILUMINACAO-ARTIFICIAL` | F0.21 | Iluminação artificial, area lights, IES e emissivos | v2 (v1.5 opcional) | RENDER |

> **Movidas na F0.35 (de adiadas a pendentes de ratificação).** `D-SHM-IPC` (era “F1 (protótipo)”) e
> `D-WEB-BUDGETS` (era “F1”) estão agora em §7.2 com opção recomendada, critério testável e texto de ratificação.
> `D-TEXTURA-WEB` saiu de §1 pelo mesmo motivo. As três continuam **abertas** até a ratificação do dono, mas já não
> são “sem critério”.

### 3.1 Critério das decisões abertas da F0.24 e F0.21

| ID | Critério de pronto |
|---|---|
| `D-ASSETS-STREAMING` | `SPEC-ASSETS-TEXTURAS-STREAMING.md` entregue com orçamento de memória/VRAM por classe de textura, regra para textura > 4096 px/lado e a estratégia da v1 (PNG/JPEG + cache, DV-21) separada do streaming da v2; caso de benchmark de textura na F4. **Não bloqueia** a prévia/F1 |
| `D-ILUMINACAO-ARTIFICIAL` | **Parecer registrado:** v1 **sem** luzes artificiais (`lights` vazio no contrato); v1.5 = SSGI + luzes analíticas (sem BVH); v2/F6 = IES, emissivos e ReSTIR. Critério: `CONTRATO §3.6` mantém `lights: []` na v1 e a `SPEC-ILUMINACAO-ARTIFICIAL §7` é seguida; reavaliar no F6 |

> **Atenção:** `C10` é ambíguo na revisão (orçamento de canvas × cena > 512 MiB). Neste registro, o ID estável
> `D-CENA-GRANDE` usa o alias `C10 (contrato)`; o ID `D-EXPOSICAO-STILL` usa o alias `C10 (determinismo)`.

---

## 4. Duplicidades resolvidas (§2.4)

| Duplicidade | Resolução |
|---|---|
| `U5` = `D8` | um só: `D-PRESETS-USUARIO` (v2) |
| `U13` = `D2` | um só: `D-LAYOUT-PALCO` (palco inteiro na v1) |
| `D5` + `D14` + `U9` | um só: `D-HDRI` (relativo + hash; seletor/religar) |
| `D9` + `C?` (contrato) | um só: `D-CAMADAS` (contrato aceito, implementação v2) |
| `D3` + `D11` | um só: `D-STILL-ABA` (cancela, sem segundo plano) |
| `G1` + `G4` | um só: `D-PRESET-MAPA` (5 nomes nossos; não depender do rótulo do Enscape) |
| `C10` (dois sentidos) | separado em `D-EXPOSICAO-STILL` e `D-CENA-GRANDE` |
| `D7` × ação “Restaurar” da galeria | um só: `D-RESTAURAR-CAPTURA` (v2) |

---

## 5. Decisões que permanecem **pendentes do dono** no gate

| ID | Pergunta | Opções | Recomendação | Bloqueia? |
|---|---|---|---|---|
| `D-ESCOPO-TERRENO` | grama/água na v1? | A: só terreno (recomendado) · B: v1 com grama/água | **A** | Sim, se o dono não ratificar A ou B |
| `D-APROVACAO-SPECS` | As specs estão aprovadas? | aprovar · aprovar com ressalvas · rejeitar | **APROVADO pelo dono em 2026-11-21**, com as ressalvas declaradas (C22/C24 parciais, N01 em conferência) e a condição de CI da F1 (decisão 14 do `PLANO`) | Sim |

> **Ratificação de 2026-11-21.** O dono ratificou: `D-ESCOPO-TERRENO` = **A** (v1 só terreno), `D-APROVACAO-SPECS` =
> **aprovar** o pacote com as ressalvas e **as 12 decisões de §7.1/§7.2** conforme as recomendações. O débito de CI da
> F1 (`cargo fmt` + `cargo clippy`) foi decidido como **corrigir os dois** (decisão 14 do `PLANO`).

> **Pendências incorporadas pela F0.35.** As 12 decisões de §7.1/§7.2 tramitam no **mesmo gate** e não são
> repetidas aqui: 9 bloqueiam a fase indicada e 3 não bloqueiam (`D-R-IFC`, `D-R-SEED`, `D-R-PRESETS`). Somadas às
> duas desta tabela, o gate tem **14 pendências de ratificação**, todas com dono e critério.

> Nenhuma decisão de gate está aberta **sem dono**. As decisões de §2 são normativas por esta task; as de §3 têm
> fase e dono, mas não bloqueiam F1.

---

## 6. Critérios de pronto do registro

- [ ] Nenhuma decisão marcada “gate F0” está aberta sem dono/data.
- [ ] Toda decisão de §2 aponta para a seção que a implementa.
- [ ] `D-ESCOPO-TERRENO` está escrito em PLANO, CONTRATO e VALIDACAO.
- [ ] Não há dois IDs para o mesmo tema (§4).
- [ ] O dono ratificou §5 no gate F0.

---

## 7. Incorporações F0.35 — `Project.render` e decisões técnicas da F1

> **Fontes incorporadas (não reescritas):** `SPEC-PROJETO-RENDER.md` §2.1/§2.4/§9 (F0.29) e
> `DECISOES-TECNICAS-F1.md` §1–§4 (F0.30). **Forma de dados:** continua sendo `SCHEMAS.md`; nenhum campo é
> redefinido aqui — quando a proposta pede campo aditivo (`skybox.hash`, `output.basenamePattern`), o dono é o
> `SCHEMAS` e a decisão fica **pendente** até ele aplicar. **Nada nesta seção altera código de produção.**

### 7.1 `Project.render` — as 9 decisões `D-R-*`

| ID | Título | Decisão (opção recomendada) | Dono | Fase | Status | Critério de aceite | Evidência · dependências |
|---|---|---|---|---|---|---|---|
| `D-R-BLOCO` | Adotar `Project.render` | **A:** bloco **opcional** composto por `SCHEMAS §1.2` (atmosfera, qualidade de projeto, sombras, terreno, output, overrides). B (settings só de sessão) e C (terceira forma do `FLUXO §5.2`) rejeitadas. | DONO/ARQ | F1 | **ratificada (2026-11-21)** (bloqueia v1) | `SPEC-PROJETO-RENDER §8.2` itens 1–10; **T-R1/T-R2/T-R3**: round-trip profundo, desconhecido preservado, abrir a view **não** grava | `SPEC-PROJETO-RENDER §2.1/§2.3/§8.2` · `SCHEMAS §1.2` (forma) · fecha **F26-L1** · dep.: `D-R-SCHEMA-BUMP`, `D-R-VALIDACAO`, `D-R-PRESETS` |
| `D-R-SCHEMA-BUMP` | Subir `SCHEMA_VERSION`? | **A: manter 30** — aditivo; o `spread` de `migrateProject` preserva o campo e leitor antigo ignora. **B: 30 → 31** com migração vazia **só** se o gate exigir recusa explícita de arquivo com `render`. | DONO/ARQ | F1 | **ratificada (2026-11-21)** (bloqueia v1) | **T-R4** (sem bump: continua 30, idempotente, resto idêntico); **T-R4b** se B (nada além da versão muda) | `SPEC-PROJETO-RENDER §4.2/§9.1` · `FLUXO §5.6` (C-R4) · `migrate.ts` · dep.: `D-R-BLOCO` |
| `D-R-OUTPUT` | O que `output` guarda | **B (recomendada):** `width/height/formats/samples/alpha` + `dir`/`basename` efetivos e **`basenamePattern?` opcional aditivo** no `SCHEMAS`; a macro é sessão/UI e expande no job. **A** é o fallback se o `SCHEMAS` for congelado (macro só de sessão, `basename` literal). | ARQ/UI | F1 | **ratificada (2026-11-21)** (bloqueia a forma) | **T-R18** (8K em host web preserva, avisa e o job recusa sem clamp); `basename` obedece `SCHEMAS §2.3` (sem extensão); macro nunca vira `basename` | `SPEC-PROJETO-RENDER §2.4/C-R2/§9` · `SCHEMAS §1.2/§2.3` · `UI §7.11` · dep.: dono do `SCHEMAS` para o campo aditivo |
| `D-R-HDRI-HASH` | Onde fica o `hash` do HDRI | **A:** `atmosphere.sky.skybox.hash?` (`blake3:…`, aditivo, mesma árvore). B (`skybox{path,hash}` de topo) e C (sem hash) rejeitadas. | ARQ/UI | F1 | **ratificada (2026-11-21)** (bloqueia `D-HDRI`) | Round-trip preserva `hash`; **nenhum** `skybox` de topo; arquivo ausente → “HDRI ausente” + “Religar…” sem bloquear a abertura | `SPEC-PROJETO-RENDER §2.4/C-R3/§9` · `SCHEMAS §1.1/§1.2` · `FLUXO §5.5` · dep.: `D-HDRI`; aditivo no `SCHEMAS §1.1` |
| `D-R-OVERRIDE` | Forma do override persistido | **A:** `CONTRATO §3.10` (`color`, `gloss`, `opacity`, `textureMapping`); `params` fora da v1. Overrides de plugin continuam em `Project.plugins.viewOverrides`. B (sem `textureMapping`) e C (dois tipos) rejeitadas. | ARQ/RENDER | F1 | **ratificada (2026-11-21)** (bloqueia a forma) | **T-R12** (override órfão mantido + aviso `render-override-orphan`); quatro campos; um tipo só | `SPEC-PROJETO-RENDER §2.1/§2.4/C-R5/§9` · `CONTRATO §3.10` · `pluginData.ts` · corrige **C-R5** |
| `D-R-IFC` | `render` no IFC | **A:** `RenderJSON` opcional em `Pset_Hestia_Project`, subconjunto portátil **sem** `output.dir`. B (não levar) é perda declarada e exige aviso da UI. | IO/ARQ | F1/F4 | **ratificada (2026-11-21)** (não bloqueia F1; bloqueia a paridade IFC) | **T-R16** (round-trip IFC preserva o subconjunto; `output.dir` não volta; ausência = `undefined`) | `SPEC-PROJETO-RENDER §2.4/C-R6/§6.1/§9` · `ifcHestia.ts` · `ifcImport/hestia.ts` · corrige **C-R6** |
| `D-R-SEED` | Seed de `trueNorthOffset` | **A:** `graus(localizacao.norteVerdadeiro)`, **mesmo sentido** (horário a partir de +y), **sem somar 180°**; `localizacao` ausente = `0`. **C** (gravar ao abrir) vetada: abrir não escreve. | ARQ/UI | F1 | **ratificada (2026-11-21)** (não bloqueia) | **T-R7** (seed determinístico com data/fuso fixos; abrir/navegar não grava); sentido documentado no `SCHEMAS` | `SPEC-PROJETO-RENDER §3.2 item 5/§9` · `localizacao.ts` l. 10–11 · `SCHEMAS §1.1` · corrige **C-R7** |
| `D-R-PRESETS` | Presets do usuário na v1 | **A:** só embutidos; o campo `presets` **não existe** até a v2 — o que persiste são os valores canônicos aplicados em `quality.*`. B (array reservado vazio) rejeitada por criar campo morto. | UI/ARQ | v1 (decisão) / v2 (feature) | **ratificada (2026-11-21)** (não bloqueia) | Nenhum array reservado vazio; preset aplicado não vira id/nome no arquivo | `SPEC-PROJETO-RENDER §3.3/§9` · `FLUXO §5.1/§5.2` · `SCHEMAS §1.2` · **referencia** `D-PRESETS-USUARIO` (§3) — não recriar. Nota: `FLUXO §5.2` e `SCHEMAS §1.2` ainda citam `presets` reservado; remover ao ratificar |
| `D-R-VALIDACAO` | Política de arquivo inválido | **A:** leitura de arquivo **tolerante** (default + aviso, o projeto abre) e **fio estrito**; a §5.2 é a regra. B (recusar o projeto) e C (preservar inválido sem corrigir) rejeitadas. | ARQ | F1 | **ratificada (2026-11-21)** (bloqueia o comportamento) | **T-R9/T-R10** (abre com `render-*` issues, sem clamp) e **T-R13** (comando atômico; inválido não altera o projeto) | `SPEC-PROJETO-RENDER §5.1/§5.2/§9` · `SCHEMAS §1.2` · dep.: `D-R-BLOCO` |

**Leitura de bloqueio:** 6 das 9 bloqueiam a fase (`D-R-BLOCO`, `D-R-SCHEMA-BUMP`, `D-R-OUTPUT`, `D-R-HDRI-HASH`,
`D-R-OVERRIDE`, `D-R-VALIDACAO`); 3 não bloqueiam (`D-R-IFC`, `D-R-SEED`, `D-R-PRESETS`). Nenhuma delas duplica
`D-ESCOPO-TERRENO` (terreno segue em §1.1) nem `D-CAMADAS`/`D-CAMERA-PERSISTE` (continuam em §1).

### 7.2 Decisões técnicas da F1 (F0.30)

| ID | Título | Decisão (opção recomendada) | Dono | Fase | Status | Critério de aceite | Evidência · dependências |
|---|---|---|---|---|---|---|---|
| `D-WEB-BUDGETS` | Orçamento do alvo web (WASM/WebGPU) — alias A5/R04 | **B:** régua **própria**, medida separada e normalizada por pixels — canvas de prévia 1920×1080, escala interna em `[0,5; 1,0]`, **gate ≥30 fps com escala ≥0,67** e p95 ≤33,3 ms (alvo 60 a 1,0); still/sync com **teto de 2×** o pior caso desktop (4K ≤120 s alvo; duro = `deadlineMs`); memória autoimposta (≤256 MiB alvo / ≤384 MiB gate; aba ≤600 MiB). Estouro: escala → preset `draft` → `maxFps=30` → erro claro; **nunca** WebGL2/CPU. | RENDER | F1 (gate F1-W) / F4 (still) | **ratificada (2026-11-21)** (status anterior: “F1”, sem régua) | **F1-W1…W6** (`§1.7`): fps+p95+escala, TTF, memória, still 4K determinístico, degraus, 5000 px → `unsupported` | `DECISOES-TECNICAS-F1 §1/§1.7/§4.1` · `BENCHMARK §5.1` (nota web) · dep.: `D-LIMITES-GPU`; `L-W1` (adaptador de referência) |
| `D-TEXTURA-WEB` | Formato, compressão e cache de textura no web — alias C3 | **A na v1:** RGBA8 + mips (`rgba8unorm-srgb` em cor, `rgba8unorm` em linear/normal), PNG/JPEG, decode **no worker**, cache por `texture.id + hash` em memória; **sem** KTX2/BC/ASTC/ETC2 e **sem** OPFS. Efetivo = `min(teto do preset, 4096, maxTextureDimension2D)`, anunciado no `hello`; acima do efetivo = **downscale anunciado** + `stats.textures.downscaled[]`; desktop >8192 continua `asset_too_large`. **C** é o caminho de v2.1, com gatilho medido; B rejeitada na v1. | ARQ (RENDER no upload) | F1 (v1) / v2.1 (KTX2, OPFS) | **ratificada (2026-11-21)** (status anterior: `ADIADA (F1)`) | **F1-T1…T7** (`§2.7`): 8 texturas 2K ≤256 MiB sem evicção, downscale registrado, cache por hash, ausente/missing, NPOT, pressão sem `device.lost`, KTX2 recusado | `DECISOES-TECNICAS-F1 §2/§2.7/§4.1` · `CONTRATO §3.5/§7.1` · `SPEC-ASSETS §6.3` · dep.: `D-ASSETS-STREAMING` (F4-TX) |
| `D-SHM-IPC` | Transporte desktop app ↔ sidecar — aliases A1, A2 | **A:** SHM transporta **só frames de prévia**; cena, câmera, settings, jobs e logs continuam no WebSocket. Ring de 3 slots e header do `ARQUITETURA §3.8`; nome por **env** (nunca `argv`), `0600`/DACL dono, `stride` múltiplo de 256, seqlock, *latest-wins*; fallback WS anunciado (`shm`, `ws` ou `none`). **Regra medida:** mantém SHM se p95 de entrega ≤0,75× o do WS **e** CPU do **mecanismo** ≤0,25 core (o **pipeline total** de prévia tem orçamento separado de ≤1,0 core; ver `DV-68`, ratificado em 2026-11-21); senão **reverte para WS**. B (SHM para blobs) fora da v1. | ARQ (app/Tauri) | F1 (spike 1–2 dias) | **ratificada (2026-11-21)** (status anterior: “F1 (protótipo)”, sem critério) | **F1-S1…S8** (`§3.6`): sem tearing, A×C com ganho ≥25 %, 0 byte de pixel no WS, sem segmento órfão, rejeição antes do `mmap`, sync ≤3 s, fallback idêntico, latência ≤8 ms p95 | `DECISOES-TECNICAS-F1 §3/§3.4/§3.6/§4.1` · `ARQUITETURA §3.8/§6.4` · dep.: `L-S1` (ganho real medido) |

**Textos de ratificação (fonte: `DECISOES-TECNICAS-F1 §4.1`).** O dono ratifica literalmente:

> **`D-WEB-BUDGETS` = B.** O alvo web tem orçamento próprio, medido separadamente, normalizado por pixels: canvas de
> prévia 1920×1080, escala interna adaptativa em `[0,5; 1,0]`, gate ≥30 fps com escala ≥0,67 e p95 ≤33,3 ms; alvo
> 60 fps a 1,0. Still e sync têm teto de 2× o pior caso desktop (still 4K ≤120 s alvo; duro = `deadlineMs`), still
> até 4096 px/32 MP. Memória autoimposta (≤256 MiB alvo / ≤384 MiB gate de working set; ≤600 MiB de aba), porque o
> WebGPU não informa VRAM. Quando estoura: escala → preset `draft` → `maxFps=30` → erro claro; **nunca** WebGL2/CPU.

> **`D-TEXTURA-WEB` = A na v1.** Textura web é RGBA8 + mips (`rgba8unorm-srgb` em cor, `rgba8unorm` em
> linear/normal), PNG/JPEG, decode no worker, cache por `texture.id + hash` em memória; sem KTX2/BC/ASTC/ETC2 e sem
> OPFS na v1. Limite efetivo = `min(teto do preset, 4096, maxTextureDimension2D)`, anunciado no `hello`; textura
> acima do efetivo sofre downscale anunciado (web) e é registrada em `stats`; desktop acima de 8192 continua
> `asset_too_large`. KTX2/Basis + OPFS são v2.1/v2.4, com gatilho objetivo medido (working set >256 MiB, decode
> acima de 25 % do TTF, mais de 200 texturas, ou mobile na v1).

> **`D-SHM-IPC` = A.** Shared memory transporta só frames de prévia no desktop; cena, câmera, settings, jobs e logs
> continuam no WebSocket. Ring de 3 slots e cabeçalho do `ARQUITETURA §3.8`, com nome por env (nunca `argv`),
> `0600`/DACL dono, `stride` múltiplo de 256, seqlock e *latest-wins*. Fallback WS anunciado no `welcome`, com
> gatilhos explícitos. A decisão **se mantém medida**: fica SHM se p95 de entrega ≤0,75× o do WS e CPU do **mecanismo** ≤0,25 core
> (com orçamento separado de **pipeline total ≤1,0 core**; `DV-68`, ratificado em 2026-11-21);
> senão reverte para WS.

**O que a ratificação não autoriza** (`DECISOES-TECNICAS-F1 §4.2`): mudar a régua desktop; prometer 60 fps no web;
trocar WebGPU por WebGL2/CPU; aceitar `image/ktx2` na v1; alterar `hash`/`mime`; criar cache OPFS na v1; transportar
cena/still pelo SHM; mudar mensagens do protocolo 1.2; abrir segmento fora do padrão.

### 7.3 Conflitos `C-R1…C-R9` — estado real

> **Método:** conferência direta nos arquivos em 2026-11-21 (grep + leitura das linhas citadas), **não** confiança no
> texto da proposta. `FLUXO.md` e `SCHEMAS.md` estão sendo editados pela F0.34 em paralelo; o estado abaixo é o do
> snapshot final (09:34), que já absorveu a correção de C-R9. Reconferir no gate.

| ID | Conflito | Estado real (snapshot 2026-11-21) | Encaminhamento |
|---|---|---|---|
| **C-R1** | `FLUXO §5.2` definia uma “terceira forma” (`still`, `quality{...}`, `skybox` de topo) | **Resolvido no FLUXO**: a interface §5.2 já mostra `atmosphere`, `quality`, `shadows`, `ground`, `output` e `materialOverrides`; `still` só aparece na nota de migração (histórico). Resta o campo reservado `presets?:` na interface, que contraria `D-R-PRESETS`. | F0.34 conferir; `presets` sai com `D-R-PRESETS` |
| **C-R2** | `still.folder`/`still.pattern` × `output.dir`/`basename`; macro inválida como `basename` | **Resolvido no FLUXO**: a interface usa `output`; `still.folder/pattern` só sobrevive na nota de migração. A persistência da macro continua em aberto: o `SCHEMAS §1.2` só tem `dir`/`basename`. | `D-R-OUTPUT` (B pede `basenamePattern?` aditivo; A é o fallback) |
| **C-R3** | HDRI sem `hash`; `skybox{path,hash}` de topo no FLUXO | **Parcial**: a localização está corrigida (`SCHEMAS §1.2` mapeia para `Project.render.atmosphere.sky.skybox`; o FLUXO não tem mais `skybox` de topo), mas o `SCHEMAS §1.1` **não tem** o campo `hash`. | `D-R-HDRI-HASH` (A: `hash?` dentro de `skybox`) |
| **C-R4** | `schemaVersion` “só sobe quando a primeira escrita acontecer” | **Real**: `FLUXO §5.6` (l. 543) ainda diz exatamente isso; não é implementável com um inteiro gravado em todo save. | corrigir `FLUXO §5.6` (dono F0.34) + `D-R-SCHEMA-BUMP` |
| **C-R5** | override do `CONTRATO §3.10` × `ViewMaterialOverrideData` | **Real**: `pluginData.ts` tem `color/opacity/gloss/params`, **sem** `textureMapping`. | `D-R-OVERRIDE` (A: forma do CONTRATO na v1) |
| **C-R6** | IFC não grava `render` | **Real**: `Pset_Hestia_Project` grava `SettingsJSON`, tipos, materiais, níveis, defaults, vistas, pranchas, grids, gráficos e `View3DJSON`, mas **não** `RenderJSON`. | `D-R-IFC` (A: `RenderJSON` opcional) |
| **C-R7** | sinal/unidade de `trueNorthOffset` | **Real**: `localizacao.ts` l. 10–11 usa **radianos, horário a partir de +y**; o `SCHEMAS §1.1` usa **graus** e não diz o sentido. | `D-R-SEED` (A) + documentar o sentido no `SCHEMAS` |
| **C-R8** | `PROTOCOLO §3.5` ensinava `settings.preview{scale,maxWidth,maxHeight}` | **Resolvido**: o `PROTOCOLO §3.5` agora afirma que **não há** bloco `preview{...}` no settings e que a escala é sessão (`UI §7.10`). | nenhuma correção pendente |
| **C-R9** | `FLUXO §5.1` põe “Exposição, cor, lente” em `Project.render` | **Resolvido durante a janela desta task**: a F0.34 reescreveu `FLUXO §5.1` (l. 408) para “Exposição, cor” e deixou explícito que **lente não é projeto** (FOV/projeção/near/far/DOF na câmera de sessão, citando C-R9). A premissa “C-R9 real” era verdadeira no início da task e deixou de ser no snapshot final. | nenhuma correção pendente |

**Saldo:** 4 resolvidos (C-R1, C-R2, C-R8, C-R9), 1 parcial (C-R3), 4 reais (C-R4, C-R5, C-R6, C-R7). Dos quatro
reais, **um é de documento** (C-R4, dono F0.34) e **três são de forma de dados/IO** (C-R5, C-R6, C-R7), cobertos
por `D-R-OVERRIDE`, `D-R-IFC` e `D-R-SEED`.

### 7.4 Propagação pendente (não editada por esta task)

`TRACEABILITY.md` e `CHECKLIST-IMPLEMENTACAO.md` **precisam** de ajuste por causa dos novos IDs, mas ficam para o
dono/F0.28:

| Arquivo · seção | Hoje | Ajuste necessário |
|---|---|---|
| `TRACEABILITY.md §3` (R04) | “pendente: medir F1, `budgets.json` web separado” | apontar `D-WEB-BUDGETS` (§7.2) e `DECISOES-TECNICAS-F1 §1.7`; o risco passa de “sem régua” a “régua pendente de ratificação” |
| `TRACEABILITY.md §3` (R09/R10) e §1 | sem referência a textura web/SHM | acrescentar linha para `D-TEXTURA-WEB` (C3) e `D-SHM-IPC` (A1/A2) com o critério de §7.2 |
| `CHECKLIST §2.3` | “Web still sem orçamento web (A5/R04 ainda aberto)” | substituir por “orçamento web definido em `D-WEB-BUDGETS`; falta ratificar e medir F1-W1/W4” |
| `CHECKLIST §1` item 11 | “Backlog consolidado — ✅ F0.22” | acrescentar “+ F0.35: 12 decisões incorporadas, 14 pendências com dono” |
| `TRACEABILITY.md` (novo) | não existe seção para F0.29/F0.30 | criar §5 “Decisões incorporadas F0.35” com `D-R-*` e os IDs `F1-W*`/`F1-T*`/`F1-S*` |

> **Não** é necessário mexer no `CHECKLIST` por causa de `F1-W*`: os casos pertencem ao `BENCHMARK §7`, que a F0.30
> já mapeou em `§4.4`. A dependência real é só a lista de bloqueios web (§2.3) e o item 11.

### 7.5 Critérios de pronto desta incorporação (F0.35)

- [x] As 9 decisões `D-R-*` têm ID, título, decisão, dono, fase, status, critério, evidência e dependências.
- [x] `D-WEB-BUDGETS`, `D-TEXTURA-WEB` e `D-SHM-IPC` trazem opção recomendada, critério `F1-*` e texto de ratificação.
- [x] `C-R1…C-R9` conferidos no arquivo, não no texto da proposta; C-R9 estava real no início e foi corrigido pela
      F0.34 durante a task (registrado em §7.3).
- [x] Nenhum ID novo duplica decisão existente; `D-ESCOPO-TERRENO`, `D-HDRI`, `D-CAMADAS`, `D-CAMERA-PERSISTE` e
      `D-PRESETS-USUARIO` são **referenciados**.
- [x] `SCHEMAS.md` não foi redefinido; campos aditivos propostos ficam com o dono do `SCHEMAS`.
- [x] Ratificação do dono das 12 entradas de §7.1/§7.2. *(2026-11-21)*
- [ ] Propagação de §7.4 aplicada pelo dono/F0.28.

### 7.6 Decisões de qualidade (2026-11-21)

| ID | Decisão | Consequência | Status |
|---|---|---|---|
| `D-QUALIDADE-ALVO` | **Desktop é o alvo de qualidade.** O web é **prévia**, sem promessa de paridade visual; a régua web de §7.2 continua valendo para o que o navegador conseguir | Nenhuma feature de qualidade pode ser rebaixada para caber no web; o gate de paridade Enscape é desktop/Windows | **ratificada** |
| `D-STILL-QUALIDADE` | **Still 4K + EXR antes da galeria.** Default do still = preset **`capture`**; teto de **256 amostras**; still de validação sempre em **EXR linear** (PNG é entrega, não prova); benchmark ganha **cena pesada** além da cena pequena | Reordena a F4 (still 4K/EXR → galeria); a F1 mantém o still de fumaça 1080p como prova funcional | **ratificada** |
