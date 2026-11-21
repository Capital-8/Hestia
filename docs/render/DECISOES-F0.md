# Registro único de decisões — gate F0 (F0.22)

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
| 3 | Decisões adiadas (dono e fase) | 18 IDs (as três da F1 saíram para §7.2) |
| 4 | Duplicidades resolvidas | 8 pares |
| 5 | Pendências do dono no gate | `D-ESCOPO-TERRENO`, `D-APROVACAO-SPECS` |
| 6 | Critérios de pronto do registro | checklist |
| 7 | **Incorporações F0.35** — `Project.render` (9 × `D-R-*`), F1 técnica (3 × `D-*`), conflitos `C-R1…C-R9` | 12 + 9 conflitos |

**Contagem de pendências de ratificação: 14.**
- **12 novas** (§7): 9 `D-R-*` + `D-WEB-BUDGETS` + `D-TEXTURA-WEB` + `D-SHM-IPC`. Dessas, **9 bloqueiam** a fase
  indicada (`D-R-BLOCO`, `D-R-SCHEMA-BUMP`, `D-R-OUTPUT`, `D-R-HDRI-HASH`, `D-R-OVERRIDE`, `D-R-VALIDACAO`,
  `D-WEB-BUDGETS`, `D-TEXTURA-WEB`, `D-SHM-IPC`) e **3 não bloqueiam** (`D-R-IFC`, `D-R-SEED`, `D-R-PRESETS`).
- **2 pré-existentes** (§5): `D-ESCOPO-TERRENO` e `D-APROVACAO-SPECS`, ambas bloqueantes.
- Conflitos `C-R*` ainda abertos no snapshot de 2026-11-21: **C-R4, C-R5, C-R6, C-R7, C-R9** (5); resolvidos:
  C-R1, C-R2, C-R8; parcial: C-R3 (localização corrigida, falta `hash`). Detalhe em §7.3.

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

> **Movidas na F0.35.** `D-TEXTURA-WEB` deixou esta tabela (era `ADIADA (F1)`) e virou decisão fechada em §7.2;
> `D-WEB-BUDGETS` e `D-SHM-IPC` saíram de §3 pelo mesmo motivo. O status anterior de cada uma está registrado em
> §7.2, sem duplicar a decisão.

### 1.1 Escopo de terreno/vegetação/água (C17)

| ID estável | Aliases | Decisão | Status | Dono |
|---|---|---|---|---|
| `D-ESCOPO-TERRENO` | C17, F0.15 §7 | **v1 = terreno apenas** (entidade + `ground.mode` project/plane/none). **Grama e água = v2/F6.** | **FECHADA por proposta F0.22; ratificação do dono no gate F0** | DONO |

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
| `D-COR-GBUFFER` | C09 | Ingestão linear × GBuffer sRGB | **Working space linear-sRGB**; GBuffer `Rgba8Unorm` com albedo sRGB e decode **EOTF exata** no consumo; tint em linear | SCHEMAS §0; SPEC-COLOR-MANAGEMENT §7.2/§7.3; CONTRATO §2.4; SPEC-MATERIAIS §8.1 |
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
| `D-F0.23-PARCIAL` | C24 | Estado real da F0.23 | **Entregue parcial**: script + fixtures existem; falta `CI.md`/npm | PLANO §Primeira onda; ESTADO-ATUAL §3 |

> **Atestação F0.28 (N01).** Os itens de §2 que dependiam de documento de produto — `C01`, `C03`, `C04`, `C05`,
> `C07`, `C10`, `C13`, `C18`, `C19`, `C20`, `C23`, `C25` — ficam **PARCIAL (F0.28)** até o gate conferir o diff no
> arquivo citado. A F0.28 aplicou o diff; não promoveu nenhum a FECHADO. `C24` fica **PARCIAL** enquanto a F0.23 não
> entregar `CI.md`/npm; `C17` continua pendente de ratificação do dono.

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
| `D-APROVACAO-SPECS` | As specs estão aprovadas? | aprovar · aprovar com ressalvas · rejeitar | aprovar após F0.28 (propagação) e F0.23 (CI) | Sim |

> **Pendências incorporadas pela F0.35.** As 12 decisões de §7.2 tramitam no **mesmo gate** e não são repetidas
> aqui: 9 bloqueiam a fase indicada e 3 não bloqueiam (`D-R-IFC`, `D-R-SEED`, `D-R-PRESETS`). Somadas às duas desta
> tabela, o gate tem **14 pendências de ratificação**, todas com dono e critério.

> Nenhuma decisão de gate está aberta **sem dono**. As decisões de §2 são normativas por esta task; as de §3 têm
> fase e dono, mas não bloqueiam F1.

---

## 6. Critérios de pronto do registro

- [ ] Nenhuma decisão marcada “gate F0” está aberta sem dono/data.
- [ ] Toda decisão de §2 aponta para a seção que a implementa.
- [ ] `D-ESCOPO-TERRENO` está escrito em PLANO, CONTRATO e VALIDACAO.
- [ ] Não há dois IDs para o mesmo tema (§4).
- [ ] O dono ratificou §5 no gate F0.
