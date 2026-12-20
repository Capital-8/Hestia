# Mapeamento dos tubos e dutos — ferramenta Tubo (ficha 031)

Documento gerado pelo teste `packages/tools/src/tuboMapeamento031.test.ts`. Ele NÃO corrige o programa: fotografa o que cada família de tubo/duto/calha da biblioteca faz em cada cenário da ferramenta Tubo. Valores são o estado atual; nada aqui é norma nem recomendação de dimensionamento.

- Famílias varridas de `BIBLIOTECA_MEP` por `familiaDaBiblioteca` (categoria tubulação/eletroduto/duto, classe IFC de segmento, duas pontas): **27**.
- Cenários: **11**; pares família × cenário: **297**.
- Legenda da matriz: **OK** = gravou o esperado do cenário; **só tubo inclinado** = um tubo reto entre cotas diferentes; **sem peça** = gravou a geometria sem a conexão do cenário; **bloqueado** = recusou com motivo; **não suportado** = a família não atendeu (contexto/porta).
- Contagem na célula: `Nt` = trechos de tubo gerados; `+peça×N` = peças inseridas. O quantitativo é o hidráulico (`engine/src/componentes/quantitativosHidraulicos.ts`).
- Resultado: **bloqueado** 27; **não suportado** 7; **OK** 263.

## O que ainda não suporta (com motivo)

- `fam_duto_redondo` — S7 (não suportado): família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir.; S9 (não suportado): rede: conexao_afastada; S10 (bloqueado): Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto in…
- `fam_duto_retangular` — S7 (não suportado): família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir.; S9 (não suportado): porta: fam_difusor_quadrado.ar DN 100; conectou: false; tubos: x(5.00m); S10 (bloqueado): Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto in…
- `fam_eletrica_tubo` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletrocalha_perfurada_reta` — S7 (não suportado): família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir.; S10 (bloqueado): Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto in…
- `fam_eletrocalha_reta` — S7 (não suportado): família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir.; S10 (bloqueado): Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto in…
- `fam_eletroduto_corrugado_amarelo` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_corrugado_amarelo_real` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_corrugado_laranja_real` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_corrugado_reforcado` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_entrada_pontalete` — S1 (bloqueado): Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S2 (bloqueado): Bloqueado: trecho de 1500 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S3 (bloqueado): Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S4 (bloqueado): Bloqueado: trecho de 2828 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S5 (bloqueado): Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S6 (bloqueado): Bloqueado: trecho de 1990 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S7 (bloqueado): Bloqueado: trecho de 2000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S8 (bloqueado): Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S9 (bloqueado): Bloqueado: trecho de 950 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.; S11 (bloqueado): Bloqueado: trecho de 2000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_rigido` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_rigido_aco` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_rigido_pvc_cinza` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_eletroduto_rigido_pvc_preto` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_leito_cabos_reta` — S7 (não suportado): família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir.; S10 (bloqueado): Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto in…
- `fam_pvc_esgoto_tubo` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.
- `fam_tubo_esgoto` — S10 (bloqueado): Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho.

## Matriz família × cenário

