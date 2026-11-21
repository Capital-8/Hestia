# Matriz de testes da v1 (F0.33)

**Task:** F0.33 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** proposta operacional para o gate F0. Não altera nenhuma spec; mapeia critérios já normativos para testes
executáveis. Ratificação no gate F0.
**Escopo:** v1 = F1–F4 (still + galeria, orbit/fly, terreno, materiais read-only + overrides). F5 (panorama/vídeo),
v2 e F6 aparecem **apenas** na coluna informativa “Fora da v1”, nunca como gate.
**Fontes:** `CHECKLIST-IMPLEMENTACAO.md`, `TRACEABILITY.md`, `SCHEMAS.md`, `BENCHMARK.md`, `VALIDACAO.md`,
`SPEC-PROJETO-RENDER.md`, `CONTRATO-CENA.md`, `PROTOCOLO.md`, `FLUXO.md`, `FEATURES-PENDENTES-HESTIA.md` e as specs
`enscape-like/SPEC-*`. `CI.md` **não existe** nesta data (F0.23 pendente); por isso todo comando agregado é marcado
`[?]` e atribuído à F0.23.
**Regra de material:** nenhuma fixture usa asset proprietário do Enscape. Cenas, LUTs, texturas e goldens são
procedurais/gerados pelo projeto; imagens do Enscape só entram na paridade **[P]**, fora do git, com SHA-256 no
`case.json` (`BENCHMARK §6`).

---

## 1. Princípios

1. **Todo teste tem ID, spec de origem, fixture/entrada, saída esperada, tolerância e comando.** Sem os cinco, é
   intenção, não teste.
2. **Sem teste não fecha critério; sem critério não entra na v1.** Um critério de aceite sem linha nesta matriz é
   lacuna declarada (§6), não aprovação tácita.
3. **Determinismo antes de precisão.** O mesmo job, build, GPU e driver produz o mesmo hash; a comparação visual
   vem depois (`BENCHMARK §0.4`, `§3.2`).
4. **Golden é nosso, não do Enscape.** O portão local compara o Hestia com o golden interno do Hestia
   (`BENCHMARK §4.3.1`); a paridade com o Enscape é outro portão, no Windows, pós-F4 (`§4.3.2`).
5. **Tolerância só existe se a spec dá o número.** Quando não dá, a célula diz `[?] definir no gate` e o teste entra
   em §6. Nunca se inventa limite para “fechar” a fase.
6. **O teste é executável no Linux.** Nenhum teste `local` depende de Enscape, Windows, arquivo `.hip` ou screenshot
   de viewport (`CHECKLIST §3`, `VALIDACAO §1`).
7. **Um ID, um dono, uma fase.** Dono é quem conserta o teste vermelho; fase é quando ele vira gate (F1–F4). Mudança
   de dono/fase é alteração desta matriz, não do teste.

### 1.1 Legenda

- **Tipo:** `unit` (numérico no crate/TS) · `schema` (contrato/JSON Schema/flags) · `golden` (imagem de referência
  interna) · `hash` (3 execuções → 1 hash) · `perf` (orçamento medido) · `compat` (arquivo/round-trip/versão
  anterior) · `e2e` (view, job, galeria).
- **Gate:** `local` (Linux, sem Enscape) · `parity` (Windows + Enscape licenciado, pós-F4).
- **Fase:** F1 (serviço/protocolo/view), F2 (PBR/sombras/terreno), F3 (atmosfera), F4 (still/galeria).
- **Dono:** ARQ (contrato/modelo/protocolo), RENDER (renderer/passes), UI (view/galeria), IO (IFC), COORD
  (CI/gate/benchmark).
- `[?]` = falta número, fixture ou ferramenta; ver §6. `[O]` = obrigatório no portão local; `[P]` = paridade.

### 1.2 O que “fechar” significa

Um critério só é considerado coberto quando: (a) a linha tem fixture existente e versionada; (b) o comando roda em
CI ou no gate local; (c) a falha aponta o ID; (d) a tolerância é numérica ou explicitamente `[?]`. Golden novo ou
atualizado exige entrada no `CHANGELOG` de `tests/render/reference/` (`BENCHMARK §1.5`).

---

## 2. Tabela principal

> **Como ler o “Spec”.** A seção citada é a que fecha o critério, não a única que descreve o comportamento. Quando a
> forma do dado e o comportamento estão em documentos diferentes, a célula cita os dois.

