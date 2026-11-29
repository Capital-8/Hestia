# G-foto — Aparência fotográfica (v0.2.8 Parte A)

Branch: `render/g-foto` (base `render/w9-integra`).

## Estado anterior documentado antes da implementação

Antes desta entrega, o módulo `render-post` já executava:
- `exposure` (`exposure.wgsl`): histograma de 64 bins em `log2(L)` ponderado por gaussiana central (W52/W66/W70) gravando o multiplicador `1/(1.2·2^EV)` direto no uniform do `tonemap`.
- `bloom` (`bloom.wgsl`): pirâmide de downsample/upsample sob demanda quando `effective_bloom() > 0`.
- `sharpen` (`sharpen.wgsl` + `grade.wgsl`): CAS adaptativo (W76) no nó canônico `sharpen` + `GradePass` sob demanda (contraste 1,1, saturação, temperatura por Tanner Helland e vinheta linear).
- `tonemap` (`tonemap.wgsl`): composição `hdr + bloom * k`, `saturation`/`vignette`, curva **ACES Hill**, OETF sRGB com dither Bayer 4×4 girado por amostra (W36) e RCAS em movimento (G-upscale).
- Painel (`CameraSection.tsx`): apenas exposição, saturação, vinheta, bloom, temperatura de cor e DOF/motion blur.

O nó `tonemap` faz parte da lista canônica de 18 passes (`PASS_ORDER`); portanto toda a cadeia nova de imagem roda dentro de `exposure`/`tonemap` sem alterar `PASS_ORDER`.

## Recursos implementados

1. **Contrato aditivo (`photo`)**:
   - `RenderSettings.photo?: PhotoSettings` (`crates/render/render-core/src/settings.rs`, `render-protocol`, `render-settings.schema.json`, `@hestia/model`, `@hestia/plugin-api`).
   - Campos com padrão idêntico bit a bit ao comportamento anterior:
     - `localTonemap: 0` (preset recomendado `0.5`)
     - `autoWhiteBalance: false`
     - `toneCurve: 'aces'` (`'aces' | 'agx'`)
     - `colorLook: 'neutral'` (`'neutral' | 'natural' | 'architectural' | 'warm' | 'cool'`)
     - `colorLookStrength: 1` (inativo quando `colorLook === 'neutral'`)
     - `filmGrain: 0`
     - `lensFlare: 0`
     - `chromaticAberration: 0`
   - Quando omitido do projeto/fio, `LEGACY_HASH` e a saída pixel a pixel permanecem idênticos aos da `0.2.7`.
   - Toda alteração em `photo` é classificada como `SettingsClass::Uniforme` (zero rebuild).

2. **Tonemap local HDR (`local_tonemap.rs` + `local_tonemap.wgsl`)**:
   - Separação base/detalhe em `log2(L)` a ¼ da resolução (`cs_downsample` + filtro bilateral separável 9-tap `sigma_s = 2.6`, `sigma_r = 0.85` EV) para evitar halos em quinas de janela.
   - A camada base soma `log2(tone.exposure)` diretamente no shader do `tonemap` (sincronizada no mesmo frame com a auto-exposição da GPU, prévia = captura).
   - Compressão da faixa de baixa frequência rumo ao pivô `log2(0.18)` proporcional a `localTonemap`, preservando/realçando o detalhe local (`1 + 0.12·k`).

3. **Balanço de branco automático (`awb.rs` + `awb.wgsl`)**:
   - Compute subamostrado `4 × 4` ignorando céu (`depth_raw == 0`), pixels muito escuros (`luma <= 0.005`) e fontes emissivas/estouradas (`luma >= 6.0` ou canal `>= 8.0`).
   - Pondera superfícies menos cromáticas, resolve o ganho gray-world normalizado por luminância Rec.709 (`clamp` `[0.75, 1.35]`) e copia os 16 B direto para `ToneParams::awb_gain`.
   - Na acumulação estacionária e nas amostras 2..N do still, o ganho fica congelado junto da exposição para evitar saltos de cor.

4. **Curva AgX e LUT 3D embutida (`photo_cpu.rs` + `tonemap.wgsl`)**:
   - Matriz inset sRGB → AgX, espaço logarítmico `[-12.47, +4.03]` EV, polinômio de contraste AgX e matriz outset de volta para exibição/sRGB.
   - Textura 3D `16 × 16 × 16` RGBA8 atualizada sob demanda (16 KiB só ao trocar de estilo) com os 5 looks (`Neutral`, `Natural`, `Architectural`, `Warm`, `Cool`).

5. **Lente física sutil (`tonemap.wgsl`)**:
   - Aberração cromática radial quadrática nas bordas (`chromaticAberration`).
   - Starburst de 6 pontas sobre o buffer pré-filtrado de bloom em fontes acima do limiar (`lensFlare`, com `post_plan::photo_uses_bloom` preparando a pirâmide sob demanda sem somar véu extra quando `grade.bloom == 0`).
   - Grão de filme por Interleaved Gradient Noise com envoltória de luminância, ancorado no repouso/captura (`grain_seed = 0`) para zero cintilação com TAA.

6. **Seção "Imagem" no painel Render (`ImageSection.tsx`) + i18n 7 idiomas**:
   - Botão de preset fotorrealista (`tonemap local 0,5`, AWB ligado, `AgX`, look `Revista de arquitetura` em `0,65`, lente sutil).
   - Reset próprio (`↺`) e atalhos para Temperatura/Vinheta mantendo `CameraSection` compatível com testes antigos.
   - Tradução completa em `pt`, `en`, `es`, `de`, `fr`, `it`, `pl`.

## Validação diferida (aguardando `"pode compilar"`)

- [ ] `cargo fmt --all`, `cargo clippy --all-targets -- -D warnings`
- [ ] `cargo test -p render-core -p render-post -p render-service --lib` + `tonemap_naga` + `tonemap_gpu`
- [ ] `npm run -s typecheck`, `vitest`, `eslint`, `node scripts/check-render-contracts.mjs --strict`
- [ ] Cenas `v5-cena1` e `v5-cena2`: comparação antes vs depois com controles desligados (idêntica) e preset ligado
- [ ] Orçamento 1080p: confirmar custo total dos passes foto <= 1,5 ms na GPU via `orcamento`
