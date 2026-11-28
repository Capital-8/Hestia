# W66 — interior de dia chapado/lavado (ficha de 2026-11-27)

## Sintoma medido

`~/hestia-tools/banco/lum/v3-cena1` (casa fechada, 14h20, câmera dentro): `captura.png` com
`lum ≈ 184,7/255`, `p1 = 137`, `p10 = 150`, `p90 = 236` — não existe pixel escuro e a faixa útil fica
comprimida. EV auto aplicado ≈ −5,2 (a auto-exposição clareia 5 stops). A cena noturna `v3-cena2`
tem `p1 = 26`, `p10 = 102` e está boa.

Geometria: o sol de 14h20 em São Paulo está em azimute ≈ 269°, elevação ≈ 58° (oeste). A janela que
aparece no quadro é a do **norte** (`y = 5,13`), que **não** recebe sol direto (a parede norte dá as
costas para o sol a oeste). A mancha de sol entra pela janela **oeste** (`x = 2,35..2,54`,
`y` 2,30–3,50) e cai no piso em `x` ≈ 3,19–3,89 / `y` ≈ 2,33–3,53 — **abaixo e à direita da
câmera**, fora do campo de visão (fov 50°, alvo a leste; NDC do canto mais próximo ≈ (2,0, −2,6)).
Não há mancha de sol visível nesta câmera/horário; o quadro é luz difusa de céu que entra pelas
janelas norte e oeste. O teste `camera_da_v3_cena1_e_interior_fechado` fixa os AABBs reais.

## Causa

O interior fechado era tratado como exterior em todo termo de céu:

1. `screen.wgsl` somava IBL especular do céu, preenchimento SH9 e a névoa de distância **sem
   oclusão** (o GTAO é de tela e raio curto; não enxerga o cômodo). Era o véu leitoso.
2. `ddgi_composite.wgsl` (W64) devolvia o preenchimento SH de céu inteiro quando a célula não tinha
   sonda válida — luz ambiente constante em qualquer cômodo.
3. A auto-exposição clareava até o teto de ±5 EV (modo `auto`); o teto da W52 valia só para a
   compensação da cena, não para o EV final, então o modo `interior` também chegava a ≈ −5,3 EV.

## Mudanças

- `render-raster/src/interior.rs` (novo): seis raios de eixo contra as caixas do projeto decidem
  quantas faces fecham a câmera; 6 faces ⇒ interior. Puro, determinístico, sem GPU. Constantes
  `INTERIOR_RAY_MAX_M = 60`, `INTERIOR_MIN_FACES = 6`, `INTERIOR_SKY_VISIBILITY = 0,12`.
- `FrameUniforms::lighting.y` passa a ser a **visibilidade do céu** do frame (1 no exterior;
  0,12 num cômodo fechado). Ela multiplica só os termos de céu em `screen.wgsl` (SH9 difuso, IBL e
  reflexo analítico, clearcoat, preenchimento do direto e névoa de distância),
  `ssr_composite.wgsl` e o fallback SH do `ddgi_composite.wgsl`. A luz direta e as sondas DDGI não
  passam por ela.
- Exposição: `ExposureParams.ev_cap` (antes `reserved`) limita o **clareamento** do EV aplicado,
  depois do desvio de calibração e do viés. `EXPOSURE_INTERIOR_APPLIED_EV_LIMIT = 3,0` (ficha W66)
  entra quando a câmera está num interior fechado **de dia** (`daylight >= 0,5`). O lado de escurecer
  continua livre. Noite e exterior ficam sem teto (`ev_cap = 0`, caminho anterior bit a bit).
- O sinal de convergência da W32 usa o mesmo teto (`auto_exposure_adapting_mode_capped`).

## Previsão numérica

Só o teto no EV aplicado (−5,2 → −3,0), simulado na curva do tonemap sobre a captura atual, dá
`p1 ≈ 45`, `p10 ≈ 53`, `p50 ≈ 79`, `p90 ≈ 169`, janela ≈ 242: some o véu, a janela fica estourada
(estilo Enscape) e sobra faixa para o gradiente. A visibilidade de céu de 12 % remove ainda o brilho
de céu das superfícies internas e a névoa de horizonte, então a prévia real tende a ficar **mais
escura** que essa previsão; os dois números a calibrar na GPU são o teto (3,0) e a visibilidade
(0,12). A luz direta do sol e as sondas DDGI não passam por nenhum dos dois.

## Validação do coordenador (GPU)

`examples/cena_still.rs` em `v3-cena1` (deve escurecer e ganhar contraste, sem véu), `v3i-cena1`
(manual −4: a exposição não muda, mas o véu de céu também sai) e `v3-cena2` (noite, inalterada).
Cena externa padrão: bit a bit igual (`sky_visibility = 1`, `ev_cap = 0`). Se o interior ficar escuro demais, o número a calibrar é
`EXPOSURE_INTERIOR_APPLIED_EV_LIMIT` (3,0) — e, para o céu, `INTERIOR_SKY_VISIBILITY` (0,12).

## W70 (2026-11-27) — calibração do interior de dia

- A `v3-cena1` saiu com lum 62/255 (alvo 110–135) porque o teto de 3,0 aplicados travava a exposição.
  A W70 elevou `EXPOSURE_INTERIOR_APPLIED_EV_LIMIT` para **4,5**: +1,5 stop (×2,83 no multiplicador).
  Na curva ACES sobre a captura atual, a média vai de 63 para ≈118 (p10 ≈ 58, p50 ≈ 113, p90 ≈ 200):
  dentro da meta, com o contraste preservado — o teto é só exposição e não devolve termos de céu sem
  oclusão. Noite (`daylight < 0,5`) e exterior seguem sem teto, bit a bit.
- A visibilidade do céu deixou de ser um fator único do frame no DDGI: cada sonda grava no alfa do
  atlas de profundidade a fração de raios que escapam para o céu, e o `ddgi_composite` interpola essa
  visibilidade por pixel (peso trilinear das oito sondas). A sonda perto da janela vê mais céu que a do
  fundo; sem sonda ativa, o piso de segurança continua sendo os 12 % do frame.