| ID | Área | Spec (arquivo §) | Tipo | Fixture / entrada | Critério e tolerância | Dono | Fase | Gate | Fora da v1 |
|---|---|---|---|---|---|---|---|---|---|
| **T-V1-001** | Contrato de cena | `CONTRATO-CENA §3.1–3.9/§9.1`; `PROTOCOLO §10 #3` | schema | `tests/render/fixtures/scene-snapshot.small.json` + schema de cena a criar `[?]` | Decodifica nos dois lados; `contract:"render-scene/1.2"`, eixos Z-up/right, unidades m/rad; `id` único; `revision` inteira; nenhum campo obrigatório ausente; sem clamp | ARQ | F1 | local | — |
| **T-V1-002** | Contrato de cena | `CONTRATO-CENA §4.1–4.5`; `PROTOCOLO §10 #6` | unit+e2e | `delta.ordem.json`, `delta.salto.json` (a criar) | Aplica só com `baseRevision` = revisão corrente; ordem preservada; salto ⇒ `scene.resync`; delta durante job é bufferizado e aplicado após `done`; coalescência não perde estado | ARQ | F1 | local | — |
| **T-V1-003** | Contrato de cena | `CONTRATO-CENA §5.1/§9.1` | hash | `mesh.hash-conhecido.json` (HSM1, a criar) | BLAKE3 igual ao hash da fixture; 1 `f32` alterado muda o hash; inline e blob do mesmo conteúdo dão o mesmo hash; hash exclui `transform`/`visible`/`name` | RENDER | F1 | local | — |
| **T-V1-004** | Contrato de cena | `CONTRATO-CENA §5.3` | hash | `scene.hash.permutado.json` (a criar) | SHA-256 idêntico ao permutar ordem de entidades/materiais/texturas; muda com geometria/material; ignora câmera, overrides, `revision` e `projectId` | RENDER | F1 | local | — |
| **T-V1-005** | Contrato de cena | `CONTRATO-CENA §3.3/§9.1` (C11) | unit | `blob.60bytes.json` (a criar) | Posições 0–35, padding 36–47, índices 48–59, `byteLength` 60; desalinhamento ⇒ `invalid_scene` | RENDER | F1 | local | — |
| **T-V1-006** | Job/protocolo | `SCHEMAS §2.1–2.3/§9`; `PROTOCOLO §3.6/§3.11` | schema | `fixtures/still.request.json`, `still.done.json`, `case.example.json` | Válidos contra os três schemas; `output` só no request e `outputs[]` só no done; 5 presets; `samples=1` inválido; 320…8192 px e ≤64 MP (web ≤4096/lado e 32 MP); `layers` vazio na v1 | ARQ | F1 | local | `jpeg` e `layers` = v2 |
| **T-V1-007** | Job/protocolo | `CHECKLIST §2.1`; `SCHEMAS §10`; `ARQUITETURA-RUST §5.4` | compat | as fixtures acima + `settings.default.json` | Mesma decodificação e re-serialização canônica; `settingsHash` BLAKE3 idêntico nos dois lados; campo desconhecido ignorado nos dois; mesmo erro para o mesmo inválido; igualdade, sem tolerância | ARQ | F1 | local | — |
| **T-V1-008** | Job/protocolo | `PROTOCOLO §3.6/§3.10/§5/§10 #7,#11,#12` | e2e | `job.pins.json` (a criar) | `sceneRevision`/`cameraRev`/`settingsRev` divergentes ⇒ `stale_*`; 1 job ativo (`busy`); progresso ≤10 Hz, monotônico, 0–100 %; `done` terminal; cancelar ⇒ `cancelled` sem `.part`; `done` vence a corrida | RENDER | F1 | local | — |
| **T-V1-009** | Job/protocolo | `SCHEMAS §1.3`; `PROTOCOLO §7` | schema | `settings.invalido.json`, `layers.nao-vazio.json` | Faixa/tipo/`NaN`/`Inf` ⇒ `invalid_settings`; `layers` não vazio ou `objectIdMap:true` ⇒ `unsupported_feature`; campo desconhecido ignorado; **sem clamp**; path traversal/overwrite ⇒ `bad_output` | RENDER | F1 | local | camadas = v2 (C16) |
| **T-V1-010** | Protocolo sem pixels | `PROTOCOLO §0/§3.6/§4.1/§9`; `SPEC-CENA §5.1` | unit | `protocol.pixels.json` (a criar) | `png/jpeg/image/frame/pixels/bitmap/screenshot` ou `data:image/*` ⇒ `image_payload_forbidden`; `done` só com path/handle + hash + bytes; preview em canal separado | RENDER | F1 | local | — |
| **T-V1-011** | Determinismo | `SCHEMAS §4`; `BENCHMARK §3.2`; `PROTOCOLO §10 #18` | hash | REF-praca-v1/S1, settings `capture` | 3 execuções ⇒ 1 hash **por arquivo**; PNG sem tempo e EXR sem `DateTime`; mesmo build/GPU/driver; divergência reprova | RENDER | F2 | local | — |
| **T-V1-012** | Determinismo | `SCHEMAS §4`; `BENCHMARK §3.2 #1–2` | hash | `still.seed42`, `still.seed43`, `still.frame0` | `frameIndex=0`; TAA/upscaler desligados com `deterministic:true`; mesmo seed ⇒ mesmo hash; seed diferente pode mudar só o ruído; preset efetivo registrado em `stats` | RENDER | F2 | local | — |
| **T-V1-013** | Determinismo | `SCHEMAS §4`; `PROTOCOLO §4.5`; C10 | hash | `still.exposicao.auto-off.json`, `auto-fixo.json` | `auto=false` **ou** EV congelado antes do frame 0; `exposureEv` no `done`; duas capturas não divergem por adaptação; UI mostra “exposição fixada para captura” | RENDER | F4 | local | — |
| **T-V1-014** | Determinismo | `SCHEMAS §4`; `SPEC-GI §7.7` | hash | `scene.ordem-A.json`, `scene.ordem-B.json` | Ordem de desenho estável (índices, não hash map); permutar inserção com mesmo `sceneHash` ⇒ mesmo hash; sem dither variável no still | RENDER | F2 | local | — |