| Família | Tipo de tubulação | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 | S10 | S11 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `fam_duto_redondo` — Duto redondo | `duto_redondo` (Duto redondo) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | não suportado (1t) | OK (1t) | não suportado (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_duto_retangular` — Duto retangular | `duto_retangular` (Duto retangular) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | não suportado (1t) | OK (1t) | não suportado (1t) | bloqueado (0t) | OK (2t) |
| `fam_eletrica_tubo` — Eletroduto rígido soldável com bolsa | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletrica_tubo_corte` — Eletroduto rígido soldável cortado | `eletroduto_pvc_rigido` (Eletroduto PVC rígido soldável) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_eletrocalha_perfurada_reta` — Eletrocalha perfilada reta | `eletrocalha_perfurada` (Eletrocalha perfilada) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | não suportado (1t) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletrocalha_reta` — Eletrocalha reta | `eletrocalha_metalica` (Eletrocalha metálica) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | não suportado (1t) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_corrugado_amarelo` — Eletroduto corrugado amarelo | `eletroduto_corrugado` (Eletroduto corrugado amarelo) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_corrugado_amarelo_real` — Eletroduto corrugado amarelo ondulado | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_corrugado_laranja_real` — Eletroduto corrugado laranja ondulado | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_corrugado_reforcado` — Eletroduto corrugado reforçado | `eletroduto_corrugado_reforcado` (Eletroduto corrugado reforçado) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_entrada_pontalete` — Pontalete de entrada | sem tipo próprio | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) | bloqueado (0t) |
| `fam_eletroduto_rigido` — Eletroduto rígido de PVC | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_rigido_aco` — Eletroduto rígido de aço galvanizado | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_rigido_pvc_cinza` — Eletroduto rígido de PVC cinza | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_eletroduto_rigido_pvc_preto` — Eletroduto rígido de PVC preto | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_leito_cabos_reta` — Leito de cabos reto | `leito_cabos` (Leito de cabos) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | não suportado (1t) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_pvc_esgoto_tubo` — Tubo de esgoto PVC (bolsa e ponta) | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_pvc_esgoto_tubo_corte` — Tubo de esgoto PVC (trecho cortado) | `pvc_esgoto` (Esgoto PVC) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_pvc_soldavel_tubo` — Tubo de PVC soldável (bolsa e ponta) | `pvc_soldavel_bolsa` (Água fria soldável (bolsa e ponta)) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t) | OK (2t) |
| `fam_pvc_soldavel_tubo_corte` — Tubo de PVC soldável (trecho cortado) | `pvc_soldavel` (Água fria soldável) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_tubo_agua_fria` — Tubo de água fria PVC (reto) | `agua_fria_soldavel` (Água fria PVC soldável) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_tubo_aq` — Tubo de água quente CPVC (reto) | `agua_quente_cpvc` (Água quente CPVC) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_tubo_esgoto` — Tubo de esgoto PVC (reto) | sem tipo próprio | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | bloqueado (0t) | OK (2t) |
| `fam_tubo_gas` — Tubo de gás (reto) | `gas_multicamada` (Gás multicamada) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_tubo_inc` — Tubo de incêndio (reto) | `incendio_aco` (Incêndio aço) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_tubo_pluvial` — Tubo de águas pluviais PVC (reto) | `pluvial_pvc` (Pluvial PVC) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |
| `fam_tubo_vent` — Tubo de ventilação do esgoto PVC (reto) | `vent_pvc` (Ventilação PVC) | OK (1t) | OK (2t+curva90×1) | OK (2t+curva90×1) | OK (1t) | OK (3t+curva90×1 curva45×1) | OK (2t+te×1) | OK (1t+reducao×1) | OK (1t) | OK (2t+curva90×1) | OK (2t+luva×1) | OK (2t) |

## Detalhe por família × cenário

| Família | Cenário | Status | Grava | Comp. | Peças | Detalhe | Avisos/bloqueios | Quant. hidráulico | Símbolo em planta |
|---|---|---|---|---|---|---|---|---|---|
| `fam_duto_redondo` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | rede: conexao_afastada | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | rede: conexao_afastada | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | rede: conexao_afastada | não | Planta da curva 45° de duto redondo |
| `fam_duto_redondo` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Planta do tê de duto redondo |
| `fam_duto_redondo` | S7 | não suportado | sim | 1 (1 tubos) | — | DN 100→100; tubos novos: 1; ligado ao anterior: true; família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem red… | família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir. | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S9 | não suportado | sim | 3 (2 tubos) | curva90×1 | porta: fam_difusor_redondo.ar DN 100; conectou: false; tubos: x(4.80m) + z(0.80m) | rede: conexao_afastada | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto intermediário para div… | não | nenhum (projeção do corpo) |
| `fam_duto_redondo` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.70m) + z(1.20m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.70m) + z(1.20m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Planta da curva 45° de duto retangular |
| `fam_duto_retangular` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Planta do tê de duto retangular |
| `fam_duto_retangular` | S7 | não suportado | sim | 1 (1 tubos) | — | DN 100→100; tubos novos: 1; ligado ao anterior: true; família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem red… | família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir. | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S9 | não suportado | sim | 1 (1 tubos) | — | porta: fam_difusor_quadrado.ar DN 100; conectou: false; tubos: x(5.00m) | — | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto intermediário para div… | não | nenhum (projeção do corpo) |
| `fam_duto_retangular` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletrica_tubo` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletrica_tubo` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletrica_tubo` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletrica_tubo` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Redução (planta) |
| `fam_eletrica_tubo` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.c12 DN 20; conectou: true; tubos: x(4.91m) + z(0.86m) | rede: conexao_afastada, incompativel | não | Símbolo de planta |
| `fam_eletrica_tubo` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.92m) + z(1.44m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.94m) + z(1.42m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletrica_tubo_corte` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 25→20; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Redução (planta) |
| `fam_eletrica_tubo_corte` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_tomada_2p_t.eletroduto DN 25; conectou: true; tubos: x(4.92m) + z(0.94m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | — | não | nenhum (projeção do corpo) |
| `fam_eletrica_tubo_corte` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_perfurada_reta` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | — | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | — | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S7 | não suportado | sim | 1 (1 tubos) | — | DN 100→100; tubos novos: 1; ligado ao anterior: true; família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem red… | família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir. | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_eletrocalha_caixa_ligacao.a DN 100; conectou: true; tubos: x(4.80m) + z(0.80m) | rede: dn_incoerente | não | Símbolo de planta |
| `fam_eletrocalha_perfurada_reta` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto intermediário para div… | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_perfurada_reta` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Símbolo de planta |
| `fam_eletrocalha_reta` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Símbolo de planta |
| `fam_eletrocalha_reta` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S7 | não suportado | sim | 1 (1 tubos) | — | DN 100→100; tubos novos: 1; ligado ao anterior: true; família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem red… | família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir. | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_eletrocalha_caixa_ligacao.a DN 100; conectou: true; tubos: x(4.80m) + z(0.80m) | rede: dn_incoerente | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto intermediário para div… | não | nenhum (projeção do corpo) |
| `fam_eletrocalha_reta` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.89m) + z(1.39m) | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.89m) + z(1.39m) | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 25→20; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Redução (planta) |
| `fam_eletroduto_corrugado_amarelo` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_tomada_2p_t.eletroduto DN 25; conectou: true; tubos: x(4.89m) + z(0.89m) | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo_real` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_amarelo_real` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo_real` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo_real` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_amarelo_real` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo_real` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo_real` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Eletroduto corrugado (planta), Redução (planta) |
| `fam_eletroduto_corrugado_amarelo_real` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_amarelo_real` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.c12 DN 20; conectou: true; tubos: x(4.91m) + z(0.86m) | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_amarelo_real` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_amarelo_real` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_laranja_real` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_laranja_real` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_laranja_real` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_laranja_real` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_laranja_real` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_laranja_real` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_laranja_real` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Eletroduto corrugado (planta), Redução (planta) |
| `fam_eletroduto_corrugado_laranja_real` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_laranja_real` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.c12 DN 20; conectou: true; tubos: x(4.91m) + z(0.86m) | — | não | Eletroduto corrugado (planta), Símbolo de planta |
| `fam_eletroduto_corrugado_laranja_real` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_laranja_real` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Eletroduto corrugado (planta) |
| `fam_eletroduto_corrugado_reforcado` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_reforcado` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.89m) + z(1.39m) | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_reforcado` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.89m) + z(1.39m) | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_reforcado` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_reforcado` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_reforcado` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletroduto_corrugado_reforcado` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 25→20; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Redução (planta) |
| `fam_eletroduto_corrugado_reforcado` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_reforcado` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_tomada_2p_t.eletroduto DN 25; conectou: true; tubos: x(4.89m) + z(0.89m) | — | não | Símbolo de planta |
| `fam_eletroduto_corrugado_reforcado` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_corrugado_reforcado` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S1 | bloqueado | não | 0 (0 tubos) | — | tubos:  | Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S2 | bloqueado | não | 0 (0 tubos) | — | tubos:  | Bloqueado: trecho de 1500 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S3 | bloqueado | não | 0 (0 tubos) | — | tubos:  | Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S4 | bloqueado | não | 0 (0 tubos) | — | tubos:  | Bloqueado: trecho de 2828 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S5 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. ; Bloqueado: trecho de 3606 mm passa do comprimento máximo da famíli… | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S6 | bloqueado | não | 0 (0 tubos) | — | tubos novos: 0 | Bloqueado: trecho de 1990 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S7 | bloqueado | não | 0 (0 tubos) | — | DN 100→100; tubos novos: 0; ligado ao anterior: false; família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem re… | Bloqueado: trecho de 2000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. ; família sem parâmetro DN (seção definida pelo tipo): não há mudanç… | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S8 | bloqueado | não | 0 (0 tubos) | — | tubos:  | Bloqueado: trecho de 3000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S9 | bloqueado | não | 0 (0 tubos) | — | porta: fam_caixa_4x2.c12 DN 100; conectou: false; tubos:  | Bloqueado: trecho de 950 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_entrada_pontalete` | S11 | bloqueado | não | 0 (0 tubos) | — | planta: bloqueado (); coluna 3D: bloqueado () | Bloqueado: trecho de 2000 mm passa do comprimento máximo da família (200 mm). Clique um ponto intermediário para dividir o trecho. ; 3D: Bloqueado: trecho de 2000 mm passa do comprimento máximo da fa… | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Símbolo de planta |
| `fam_eletroduto_rigido` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Símbolo de planta |
| `fam_eletroduto_rigido` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Símbolo de planta |
| `fam_eletroduto_rigido` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_eletroduto_rigido` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Redução (planta) |
| `fam_eletroduto_rigido` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.a DN 20; conectou: true; tubos: x(4.91m) + z(0.91m) | — | não | Símbolo de planta |
| `fam_eletroduto_rigido` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido_aco` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_aco` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_aco` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_aco` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_aco` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_aco` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_aco` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Eletroduto rígido (planta), Redução (planta) |
| `fam_eletroduto_rigido_aco` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_aco` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.c12 DN 20; conectou: true; tubos: x(4.91m) + z(0.86m) | rede: incompativel | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_aco` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido_aco` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_cinza` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_cinza` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_cinza` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_cinza` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_cinza` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_cinza` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_cinza` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Eletroduto rígido (planta), Redução (planta) |
| `fam_eletroduto_rigido_pvc_cinza` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_cinza` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.c12 DN 20; conectou: true; tubos: x(4.91m) + z(0.86m) | rede: incompativel | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_cinza` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido_pvc_cinza` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_preto` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_preto` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_preto` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.91m) + z(1.41m) | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_preto` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_preto` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_preto` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_preto` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, dn_incoerente | não | Eletroduto rígido (planta), Redução (planta) |
| `fam_eletroduto_rigido_pvc_preto` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Eletroduto rígido (planta) |
| `fam_eletroduto_rigido_pvc_preto` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_4x2.c12 DN 20; conectou: true; tubos: x(4.91m) + z(0.86m) | rede: incompativel | não | Eletroduto rígido (planta), Símbolo de planta |
| `fam_eletroduto_rigido_pvc_preto` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_eletroduto_rigido_pvc_preto` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Eletroduto rígido (planta) |
| `fam_leito_cabos_reta` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | — | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.80m) + z(1.30m) | — | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S7 | não suportado | sim | 1 (1 tubos) | — | DN 100→100; tubos novos: 1; ligado ao anterior: true; família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem red… | família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir. | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_eletrocalha_caixa_ligacao.a DN 100; conectou: true; tubos: x(4.80m) + z(0.80m) | rede: dn_incoerente | não | Símbolo de planta |
| `fam_leito_cabos_reta` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa da barra de 6000 mm e o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras. Sugestão: clique um ponto intermediário para div… | não | nenhum (projeção do corpo) |
| `fam_leito_cabos_reta` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | não | Símbolo de planta |
| `fam_pvc_esgoto_tubo` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.90m) + z(1.40m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.90m) + z(1.40m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 100→75; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_inspecao_quadrada.entrada DN 40; conectou: true; tubos: x(4.96m) + z(0.96m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.97m) + z(1.47m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.97m) + z(1.47m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | — | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 50→40; tubos novos: 1; ligado ao anterior: true | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_inspecao_quadrada.entrada DN 40; conectou: true; tubos: x(4.98m) + z(0.98m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_esgoto_tubo_corte` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.99m) + z(1.49m) | rede: conexao_afastada, incompativel | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.99m) + z(1.49m) | rede: conexao_afastada, incompativel | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | rede: conexao_afastada, incompativel | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada, incompativel | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 25→20; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada, incompativel | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_dagua.entrada DN 25; conectou: true; tubos: x(4.99m) + z(0.99m) | rede: conexao_afastada, incompativel | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S10 | OK | sim | 2 (2 tubos) | — | tubos: 2; peças: {} | rede: conexao_afastada | sim (2 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.99m) + z(1.49m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.99m) + z(1.49m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | — | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 25→20; tubos novos: 1; ligado ao anterior: true | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_dagua.entrada DN 25; conectou: true; tubos: x(4.99m) + z(0.99m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_pvc_soldavel_tubo_corte` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.96m) + z(1.46m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.96m) + z(1.46m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 25→20; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_dagua.entrada DN 25; conectou: true; tubos: x(4.96m) + z(0.96m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_agua_fria` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.96m) + z(1.46m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.96m) + z(1.46m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 22→28; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_pia_cozinha.agua_quente DN 22; conectou: true; tubos: x(4.96m) + z(0.96m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_aq` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.90m) + z(1.40m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.90m) + z(1.40m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 100→75; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_caixa_inspecao_quadrada.entrada DN 100; conectou: true; tubos: x(4.90m) + z(0.90m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S10 | bloqueado | não | 0 (0 tubos) | — | tubos: 0; peças: {} | Bloqueado: trecho de 7000 mm passa do comprimento máximo da família (6000 mm). Clique um ponto intermediário para dividir o trecho. | não | nenhum (projeção do corpo) |
| `fam_tubo_esgoto` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.96m) + z(1.46m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.96m) + z(1.46m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 20→16; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_inc_abrigo_gas.entrada DN 20; conectou: true; tubos: x(4.96m) + z(0.96m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_gas` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.95m) + z(1.45m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.95m) + z(1.45m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 32→25; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_inc_hidrante_abrigo.entrada DN 32; conectou: true; tubos: x(4.95m) + z(0.95m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_inc` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.92m) + z(1.43m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.92m) + z(1.43m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 75→50; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_pluvial_caixa_areia.entrada DN 75; conectou: true; tubos: x(4.92m) + z(0.93m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_pluvial` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S1 | OK | sim | 1 (1 tubos) | — | tubos: x(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S2 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.95m) + z(1.45m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S3 | OK | sim | 3 (2 tubos) | curva90×1 | tubos: x(2.95m) + z(1.45m) | — | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S4 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(2.83m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S5 | OK | sim | 5 (3 tubos) | curva90×1, curva45×1 | tubos: 3; peças: {"curva90":1,"curva45":1} | — | sim (3 trechos, 2 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S6 | OK | sim | 3 (2 tubos) | te×1 | tubos novos: 2 | rede: conexao_afastada | sim (3 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S7 | OK | sim | 2 (1 tubos) | reducao×1 | DN 50→40; tubos novos: 1; ligado ao anterior: true | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S8 | OK | sim | 1 (1 tubos) | — | tubos: inclinado(3.00m) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S9 | OK | sim | 3 (2 tubos) | curva90×1 | porta: fam_vent_terminal.a DN 50; conectou: true; tubos: x(4.95m) + z(0.95m) | rede: incompativel | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S10 | OK | sim | 3 (2 tubos) | luva×1 | tubos: 2; peças: {"luva":1} | rede: conexao_afastada | sim (2 trechos, 1 conex.) | nenhum (projeção do corpo) |
| `fam_tubo_vent` | S11 | OK | sim | 2 (2 tubos) | — | planta: OK (z(2.00m)); coluna 3D: OK (z(2.00m)) | — | sim (1 trechos, 0 conex.) | nenhum (projeção do corpo) |

## Peças existentes na biblioteca por domínio

| Domínio | Peças (função: família; nº de ligações) |
|---|---|
| agua_fria | curva45: `fam_agua_fria_joelho45` (2); curva45: `fam_pvc_soldavel_curva45` (2); curva45: `fam_pvc_soldavel_joelho45` (2); curva90: `fam_agua_fria_joelho90` (2); curva90: `fam_pvc_soldavel_curva90` (2); curva90: `fam_pvc_soldavel_joelho90` (2); luva: `fam_agua_fria_luva` (2); luva: `fam_agua_fria_uniao` (2); luva: `fam_pvc_soldavel_luva` (2); luva: `fam_pvc_soldavel_luva_correr` (2); luva: `fam_pvc_soldavel_uniao` (2); outra: `fam_prumada_af` (2); reducao: `fam_agua_fria_reducao` (2); reducao: `fam_pvc_soldavel_luva_reducao` (2); registro: `fam_agua_fria_registro_gaveta` (2); registro: `fam_agua_fria_registro_pressao` (2); tampao: `fam_pvc_soldavel_tampao` (1); te: `fam_agua_fria_te` (3); te: `fam_pvc_soldavel_te` (3); te: `fam_pvc_soldavel_te_reducao` (3) |
| agua_quente | curva45: `fam_aq_joelho45` (2); curva90: `fam_aq_joelho90` (2); luva: `fam_aq_luva` (2); luva: `fam_aq_uniao` (2); outra: `fam_prumada_aq` (2); reducao: `fam_aq_reducao` (2); registro: `fam_aq_registro_gaveta` (2); registro: `fam_aq_registro_pressao` (2); te: `fam_aq_te` (3) |
| ar_insuflamento | curva45: `fam_duto_curva45_redonda` (2); curva45: `fam_duto_curva45_retangular` (2); curva90: `fam_duto_curva_redonda` (2); curva90: `fam_duto_curva_retangular` (2); reducao: `fam_duto_reducao` (2); reducao: `fam_duto_reducao_retangular` (2); te: `fam_duto_te_redondo` (3); te: `fam_duto_te_retangular` (3) |
| eletrica_forca | outra: `fam_eletroduto_entrada_ponteira` (2) |
| eletrocalha | curva45: `fam_eletrocalha_curva45` (2); curva45: `fam_eletrocalha_perfurada_curva45` (2); curva45: `fam_leito_cabos_curva45` (2); curva90: `fam_eletrocalha_curva` (2); curva90: `fam_eletrocalha_perfurada_curva` (2); curva90: `fam_leito_cabos_curva` (2); outra: `fam_eletrocalha_perfurada_cruzamento` (4); outra: `fam_eletrocalha_suporte` (2); outra: `fam_eletrocalha_tirante` (2); te: `fam_eletrocalha_perfurada_te` (3); te: `fam_eletrocalha_te` (3); te: `fam_leito_cabos_te` (3) |
| eletroduto | curva45: `fam_eletroduto_corrugado_curva45` (2); curva45: `fam_eletroduto_curva45` (2); curva45: `fam_eletroduto_curva45_real` (2); curva90: `fam_eletrica_curva90` (2); curva90: `fam_eletroduto_corrugado_curva90` (2); curva90: `fam_eletroduto_curva_variavel` (2); curva90: `fam_eletroduto_curva90` (2); curva90: `fam_eletroduto_curva90_real` (2); curva90: `fam_eletroduto_entrada_curva` (2); luva: `fam_eletrica_luva` (2); luva: `fam_eletrica_luva_pressao` (2); luva: `fam_eletroduto_caixa_luva` (2); luva: `fam_eletroduto_corrugado_luva` (2); luva: `fam_eletroduto_luva` (2); luva: `fam_eletroduto_luva_real` (2); luva: `fam_eletroduto_uniao` (2); outra: `fam_eletroduto_abracadeira_d` (2); outra: `fam_eletroduto_arruela` (2); outra: `fam_eletroduto_conector_caixa` (2); outra: `fam_eletroduto_entrada_ponteira` (2); reducao: `fam_eletroduto_bucha` (2); reducao: `fam_eletroduto_reducao` (2); reducao: `fam_eletroduto_reducao_real` (2); te: `fam_eletroduto_te_real` (3) |
| esgoto | adaptador: `fam_vent_adaptador_esgoto` (2); curva45: `fam_esgoto_curva45` (2); curva45: `fam_pvc_esgoto_curva45_curta` (2); curva45: `fam_pvc_esgoto_curva45_longa` (2); curva45: `fam_pvc_esgoto_joelho45` (2); curva45: `fam_pvc_esgoto_reforcado_joelho45` (2); curva90: `fam_esgoto_curva90` (2); curva90: `fam_pvc_esgoto_curva90_curta` (2); curva90: `fam_pvc_esgoto_curva90_longa` (2); curva90: `fam_pvc_esgoto_joelho90` (2); curva90: `fam_pvc_esgoto_joelho90_visita` (2); curva90: `fam_pvc_esgoto_reforcado_curva90` (2); curva90: `fam_pvc_esgoto_reforcado_curva90_pe_coluna` (2); curva90: `fam_pvc_esgoto_reforcado_joelho90` (2); curva90: `fam_pvc_esgoto_reforcado_joelho90_visita` (2); juncao45: `fam_esgoto_juncao45` (3); juncao45: `fam_pvc_esgoto_juncao45` (3); juncao45: `fam_pvc_esgoto_juncao45_dupla` (4); juncao45: `fam_pvc_esgoto_juncao45_reducao` (3); juncao45: `fam_pvc_esgoto_reforcado_juncao45` (3); juncao45: `fam_pvc_esgoto_reforcado_juncao45_dupla` (4); juncao45: `fam_pvc_esgoto_reforcado_juncao45_reducao` (3); luva: `fam_esgoto_luva` (2); luva: `fam_pvc_esgoto_luva` (2); luva: `fam_pvc_esgoto_luva_correr` (2); outra: `fam_prumada_esgoto` (2); reducao: `fam_esgoto_reducao` (2); reducao: `fam_pvc_esgoto_bucha` (2); reducao: `fam_pvc_esgoto_reducao_excentrica` (2); reducao: `fam_pvc_esgoto_reforcado_reducao_excentrica` (2); tampao: `fam_esgoto_tampao` (1); tampao: `fam_pvc_esgoto_reforcado_tampao` (1); tampao: `fam_pvc_esgoto_tampao` (1); te: `fam_esgoto_te` (3); te: `fam_pvc_esgoto_reforcado_te` (3); te: `fam_pvc_esgoto_reforcado_te_inspecao` (2); te: `fam_pvc_esgoto_reforcado_te_reducao` (3); te: `fam_pvc_esgoto_te` (3); te: `fam_pvc_esgoto_te_inspecao` (2); te: `fam_pvc_esgoto_te_reducao` (3) |
| gas | curva45: `fam_gas_joelho45` (2); curva90: `fam_gas_joelho90` (2); luva: `fam_gas_luva` (2); luva: `fam_gas_uniao` (2); outra: `fam_prumada_gas` (2); reducao: `fam_gas_reducao` (2); registro: `fam_gas_registro` (2); tampao: `fam_gas_ponto` (1); te: `fam_gas_te` (3) |
| incendio | curva45: `fam_inc_joelho45` (2); curva90: `fam_inc_joelho90` (2); luva: `fam_inc_luva` (2); luva: `fam_inc_uniao` (2); outra: `fam_prumada_inc` (2); reducao: `fam_inc_reducao` (2); registro: `fam_inc_registro_gaveta` (2); te: `fam_inc_te` (3) |
| pluvial | curva45: `fam_pluvial_curva45` (2); curva90: `fam_pluvial_curva90` (2); juncao45: `fam_pluvial_juncao45` (3); luva: `fam_pluvial_luva` (2); outra: `fam_prumada_pluvial` (2); reducao: `fam_pluvial_reducao` (2); tampao: `fam_pluvial_tampao` (1); te: `fam_pluvial_te` (3) |
| ventilacao | adaptador: `fam_vent_adaptador_esgoto` (2); curva45: `fam_vent_curva45` (2); curva90: `fam_vent_curva90` (2); juncao45: `fam_vent_juncao45` (3); luva: `fam_vent_luva` (2); outra: `fam_prumada_vent` (2); reducao: `fam_vent_reducao` (2); tampao: `fam_vent_tampao` (1); te: `fam_vent_te` (3) |

## O QUE FALTA (priorizado por família)

Cada item traz o custo: **ligar existente (barato)** quando a peça/família já existe na biblioteca e basta ligar em regras/tipo/UI/testes; **criar peça/família (caro)** quando falta família, peça, símbolo ou regra nova.

### `fam_duto_redondo` — Duto redondo (tipo `duto_redondo`)

1. **Tipo com regras** — Tipo próprio **duto_redondo** (Duto redondo); regras ligadas: tubo, curva90, curva45, te, reducao; peças do tipo não oferecidas: juncao45, luva, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_duto_curva45_redonda, curva45:fam_duto_curva45_retangular, curva90:fam_duto_curva_redonda, curva90:fam_duto_curva_retangular, reducao:fam_duto_reducao, reducao:fam_duto_reducao_retangular, te:fam_duto_te_redondo, te:fam_duto_te_retangular; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, luva, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; luva: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz sem parâmetro DN (seção/dimensões definidas pelos tipos). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio ar_insuflamento. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Fora do quantitativo hidráulico por categoria duto; usar o quantitativo do sistema (hvac). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (ar_insuflamento): fam_duto_retangular; tipos: duto_retangular→fam_duto_retangular, duto_redondo→fam_duto_redondo; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
10. **Cenários da matriz** — Cenários que não fecham OK: não suportado em S7, S9; bloqueado em S10. — _criar peça/família (caro)_

### `fam_duto_retangular` — Duto retangular (tipo `duto_retangular`)

1. **Tipo com regras** — Tipo próprio **duto_retangular** (Duto retangular); regras ligadas: tubo, curva90, curva45, te, reducao; peças do tipo não oferecidas: juncao45, luva, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_duto_curva45_redonda, curva45:fam_duto_curva45_retangular, curva90:fam_duto_curva_redonda, curva90:fam_duto_curva_retangular, reducao:fam_duto_reducao, reducao:fam_duto_reducao_retangular, te:fam_duto_te_redondo, te:fam_duto_te_retangular; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, luva, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; luva: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz sem parâmetro DN (seção/dimensões definidas pelos tipos). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio ar_insuflamento. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Fora do quantitativo hidráulico por categoria duto; usar o quantitativo do sistema (hvac). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (ar_insuflamento): fam_duto_redondo; tipos: duto_retangular→fam_duto_retangular, duto_redondo→fam_duto_redondo; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
10. **Cenários da matriz** — Cenários que não fecham OK: não suportado em S7, S9; bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletrica_tubo` — Eletroduto rígido soldável com bolsa (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletrica_tubo_corte` — Eletroduto rígido soldável cortado (tipo `eletroduto_pvc_rigido`)

1. **Tipo com regras** — Tipo próprio **eletroduto_pvc_rigido** (Eletroduto PVC rígido soldável); regras ligadas: tubo, curva90, curva45, te, luva, reducao; peças do tipo não oferecidas: juncao45, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Tipo fixa DN: 20, 25, 32 mm (linha eletroduto rígido soldável do fabricante; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_eletrocalha_perfurada_reta` — Eletrocalha perfilada reta (tipo `eletrocalha_perfurada`)

1. **Tipo com regras** — Tipo próprio **eletrocalha_perfurada** (Eletrocalha perfilada); regras ligadas: tubo, curva90, curva45, te; peças do tipo não oferecidas: juncao45, luva, reducao, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_eletrocalha_curva45, curva45:fam_eletrocalha_perfurada_curva45, curva45:fam_leito_cabos_curva45, curva90:fam_eletrocalha_curva, curva90:fam_eletrocalha_perfurada_curva, curva90:fam_leito_cabos_curva, outra:fam_eletrocalha_perfurada_cruzamento, outra:fam_eletrocalha_suporte, outra:fam_eletrocalha_tirante, te:fam_eletrocalha_perfurada_te, te:fam_eletrocalha_te, te:fam_leito_cabos_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, luva, reducao, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; luva: nenhuma; reducao: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz sem parâmetro DN (seção/dimensões definidas pelos tipos). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletrocalha. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (eletrocalha): fam_eletrocalha_reta, fam_leito_cabos_reta; tipos: eletrocalha_metalica→fam_eletrocalha_reta, eletrocalha_perfurada→fam_eletrocalha_perfurada_reta, leito_cabos→fam_leito_cabos_reta; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
10. **Cenários da matriz** — Cenários que não fecham OK: não suportado em S7; bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletrocalha_reta` — Eletrocalha reta (tipo `eletrocalha_metalica`)

1. **Tipo com regras** — Tipo próprio **eletrocalha_metalica** (Eletrocalha metálica); regras ligadas: tubo, curva90, curva45, te; peças do tipo não oferecidas: juncao45, luva, reducao, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_eletrocalha_curva45, curva45:fam_eletrocalha_perfurada_curva45, curva45:fam_leito_cabos_curva45, curva90:fam_eletrocalha_curva, curva90:fam_eletrocalha_perfurada_curva, curva90:fam_leito_cabos_curva, outra:fam_eletrocalha_perfurada_cruzamento, outra:fam_eletrocalha_suporte, outra:fam_eletrocalha_tirante, te:fam_eletrocalha_perfurada_te, te:fam_eletrocalha_te, te:fam_leito_cabos_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, luva, reducao, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; luva: nenhuma; reducao: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz sem parâmetro DN (seção/dimensões definidas pelos tipos). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletrocalha. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (eletrocalha): fam_eletrocalha_perfurada_reta, fam_leito_cabos_reta; tipos: eletrocalha_metalica→fam_eletrocalha_reta, eletrocalha_perfurada→fam_eletrocalha_perfurada_reta, leito_cabos→fam_leito_cabos_reta; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
10. **Cenários da matriz** — Cenários que não fecham OK: não suportado em S7; bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_corrugado_amarelo` — Eletroduto corrugado amarelo (tipo `eletroduto_corrugado`)

1. **Tipo com regras** — Tipo próprio **eletroduto_corrugado** (Eletroduto corrugado amarelo) é sem conexões por projeto (semConexoes=true): na ferramenta Eletroduto não usa curva, luva nem tê; traçado na ferramenta Tubo usa regras rígidas: tubo, curva90, curva45, te, luva, reducao. Peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Tipo fixa DN: 20, 25, 32 mm (linha eletroduto corrugado amarelo do fabricante; catálogo da série não declarado). — _criar peça/família (caro)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_corrugado_amarelo_real` — Eletroduto corrugado amarelo ondulado (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_corrugado_laranja_real` — Eletroduto corrugado laranja ondulado (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_corrugado_reforcado` — Eletroduto corrugado reforçado (tipo `eletroduto_corrugado_reforcado`)

1. **Tipo com regras** — Tipo próprio **eletroduto_corrugado_reforcado** (Eletroduto corrugado reforçado) é sem conexões por projeto (semConexoes=true): na ferramenta Eletroduto não usa curva, luva nem tê; traçado na ferramenta Tubo usa regras rígidas: tubo, curva90, curva45, te, luva, reducao. Peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Tipo fixa DN: 20, 25, 32 mm (linha eletroduto corrugado reforçado do fabricante; catálogo da série não declarado). — _criar peça/família (caro)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_entrada_pontalete` — Pontalete de entrada (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz sem parâmetro DN (seção/dimensões definidas pelos tipos). — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S1, S2, S3, S4, S5, S6, S7, S8, S9, S10, S11. — _criar peça/família (caro)_

### `fam_eletroduto_rigido` — Eletroduto rígido de PVC (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32, 40, 50. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_rigido_aco` — Eletroduto rígido de aço galvanizado (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_pvc_cinza, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_rigido_pvc_cinza` — Eletroduto rígido de PVC cinza (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_preto; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_eletroduto_rigido_pvc_preto` — Eletroduto rígido de PVC preto (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio eletroduto (tubo=fam_eletroduto_rigido_pvc_cinza, curva90=fam_eletroduto_curva90_real, curva45=fam_eletroduto_curva45_real, te=fam_eletroduto_te_real, luva=fam_eletroduto_luva_real, reducao=fam_eletroduto_reducao_real); peças do domínio na biblioteca: curva45:fam_eletroduto_corrugado_curva45, curva45:fam_eletroduto_curva45, curva45:fam_eletroduto_curva45_real, curva90:fam_eletrica_curva90, curva90:fam_eletroduto_corrugado_curva90, curva90:fam_eletroduto_curva_variavel, curva90:fam_eletroduto_curva90, curva90:fam_eletroduto_curva90_real, curva90:fam_eletroduto_entrada_curva, luva:fam_eletrica_luva, luva:fam_eletrica_luva_pressao, luva:fam_eletroduto_caixa_luva, luva:fam_eletroduto_corrugado_luva, luva:fam_eletroduto_luva, luva:fam_eletroduto_luva_real, luva:fam_eletroduto_uniao, outra:fam_eletroduto_abracadeira_d, outra:fam_eletroduto_arruela, outra:fam_eletroduto_conector_caixa, outra:fam_eletroduto_entrada_ponteira, reducao:fam_eletroduto_bucha, reducao:fam_eletroduto_reducao, reducao:fam_eletroduto_reducao_real, te:fam_eletroduto_te_real; funções sem peça no domínio: juncao45, tampao; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 20, 25, 32. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletroduto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (eletroduto): fam_eletrica_tubo, fam_eletrica_tubo_corte, fam_eletroduto_corrugado_amarelo, fam_eletroduto_corrugado_amarelo_real, fam_eletroduto_corrugado_laranja_real, fam_eletroduto_corrugado_reforcado, fam_eletroduto_entrada_pontalete, fam_eletroduto_rigido, fam_eletroduto_rigido_aco, fam_eletroduto_rigido_pvc_cinza; tipos: eletroduto_pvc_rigido→fam_eletrica_tubo_corte, eletroduto_corrugado→fam_eletroduto_corrugado_amarelo, eletroduto_corrugado_reforcado→fam_eletroduto_corrugado_reforcado; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_leito_cabos_reta` — Leito de cabos reto (tipo `leito_cabos`)

1. **Tipo com regras** — Tipo próprio **leito_cabos** (Leito de cabos); regras ligadas: tubo, curva90, curva45, te; peças do tipo não oferecidas: juncao45, luva, reducao, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_eletrocalha_curva45, curva45:fam_eletrocalha_perfurada_curva45, curva45:fam_leito_cabos_curva45, curva90:fam_eletrocalha_curva, curva90:fam_eletrocalha_perfurada_curva, curva90:fam_leito_cabos_curva, outra:fam_eletrocalha_perfurada_cruzamento, outra:fam_eletrocalha_suporte, outra:fam_eletrocalha_tirante, te:fam_eletrocalha_perfurada_te, te:fam_eletrocalha_te, te:fam_leito_cabos_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, luva, reducao, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; luva: nenhuma; reducao: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz sem parâmetro DN (seção/dimensões definidas pelos tipos). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio eletrocalha. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Símbolo de planta próprio (planta). — _ligar existente (barato)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: planta); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Fora do quantitativo hidráulico por categoria eletroduto; usar o quantitativo do sistema (eletrico). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (eletrocalha): fam_eletrocalha_perfurada_reta, fam_eletrocalha_reta; tipos: eletrocalha_metalica→fam_eletrocalha_reta, eletrocalha_perfurada→fam_eletrocalha_perfurada_reta, leito_cabos→fam_leito_cabos_reta; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_
10. **Cenários da matriz** — Cenários que não fecham OK: não suportado em S7; bloqueado em S10. — _criar peça/família (caro)_

### `fam_pvc_esgoto_tubo` — Tubo de esgoto PVC (bolsa e ponta) (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio esgoto (tubo=fam_tubo_esgoto, curva90=fam_esgoto_curva90, curva45=fam_esgoto_curva45, te=fam_esgoto_te, juncao45=fam_esgoto_juncao45, luva=fam_esgoto_luva, reducao=fam_esgoto_reducao, tampao=fam_esgoto_tampao); peças do domínio na biblioteca: adaptador:fam_vent_adaptador_esgoto, curva45:fam_esgoto_curva45, curva45:fam_pvc_esgoto_curva45_curta, curva45:fam_pvc_esgoto_curva45_longa, curva45:fam_pvc_esgoto_joelho45, curva45:fam_pvc_esgoto_reforcado_joelho45, curva90:fam_esgoto_curva90, curva90:fam_pvc_esgoto_curva90_curta, curva90:fam_pvc_esgoto_curva90_longa, curva90:fam_pvc_esgoto_joelho90, curva90:fam_pvc_esgoto_joelho90_visita, curva90:fam_pvc_esgoto_reforcado_curva90, curva90:fam_pvc_esgoto_reforcado_curva90_pe_coluna, curva90:fam_pvc_esgoto_reforcado_joelho90, curva90:fam_pvc_esgoto_reforcado_joelho90_visita, juncao45:fam_esgoto_juncao45, juncao45:fam_pvc_esgoto_juncao45, juncao45:fam_pvc_esgoto_juncao45_dupla, juncao45:fam_pvc_esgoto_juncao45_reducao, juncao45:fam_pvc_esgoto_reforcado_juncao45, juncao45:fam_pvc_esgoto_reforcado_juncao45_dupla, juncao45:fam_pvc_esgoto_reforcado_juncao45_reducao, luva:fam_esgoto_luva, luva:fam_pvc_esgoto_luva, luva:fam_pvc_esgoto_luva_correr, outra:fam_prumada_esgoto, reducao:fam_esgoto_reducao, reducao:fam_pvc_esgoto_bucha, reducao:fam_pvc_esgoto_reducao_excentrica, reducao:fam_pvc_esgoto_reforcado_reducao_excentrica, tampao:fam_esgoto_tampao, tampao:fam_pvc_esgoto_reforcado_tampao, tampao:fam_pvc_esgoto_tampao, te:fam_esgoto_te, te:fam_pvc_esgoto_reforcado_te, te:fam_pvc_esgoto_reforcado_te_inspecao, te:fam_pvc_esgoto_reforcado_te_reducao, te:fam_pvc_esgoto_te, te:fam_pvc_esgoto_te_inspecao, te:fam_pvc_esgoto_te_reducao; funções sem peça no domínio: nenhuma; tê de redução na biblioteca: sim (fam_pvc_esgoto_reforcado_te_reducao, fam_pvc_esgoto_te_reducao). — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 40, 50, 75, 100, 150, 200, 250. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade padrão: sem tipo: usa a nota decl.esgoto.dn100ouMais=1% no fallback do domínio (valor típico editável); ventilação: peças existentes (fam_vent_adaptador_esgoto), regra de ligação não ligada no tipo. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (esgoto): fam_pvc_esgoto_tubo_corte, fam_tubo_esgoto; tipos: pvc_esgoto→fam_pvc_esgoto_tubo_corte; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_pvc_esgoto_tubo_corte` — Tubo de esgoto PVC (trecho cortado) (tipo `pvc_esgoto`)

1. **Tipo com regras** — Tipo próprio **pvc_esgoto** (Esgoto PVC); regras ligadas: tubo, curva90, curva45, te, juncao45, luva, reducao, tampao; peças do tipo não oferecidas: nenhuma; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: adaptador:fam_vent_adaptador_esgoto, curva45:fam_esgoto_curva45, curva45:fam_pvc_esgoto_curva45_curta, curva45:fam_pvc_esgoto_curva45_longa, curva45:fam_pvc_esgoto_joelho45, curva45:fam_pvc_esgoto_reforcado_joelho45, curva90:fam_esgoto_curva90, curva90:fam_pvc_esgoto_curva90_curta, curva90:fam_pvc_esgoto_curva90_longa, curva90:fam_pvc_esgoto_joelho90, curva90:fam_pvc_esgoto_joelho90_visita, curva90:fam_pvc_esgoto_reforcado_curva90, curva90:fam_pvc_esgoto_reforcado_curva90_pe_coluna, curva90:fam_pvc_esgoto_reforcado_joelho90, curva90:fam_pvc_esgoto_reforcado_joelho90_visita, juncao45:fam_esgoto_juncao45, juncao45:fam_pvc_esgoto_juncao45, juncao45:fam_pvc_esgoto_juncao45_dupla, juncao45:fam_pvc_esgoto_juncao45_reducao, juncao45:fam_pvc_esgoto_reforcado_juncao45, juncao45:fam_pvc_esgoto_reforcado_juncao45_dupla, juncao45:fam_pvc_esgoto_reforcado_juncao45_reducao, luva:fam_esgoto_luva, luva:fam_pvc_esgoto_luva, luva:fam_pvc_esgoto_luva_correr, outra:fam_prumada_esgoto, reducao:fam_esgoto_reducao, reducao:fam_pvc_esgoto_bucha, reducao:fam_pvc_esgoto_reducao_excentrica, reducao:fam_pvc_esgoto_reforcado_reducao_excentrica, tampao:fam_esgoto_tampao, tampao:fam_pvc_esgoto_reforcado_tampao, tampao:fam_pvc_esgoto_tampao, te:fam_esgoto_te, te:fam_pvc_esgoto_reforcado_te, te:fam_pvc_esgoto_reforcado_te_inspecao, te:fam_pvc_esgoto_reforcado_te_reducao, te:fam_pvc_esgoto_te, te:fam_pvc_esgoto_te_inspecao, te:fam_pvc_esgoto_te_reducao; tê de redução na biblioteca: sim (fam_pvc_esgoto_reforcado_te_reducao, fam_pvc_esgoto_te_reducao). — _ligar existente (barato)_
2. **Bitolas (DN)** — Tipo fixa DN: 40, 50, 75, 100, 150, 200, 250 mm (linha esgoto PVC; catálogo da série disponível). — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade padrão: -2% por DN (nota decl.esgoto.ateDn75=2%, valor típico editável); ventilação: peças existentes (fam_vent_adaptador_esgoto), regra de ligação com junção 45° ligada. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (esgoto): fam_pvc_esgoto_tubo, fam_tubo_esgoto; tipos: pvc_esgoto→fam_pvc_esgoto_tubo_corte; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_pvc_soldavel_tubo` — Tubo de PVC soldável (bolsa e ponta) (tipo `pvc_soldavel_bolsa`)

1. **Tipo com regras** — Tipo próprio **pvc_soldavel_bolsa** (Água fria soldável (bolsa e ponta)); regras ligadas: tubo, curva90, curva45, te, luva, reducao, tampao; peças do tipo não oferecidas: juncao45; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_agua_fria_joelho45, curva45:fam_pvc_soldavel_curva45, curva45:fam_pvc_soldavel_joelho45, curva90:fam_agua_fria_joelho90, curva90:fam_pvc_soldavel_curva90, curva90:fam_pvc_soldavel_joelho90, luva:fam_agua_fria_luva, luva:fam_agua_fria_uniao, luva:fam_pvc_soldavel_luva, luva:fam_pvc_soldavel_luva_correr, luva:fam_pvc_soldavel_uniao, outra:fam_prumada_af, reducao:fam_agua_fria_reducao, reducao:fam_pvc_soldavel_luva_reducao, registro:fam_agua_fria_registro_gaveta, registro:fam_agua_fria_registro_pressao, tampao:fam_pvc_soldavel_tampao, te:fam_agua_fria_te, te:fam_pvc_soldavel_te, te:fam_pvc_soldavel_te_reducao; tê de redução na biblioteca: sim (fam_pvc_soldavel_te_reducao). — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45. Existentes na biblioteca do domínio: juncao45: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Tipo fixa DN: 20, 25, 32, 40, 50, 60, 75, 85, 110 mm (linha água fria soldável; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio agua_fria. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (agua_fria): fam_pvc_soldavel_tubo_corte, fam_tubo_agua_fria; tipos: pvc_soldavel→fam_pvc_soldavel_tubo_corte, agua_fria_soldavel→fam_tubo_agua_fria, pvc_soldavel_bolsa→fam_pvc_soldavel_tubo; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_pvc_soldavel_tubo_corte` — Tubo de PVC soldável (trecho cortado) (tipo `pvc_soldavel`)

1. **Tipo com regras** — Tipo próprio **pvc_soldavel** (Água fria soldável); regras ligadas: tubo, curva90, curva45, te, luva, reducao, tampao; peças do tipo não oferecidas: juncao45; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_agua_fria_joelho45, curva45:fam_pvc_soldavel_curva45, curva45:fam_pvc_soldavel_joelho45, curva90:fam_agua_fria_joelho90, curva90:fam_pvc_soldavel_curva90, curva90:fam_pvc_soldavel_joelho90, luva:fam_agua_fria_luva, luva:fam_agua_fria_uniao, luva:fam_pvc_soldavel_luva, luva:fam_pvc_soldavel_luva_correr, luva:fam_pvc_soldavel_uniao, outra:fam_prumada_af, reducao:fam_agua_fria_reducao, reducao:fam_pvc_soldavel_luva_reducao, registro:fam_agua_fria_registro_gaveta, registro:fam_agua_fria_registro_pressao, tampao:fam_pvc_soldavel_tampao, te:fam_agua_fria_te, te:fam_pvc_soldavel_te, te:fam_pvc_soldavel_te_reducao; tê de redução na biblioteca: sim (fam_pvc_soldavel_te_reducao). — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45. Existentes na biblioteca do domínio: juncao45: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Tipo fixa DN: 20, 25, 32, 40, 50, 60, 75, 85, 110 mm (linha água fria soldável; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio agua_fria. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (agua_fria): fam_pvc_soldavel_tubo, fam_tubo_agua_fria; tipos: pvc_soldavel→fam_pvc_soldavel_tubo_corte, agua_fria_soldavel→fam_tubo_agua_fria, pvc_soldavel_bolsa→fam_pvc_soldavel_tubo; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_tubo_agua_fria` — Tubo de água fria PVC (reto) (tipo `agua_fria_soldavel`)

1. **Tipo com regras** — Tipo próprio **agua_fria_soldavel** (Água fria PVC soldável); regras ligadas: tubo, curva90, curva45, te, luva, reducao, registro, valvula; peças do tipo não oferecidas: juncao45, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_agua_fria_joelho45, curva45:fam_pvc_soldavel_curva45, curva45:fam_pvc_soldavel_joelho45, curva90:fam_agua_fria_joelho90, curva90:fam_pvc_soldavel_curva90, curva90:fam_pvc_soldavel_joelho90, luva:fam_agua_fria_luva, luva:fam_agua_fria_uniao, luva:fam_pvc_soldavel_luva, luva:fam_pvc_soldavel_luva_correr, luva:fam_pvc_soldavel_uniao, outra:fam_prumada_af, reducao:fam_agua_fria_reducao, reducao:fam_pvc_soldavel_luva_reducao, registro:fam_agua_fria_registro_gaveta, registro:fam_agua_fria_registro_pressao, tampao:fam_pvc_soldavel_tampao, te:fam_agua_fria_te, te:fam_pvc_soldavel_te, te:fam_pvc_soldavel_te_reducao; tê de redução na biblioteca: sim (fam_pvc_soldavel_te_reducao). — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; tampao: fam_pvc_soldavel_tampao. — _ligar existente (barato)_
3. **Bitolas (DN)** — Tipo fixa DN: 20, 25, 32, 40, 50, 60, 75, 85, 110 mm (linha água fria PVC soldável; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio agua_fria. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (agua_fria): fam_pvc_soldavel_tubo, fam_pvc_soldavel_tubo_corte; tipos: pvc_soldavel→fam_pvc_soldavel_tubo_corte, agua_fria_soldavel→fam_tubo_agua_fria, pvc_soldavel_bolsa→fam_pvc_soldavel_tubo; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_tubo_aq` — Tubo de água quente CPVC (reto) (tipo `agua_quente_cpvc`)

1. **Tipo com regras** — Tipo próprio **agua_quente_cpvc** (Água quente CPVC); regras ligadas: tubo, curva90, curva45, te, luva, reducao, registro, valvula; peças do tipo não oferecidas: juncao45, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_aq_joelho45, curva90:fam_aq_joelho90, luva:fam_aq_luva, luva:fam_aq_uniao, outra:fam_prumada_aq, reducao:fam_aq_reducao, registro:fam_aq_registro_gaveta, registro:fam_aq_registro_pressao, te:fam_aq_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Tipo fixa DN: 15, 22, 28, 35, 42, 54 mm (linha água quente CPVC; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio agua_quente. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (agua_quente): só esta; tipos: agua_quente_cpvc→fam_tubo_aq; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_tubo_esgoto` — Tubo de esgoto PVC (reto) (sem tipo próprio)

1. **Tipo com regras** — sem tipo próprio; cai nas regras fixas do domínio esgoto (tubo=fam_tubo_esgoto, curva90=fam_esgoto_curva90, curva45=fam_esgoto_curva45, te=fam_esgoto_te, juncao45=fam_esgoto_juncao45, luva=fam_esgoto_luva, reducao=fam_esgoto_reducao, tampao=fam_esgoto_tampao); peças do domínio na biblioteca: adaptador:fam_vent_adaptador_esgoto, curva45:fam_esgoto_curva45, curva45:fam_pvc_esgoto_curva45_curta, curva45:fam_pvc_esgoto_curva45_longa, curva45:fam_pvc_esgoto_joelho45, curva45:fam_pvc_esgoto_reforcado_joelho45, curva90:fam_esgoto_curva90, curva90:fam_pvc_esgoto_curva90_curta, curva90:fam_pvc_esgoto_curva90_longa, curva90:fam_pvc_esgoto_joelho90, curva90:fam_pvc_esgoto_joelho90_visita, curva90:fam_pvc_esgoto_reforcado_curva90, curva90:fam_pvc_esgoto_reforcado_curva90_pe_coluna, curva90:fam_pvc_esgoto_reforcado_joelho90, curva90:fam_pvc_esgoto_reforcado_joelho90_visita, juncao45:fam_esgoto_juncao45, juncao45:fam_pvc_esgoto_juncao45, juncao45:fam_pvc_esgoto_juncao45_dupla, juncao45:fam_pvc_esgoto_juncao45_reducao, juncao45:fam_pvc_esgoto_reforcado_juncao45, juncao45:fam_pvc_esgoto_reforcado_juncao45_dupla, juncao45:fam_pvc_esgoto_reforcado_juncao45_reducao, luva:fam_esgoto_luva, luva:fam_pvc_esgoto_luva, luva:fam_pvc_esgoto_luva_correr, outra:fam_prumada_esgoto, reducao:fam_esgoto_reducao, reducao:fam_pvc_esgoto_bucha, reducao:fam_pvc_esgoto_reducao_excentrica, reducao:fam_pvc_esgoto_reforcado_reducao_excentrica, tampao:fam_esgoto_tampao, tampao:fam_pvc_esgoto_reforcado_tampao, tampao:fam_pvc_esgoto_tampao, te:fam_esgoto_te, te:fam_pvc_esgoto_reforcado_te, te:fam_pvc_esgoto_reforcado_te_inspecao, te:fam_pvc_esgoto_reforcado_te_reducao, te:fam_pvc_esgoto_te, te:fam_pvc_esgoto_te_inspecao, te:fam_pvc_esgoto_te_reducao; funções sem peça no domínio: nenhuma; tê de redução na biblioteca: sim (fam_pvc_esgoto_reforcado_te_reducao, fam_pvc_esgoto_te_reducao). — _ligar existente (barato)_
2. **Bitolas (DN)** — Sem restrição de DN no tipo; a família traz DN 40, 50, 75, 100, 150. — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade padrão: sem tipo: usa a nota decl.esgoto.dn100ouMais=1% no fallback do domínio (valor típico editável); ventilação: peças existentes (fam_vent_adaptador_esgoto), regra de ligação não ligada no tipo. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (esgoto): fam_pvc_esgoto_tubo, fam_pvc_esgoto_tubo_corte; tipos: pvc_esgoto→fam_pvc_esgoto_tubo_corte; sem tipo próprio: decidir id canônico e mapear/aliases. — _ligar existente (barato)_
9. **Cenários da matriz** — Cenários que não fecham OK: bloqueado em S10. — _criar peça/família (caro)_

### `fam_tubo_gas` — Tubo de gás (reto) (tipo `gas_multicamada`)

1. **Tipo com regras** — Tipo próprio **gas_multicamada** (Gás multicamada); regras ligadas: tubo, curva90, curva45, te, luva, reducao, registro; peças do tipo não oferecidas: juncao45, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_gas_joelho45, curva90:fam_gas_joelho90, luva:fam_gas_luva, luva:fam_gas_uniao, outra:fam_prumada_gas, reducao:fam_gas_reducao, registro:fam_gas_registro, tampao:fam_gas_ponto, te:fam_gas_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; tampao: fam_gas_ponto. — _ligar existente (barato)_
3. **Bitolas (DN)** — Tipo fixa DN: 16, 20, 25, 32 mm (linha gás multicamada; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio gas. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (gas): só esta; tipos: gas_multicamada→fam_tubo_gas; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_tubo_inc` — Tubo de incêndio (reto) (tipo `incendio_aco`)

1. **Tipo com regras** — Tipo próprio **incendio_aco** (Incêndio aço); regras ligadas: tubo, curva90, curva45, te, luva, reducao, registro; peças do tipo não oferecidas: juncao45, tampao; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_inc_joelho45, curva90:fam_inc_joelho90, luva:fam_inc_luva, luva:fam_inc_uniao, outra:fam_prumada_inc, reducao:fam_inc_reducao, registro:fam_inc_registro_gaveta, te:fam_inc_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Peças que o tipo não oferece** — Funções sem peça ligada no tipo: juncao45, tampao. Existentes na biblioteca do domínio: juncao45: nenhuma; tampao: nenhuma. — _criar peça/família (caro)_
3. **Bitolas (DN)** — Tipo fixa DN: 25, 32, 40, 50, 65, 75, 100 mm (linha incêndio em aço; catálogo da série disponível). — _ligar existente (barato)_
4. **Declividade e ventilação** — Declividade e ventilação não se aplicam ao domínio incendio. — _ligar existente (barato)_
5. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
6. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
7. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
8. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
9. **Migração de ids** — Famílias do mesmo domínio (incendio): só esta; tipos: incendio_aco→fam_tubo_inc; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_tubo_pluvial` — Tubo de águas pluviais PVC (reto) (tipo `pluvial_pvc`)

1. **Tipo com regras** — Tipo próprio **pluvial_pvc** (Pluvial PVC); regras ligadas: tubo, curva90, curva45, te, juncao45, luva, reducao, tampao; peças do tipo não oferecidas: nenhuma; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: curva45:fam_pluvial_curva45, curva90:fam_pluvial_curva90, juncao45:fam_pluvial_juncao45, luva:fam_pluvial_luva, outra:fam_prumada_pluvial, reducao:fam_pluvial_reducao, tampao:fam_pluvial_tampao, te:fam_pluvial_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Tipo fixa DN: 50, 75, 100, 150 mm (linha pluvial PVC; catálogo da série disponível). — _ligar existente (barato)_
3. **Declividade e ventilação** — Declividade padrão: -1% por DN (nota decl.pluvial=1%, valor típico editável); ventilação: sem peça de ventilação no domínio, regra de ligação com junção 45° ligada. — _criar peça/família (caro)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (pluvial): só esta; tipos: pluvial_pvc→fam_tubo_pluvial; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

### `fam_tubo_vent` — Tubo de ventilação do esgoto PVC (reto) (tipo `vent_pvc`)

1. **Tipo com regras** — Tipo próprio **vent_pvc** (Ventilação PVC); regras ligadas: tubo, curva90, curva45, te, juncao45, luva, reducao, tampao; peças do tipo não oferecidas: nenhuma; peças citadas ausentes na biblioteca: nenhuma. Peças do domínio na biblioteca: adaptador:fam_vent_adaptador_esgoto, curva45:fam_vent_curva45, curva90:fam_vent_curva90, juncao45:fam_vent_juncao45, luva:fam_vent_luva, outra:fam_prumada_vent, reducao:fam_vent_reducao, tampao:fam_vent_tampao, te:fam_vent_te; tê de redução na biblioteca: não. — _ligar existente (barato)_
2. **Bitolas (DN)** — Tipo fixa DN: 40, 50, 75, 100 mm (linha ventilação PVC; catálogo da série disponível). — _ligar existente (barato)_
3. **Declividade e ventilação** — Ramal de ventilação: declividade padrão 1% (nota decl.ventilacao=1%); terminais/adaptadores existentes: fam_vent_adaptador_esgoto. — _ligar existente (barato)_
4. **Pontos de ligação das peças** — Todas as peças ligadas nas regras têm as ligações físicas esperadas. — _ligar existente (barato)_
5. **Símbolo em planta** — Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo. — _criar peça/família (caro)_
6. **Cortes/elevações** — Sem símbolo próprio de corte/elevação (vistas: nenhuma); usar o corpo 3D existente. — _criar peça/família (caro)_
7. **Quantitativo** — Entra no quantitativo hidráulico (tubos e conexões contam). — _ligar existente (barato)_
8. **Migração de ids** — Famílias do mesmo domínio (ventilacao): só esta; tipos: vent_pvc→fam_tubo_vent; já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico. — _ligar existente (barato)_

