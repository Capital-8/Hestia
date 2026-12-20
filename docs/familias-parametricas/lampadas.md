# Lâmpada avulsa — tabela de semelhança (item real × modelo)

Família `fam_lampada` (`Lâmpada`), categoria `luminaria`, disciplina `eletrico`, IFC `IFCLIGHTFIXTURE`, hospedagem
`nivel` (solta no teto/parede/piso/mesa). Origem no centro da base (`z = 0`), eixo da lâmpada em `+Z`; a ligação única
`soquete` fica na base, com direção `−Z`. Quando há uma ligação `soquete` de outra família no mesmo nível dentro de
0,4 m, a base coincide com o soquete; sem alvo, a lâmpada nasce solta no ponto apontado. Medidas em mm; potência, fluxo
e temperatura são valores típicos de mercado (conferir). As medidas de referência estão em
`referencias-eletrica-030/REFERENCIAS.md` e nas fotos locais dos três conjuntos indicados na ficha; o teste
`packages/model/src/familia/biblioteca/lampadas.test.ts` confere cada número com tolerância de ±5 % e cada material pelo
id da biblioteca única.

Os corpos compartilham um só arquivo de geometria paramétrica, `lampadasGeometria.ts`. As luminárias existentes ainda
chamam a função antiga da ficha elet-luz porque a frente de aparência das luminárias não está integrada nesta base; a
troca das luminárias para a função compartilhada fica registrada como segunda etapa (sem mudar a aparência delas).

## Medidas, forma, cor e ligações

