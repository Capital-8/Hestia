# W73 · vazamento de luz nas junções (rodada 2)

Cena do dono `banco/lum/v5-cena1` (14h20, 59,2° de elevação): linha clara vertical no pé da parede
esquerda e faixa clara no encontro parede do fundo × telhado, mesmo depois do selo no topo das
paredes e do teste de lado das sondas (rodada 1).

## Termo culpado: composição do DDGI (cauda do Chebyshev de sonda externa)

Não é sol, PCSS, AO, volumétrico nem geometria. Evidência (GPU, 1280×720, 240 quadros, `cena_still`):

| Experimento (cena do dono) | Resultado na faixa |
|---|---|
| `sunIntensity = 0` | a faixa continua (azulada, luz de céu) |
| `skyIntensity = 0` | a faixa continua (alaranjada, luz de sol) |
| `artificialEnabled = false` | a faixa continua |
| `shadows.enabled = false` | tudo branco (sol direto): o mapa de sombra barra a faixa, não a cria |
| `giIntensity = 0` (composição DDGI zerada) | a faixa some (e toda a luz de rebatida) |
| ignorar sondas com `z > 2,85` | a faixa some |
| zerar só as sondas `z > 2,85` **barradas** pelo Chebyshev | a faixa some |
| raycast CPU de 180 direções a partir de 7 pontos junto à quina | 0 raios escapam: não há fresta |

Diagnóstico por pixel (saída de depuração temporária da composição, depois removida): no centro da
faixa as sondas acima/dentro do telhado (`z > 2,85`, realocadas, barradas) respondem por ~100 % da
irradiância, e a sonda dominante vê mais de 45 % da esfera como céu (`alfa` do atlas) com
`dist − E[d] > 0,1 m`.

Mecanismo: o pixel da quina fica a ~7 cm do telhado e a poucos cm da parede; todas as sondas internas
da célula são rejeitadas pelo Chebyshev/`crush` (peso final da ordem de 1e-4). A sonda de fora do
telhado (barrada por uma laje de ~10 cm, `cheb³ ≈ 0,03`) também sai com peso de 1e-4 — mas a média é
**normalizada** (`sum_irr / sum_w`), então o peso absoluto não importa: só a razão, e a irradiância de
céu/sol é centenas de vezes a do interior. A sonda de fora passa a ser ~100 % do resultado: faixa clara
de ~0,7 m (uma célula da grade). O mesmo acontece no pé da parede com as sondas de baixo da laje. A
tentativa da rodada anterior (limiar `céu > 0,5` + `média − 3σ`) não pegava a sonda culpada, que vê
~45–50 % de céu, nem o topo (a faixa permaneceu).

## Correção

`ddgi_composite.wgsl` (espelho em `ddgi_cpu.rs::external_probe_blocked`/`composite_irradiance_sky`,
constante `params.rs::DDGI_EXTERNAL_PROBE_SKY_MIN = 0,3`):

- sonda **externa** (alfa de céu `> 0,3`) **e barrada** (`dist > E[d]`) tem peso zero e **não entra no
  piso de emergência** (`front_irr`). Sonda interna (janela, fundo do cômodo) mantém o Chebyshev suave
  de antes; sonda externa não barrada (vê o ponto) segue normal.
- Nada muda no sol/PCSS/bias de sombra (W63 intacta: sem listras nem acne) nem na geometria exportada.

## Medidas (captura 1280×720)

Imagens: `~/hestia-tools/banco/lum/diag-juncoes/` — antes `head/captura.png`, depois
`final1/captura.png`; recortes `pe_final.png` (pé da parede), `top_final.png` (quina superior),
`diff_h1.png` (diferença antes×depois, ×8); cena noturna `final2/captura.png`.

| Região | Pico de luminância antes | depois |
|---|---|---|
| pé da parede esquerda (225–290, 560–720) | 223 (RGB 218,224,231) | 112 |
| quina parede/telhado (285–325, 172–200) | 224 (RGB 240,220,216) | 111 |
| topo da parede do fundo (615–675, 200–222) | 213 | 114 |

Luminância média da cena do dono: 114,7 → 114,5. Cena noturna `v5-cena2`: 156,78 → 156,78
(164 px com diferença > 12/255, ruído temporal). A diferença na cena do dono fica só nas junções
(pé de armários, quinas do teto e piso), sem manchas novas. Custo: a composição só ganha uma
comparação por sonda (e pula as sondas externas barradas); sem medição de orçamento relevante.

## Testes (CPU, literais)

- `ddgi_cpu::tests::sonda_externa_barrada_tem_fronteira_com_literais`
- `ddgi_cpu::tests::sonda_externa_barrada_nao_domina_a_media_da_quina` (célula 2×2×2: com a regra a
  média é 0,1; sem ela, ~7; sem sonda interna viva, sai o preenchimento de céu e não a sonda de fora)
- `tests/ddgi_naga.rs`: o limiar do WGSL é igual ao de `params.rs`.