| Item real × modelo (`tipo`) | Medidas do modelo (referência escolhida) | Forma (silhueta) | Cor / material (id da biblioteca) | Entradas / ligações | Med. | Forma | Cor | Entr. |
|---|---|---|---|---|---:|---:|---:|---:|
| **Bulbo A60 E27 LED 9 W** — `a60_led` | Ø 60 × 108 total; base E27 Ø 27 × 28 roscada; pescoço Ø ~26. Referência: A60 Ø 60 × 105–110, base Ø 27 e rosca 25–30 (valores típicos, conferir) | Revolução em pera (bulbo arredondado, pescoço, base roscada com 4 filetes); topo circular Ø 60 | Bulbo leitoso branco `comp_lampada_vidro_leitoso` (#f7f7f2, opaco); base cromada `comp_cromado`; núcleo emissivo `comp_lampada_acesa_<K>` | `soquete` no centro da base (0, 0, 0), direção −Z; princípio da base em z = 0 | 9 | 9 | 9 | 9 |
| **Bulbo A60 E27 filamento** — `a60_filamento` | Ø 60 × 105 total; base E27 Ø 27 × 28 | Revolução em pera com filamento/anel emissivo interno visível | Vidro transparente `comp_vidro_incolor` (#cfe6ea, translúcido real); base `comp_cromado`; anel `comp_lampada_acesa_2700` | `soquete` na base; base em z = 0 | 9 | 9 | 9 | 9 |
| **Vela E14** — `vela_e14` | Ø 35 × 100 total; base E14 Ø 14 × 20 roscada | Silhueta de vela: metade inferior cilíndrica e ponta afilada | Leitoso `comp_lampada_vidro_leitoso`; base `comp_cromado`; núcleo emissivo por K | `soquete` na base | 8 | 9 | 8 | 9 |
| **Globo G95 E27** — `globo_g95_e27` | Ø 95 × 135 total; base E27 Ø 27 × 28 | Esfera achatada sobre pescoço e base roscada | Leitoso `comp_lampada_vidro_leitoso`; base `comp_cromado`; núcleo emissivo | `soquete` na base | 8 | 9 | 8 | 9 |
| **Refletor PAR20 E27** — `par20_e27` | Ø 64 × 85 total; base E27 Ø 27 × 28 | Corpo cônico (fundo menor → frente Ø 64) com lente no topo | Vidro transparente `comp_vidro_incolor`; base `comp_cromado`; lente emissiva por K | `soquete` na base | 8 | 8 | 8 | 9 |
| **Refletor PAR30 E27** — `par30_e27` | Ø 95 × 100 total | Corpo cônico com lente frontal | Transparente `comp_vidro_incolor`; base `comp_cromado`; lente emissiva | `soquete` na base | 8 | 8 | 8 | 9 |
| **Refletor PAR38 E27** — `par38_e27` | Ø 121 × 135 total | Corpo cônico com lente frontal | Transparente `comp_vidro_incolor`; base `comp_cromado`; lente emissiva | `soquete` na base | 8 | 8 | 8 | 9 |
| **MR16 GU5.3 (pinos finos)** — `mr16_gu53` | Ø 50; corpo+lente 45; total com pinos 53; 2 pinos Ø 2 × 8, espaçamento 5 | Tronco de cone com dois pinos finos na face de encaixe | Transparente `comp_vidro_incolor`; pinos `comp_cromado`; lente emissiva | `soquete` na base (contato dos pinos em z = 0) | 8 | 8 | 8 | 8 |
| **GU10 (2 pinos)** — `gu10` | Ø 50; corpo+lente 45; total com pinos 53; 2 pinos Ø 5 × 8, espaçamento 20. Referência: corpo Ø 50, refletor 45, pinos Ø 5 (valores típicos, conferir) | Tronco de cone com lente frontal e dois pinos na face de encaixe | Leitoso `comp_lampada_vidro_leitoso`; pinos `comp_cromado`; lente emissiva `comp_lampada_acesa_<K>` | `soquete` na base (pinos em z = 0) | 9 | 8 | 8 | 9 |
| **Dicroica** — `dicroica` | Ø 50; corpo+lente 48; total com pinos 58; 2 pinos Ø 5 × 8, espaçamento 20 | Corpo cônico curto com lente e dois pinos | Transparente `comp_vidro_incolor`; pinos `comp_cromado`; lente emissiva | `soquete` na base | 8 | 8 | 8 | 8 |
| **Tubular T8 600 mm LED** — `t8_600` | Tubo Ø 26; bocais Ø 30 × 18; total 600; 2 pinos Ø 3 × 4 por ponta | Tubo reto com dois bocais brancos e pinos nas pontas | Leitoso `comp_lampada_vidro_leitoso`; bocais `comp_branco_eletrico`; pinos `comp_cromado`; módulo emissivo | `soquete` na base (ponta inferior em z = 0) | 8 | 9 | 8 | 8 |
| **Tubular T8 1200 mm LED** — `t8_1200` | Tubo Ø 26; bocais Ø 30 × 18; total 1200; tubo 1156 (referência 1164 ±5 %) | Tubo reto com dois bocais e 2 pinos por ponta | Leitoso `comp_lampada_vidro_leitoso`; bocais `comp_branco_eletrico`; pinos `comp_cromado`; módulo emissivo | `soquete` na base | 8 | 9 | 8 | 8 |
| **Tubular T8 1500 mm LED** — `t8_1500` | Tubo Ø 26; bocais Ø 30 × 18; total 1500 | Tubo reto com dois bocais e 2 pinos por ponta | Leitoso `comp_lampada_vidro_leitoso`; bocais `comp_branco_eletrico`; pinos `comp_cromado`; módulo emissivo | `soquete` na base | 8 | 9 | 8 | 8 |
| **Circular** — `circular` | Ø 150 × 65 total (disco de 35 sobre base E27 de 28 e lente de 2) | Disco cilíndrico com lente circular no topo e base roscada | Leitoso `comp_lampada_vidro_leitoso`; base `comp_cromado`; lente emissiva | `soquete` na base | 8 | 8 | 8 | 9 |
| **Compacta espiral E27** — `compacta_espiral_e27` | Ø 50 × 130 total; base E27 Ø 27 × 28; três anéis Ø 8 | Três anéis em toro empilhados sobre base roscada | Leitoso `comp_lampada_vidro_leitoso`; base `comp_cromado`; núcleo emissivo | `soquete` na base | 8 | 8 | 8 | 9 |
| **Mini bulbo** — `mini_bulbo` | Ø 45 × 63 total; base E14 Ø 14 × 20 | Bulbo em pera curto com pescoço e base roscada | Leitoso `comp_lampada_vidro_leitoso`; base `comp_cromado`; núcleo emissivo | `soquete` na base | 8 | 8 | 8 | 9 |
| **Fita/módulo LED 12 V (trecho 100 mm)** — `fita_led_12v` | 100 × 10 × 5 total (placa 4 mm + lente 1 mm) | Placa retangular achatada com lente retangular emissiva no topo | Placa `comp_branco_eletrico`; lente `comp_lampada_acesa_<K>`; sem corpo translúcido | `soquete` na base (centro da placa em z = 0) | 8 | 8 | 8 | 8 |

## Critérios de nota

- **Medidas:** 8 quando a referência é típica de mercado/editável; 9 quando as medidas principais vêm da referência
  pública convergente e o teste literal confere o modelo com ±5 %.
- **Forma:** 8–9 quando a silhueta é paramétrica e reproduz o volume reconhecível do item (bulbo, base, refletor, pinos,
  tubo, placa); o pior caso é a compacta, aproximada por três anéis.
- **Cor:** 8–9 quando o material é um id da biblioteca única, opaco onde o real é opaco (leitoso e fosco com opacidade 1),
  transparente só no vidro transparente real, base/pinos em metal cromado, e a parte acesa usa o material emissivo
  `comp_lampada_acesa_2700|3000|4000|6500` coerente com `temperaturaCor`.
- **Entradas / ligações:** 8–9 quando a ligação `soquete` está no centro da base em z = 0, olhando para −Z, e o
  encaixe magnético no soquete de luminária fica dentro do alcance de 0,4 m; a lâmpada nasce solta quando não há alvo.
- **Semelhança global mínima:** 8 em medidas, forma, cor e entradas para todos os tipos.

## Ensaio de fluidez

Os testes novos `packages/tools/src/eletLampadaModificarFluidez.test.ts`,
`packages/render/src/plan/eletLampadaFluidez.test.ts` e `packages/render/src/model3d/eletLampada3dFluidez.test.ts` usam
300 lâmpadas no projeto e contam recálculos ao selecionar, mover, inserir e em cada ferramenta do Modificar.
