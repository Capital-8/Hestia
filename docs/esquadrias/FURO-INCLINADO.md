# Furo com forma em parede inclinada — investigação e desenho (EV-INCL-0)

Documento de desenho; nenhum código/teste foi alterado.

## 1. Resumo

Hoje a forma (`OpeningType.shape`) só fura pela forma real em parede vertical (reta ou curva). Com `Wall.tilt != 0` a rota cai em retângulo, o Rust não é chamado e sai o aviso `forma-vao-ignorada-na-parede`. Medido no bloco de 0,14 m, círculo 0,8 × 0,8: reta/curva **0,0702 m³**; inclinada +10° **0,0896 m³** (retângulo); curva inclinada **0,0946 m³**. O alvo é a forma real na inclinada: **0,0702 m³** na reta inclinada (área da forma × espessura), com o mesmo prisma perpendicular à face que o retângulo atual. Isso exige um cortador oblíquo no Rust (mudança pequena).

## 2. Caminho atual (arquivo:linha)

### 2.1 Onde a rota ignora a forma

- `packages/engine/src/furoContornoDespacho.ts:234-246`: `rotaDoVao` devolve `parede-inclinada` em `:236` antes de olhar o cliente; `:223` lista o motivo; `:249-257` separa retangulares/contorno.
- `packages/engine/src/resolveContorno.ts:53-75`: `contornoDoGrupo` só cria `furosContorno` quando `rotaDoVao(...).via === 'contorno'` (`:60`); o grupo inclinado passa `clusterInclinado: semRegioes`.
- `packages/engine/src/resolve.ts:428-430`: `semRegioes = group.some(f => !!f.wall.tilt)`; `:468` publica `tiltCuts`; `:472` só publica `furosContorno` se o contorno existir. `packages/engine/src/openingShapeIssues.ts:67-73` avisa sempre que `host.tilt != 0` (`:70-72`), sem olhar a rota.

### 2.2 Parede inclinada e furo retangular atual

- Sólido: `packages/render/src/model3d/wallTiltSolid.ts:21-42` (`tiltMap`: `y += z·tanθ` e espessura `1/cosθ`, reta e arco); `:285-389` (`extrudeLayerTilted`); `:316-317` aplica `tiltCutZ` nas cotas do furo antes do mapa.
- Furo: `packages/engine/src/openingCut.ts:26-42` (`openingRect`/`openingHole`), `:48-55` (`openingTiltCut`), `:58-66` (`openingTiltPlane`/`openingTiltCuts`); `packages/engine/src/openingTilt.ts:87-120` (`TiltCut`/`tiltCutZ`) e `:58-68` (`removedVolume = w·h·t` no modo `inclinado`).
- Direção: prisma **perpendicular às faces**; ombreiras em planos verticais `x = const`, topo/base com normal `v = (0, sinθ, cosθ)`. Montagem: prisma vertical no pré-mapa + `z − dn·sinθ` nos vértices do furo + `tiltMap`; referência `sMid`, as duas faces veem o retângulo deslocado de `t·sinθ` em `z`.
- Quantitativo/3D: `packages/engine/src/quantities.ts:96-104` devolve `(fator−1)·w·h·e` para não escalar o furo perpendicular; `packages/engine/src/wallTiltQuantities.ts:61-65` reconhece o vão inclinado. `packages/render/src/model3d/solids.ts:395-401` desliga `camadaFurada` quando `tilted`; `packages/render/src/model3d/paredesInstanciadas3d.ts:101` também desliga as caixas.

### 2.3 Furo por contorno na vertical (reta e curva)

- Contorno/despacho: `resolveContorno.ts:53-75`; `furoContornoParede.ts:29-30` (`outline(forma)` + `offset` + `sill`), `:109-152` (`camadaFurada`), `:123-126` (chamada), `:147-151` (`removido`/`volume`), `:159-166` (área de face); `furoContornoDespacho.ts:180-198`; `packages/geom/src/furoPrisma.ts:212-265` (ABI) e `:311-368` (`furarPrismas`); `packages/engine/src/furoClienteReal.ts:77-90` (pedido).
- Rust: `crates/geom-wasm/src/furo_contorno_prisma.rs:166-174` (`cortador`: contorno `[x,z]` extrudado em `s`), `:205-222` (`cortador_curvo`: leque radial), `:257-376` (`furar_prisma_cur`), ABI `:583` (`furo_prisma_furar`) e `:646/:656` (`_curvo`). Alvo = prisma vertical; cortador = prisma horizontal em `s`; sem shear, não serve na inclinada.

### 2.4 Elevação, corte, DXF e quantitativos

- `packages/engine/src/section.ts:346-403` (faixas); `:359-367` usa `tiltSectionMap`/`tiltBandCut` e **ignora** `vaziosCorte` no caminho inclinado; `:404-448` monta o vão; `:417-442` usa `contornoDoOpeningNaSecao` quando há `furosContorno`; sem ele, retângulo com `openingTiltGeom` (`zTop = sill + h·cosθ`).
- `packages/engine/src/vaoContornoVistas.ts:47-49` lê `furosContorno`; `:102` (`vaziosDoCorte`), `:169` (`contornoDoOpeningNaSecao`); `packages/engine/src/openingShapeViews.ts:47/55/66` (`elevationOutline`/`cutHalfWidth`/`verticalCutProfile`).
- DXF: `packages/io/src/dxfSection.ts:18-30` e `:139-158` — os anéis vêm de `section.openings[].contorno`; sem contorno na inclinada, desenha o retângulo.
- `openingsArea`: `quantities.ts:129-136`; com `furosContorno` usa `areaPerimetroDoContorno(forma).area` (`:132-133`); sem ele usa `w × altura` (`:135`). Hoje o círculo na inclinada mede 0,64 m²; devia medir 0,5012 m².
- Planta: `resolveContorno.ts:81-85` (`furoDePlanta`/`cutHalfWidth`); `wallTiltPlan.ts:222-253` desloca a planta no corte; o contorno precisa entrar já na projeção vertical (`z·cosθ`).

### 2.5 Testes de referência

- `tests/helpers/varreduraFuro.ts:83-93` inclui `inclinada ±10` e `curva ±1 inclinada ±10`; `:155-209` (`avaliarCelula`) e `:191-200` exigem `removido = área × espessura`; hoje as inclinadas são `IGNORADA_COM_AVISO`.
- `tests/furo-contorno-curvo.wasm.test.ts:96-117` (`removidoIntegral`, independente do kernel); `:152-170` (fórmula `A·e·ρ/R`); `:188-204` (hachura); `:206-228` (3D); `:230-261` (retorno).
- `tests/furo-contorno-varredura-formas.wasm.test.ts` (contrato 3) e `...-tipos.wasm.test.ts` (contrato 2) afirmam “inclinada ignora com aviso”; `...-quant.wasm.test.ts:126` registra sem veredito; goldens `tests/golden/varredura-*.json` fixam o retângulo.

## 3. Direção recomendada

**Prisma perpendicular às faces, igual ao retângulo atual.** Eixo = normal da face: `(0, cosθ, −sinθ)` na reta; na curva, a normal do cone (radial + `z·tanθ`). O contorno é a forma real no plano da face `(x, v)`, com `v` ao longo da face; a projeção vertical é `z = sill + v·cosθ`.

Testes devem fixar: (a) forma `rect`/polígono retangular reproduz o retângulo atual (mesmo `w·h·e`, mesma abertura nas duas faces, deslocamento `e·sinθ` entre elas); (b) círculo 0,8 na inclinada reta remove 0,0702 m³ por camada de 0,14 m (não 0,0896); (c) a extrusão horizontal em `s` daria mesma área de face e volume, mas topo/base horizontais — não coincide com o retângulo e não é a solução.

## 4. TS ou Rust?

**Precisa de extensão pequena no Rust para o resultado exato.** O TS faz rota, contorno, `tiltMap`, vistas e quantitativos, mas não transforma a extrusão horizontal do cortador em oblíqua (`furo_contorno_prisma.rs:166-174` e `:205-222`). Um shear `z' = z − (s − s_ref)·sinθ` resolve; o `Manifold` já expõe `warp` (usado em `cortador_curvo`, `:217-221`).

Proposta de ABI (nova exportação, versão 1, espelhando `_curvo`):

```text
furo_prisma_furar_inclinado(15 args de furo_prisma_furar,
                            raio: f64, inclinacao: f64, s_ref: f64) -> u32
furo_prisma_inclinado_abi_versao() -> u32
```

`raio = 0` = reta; `raio = k·R` = curva (convenção de `_curvo`); `inclinacao` em radianos com sinal; `s_ref = (sHi + sLo)/2`. No cortador, **antes** de `mapa_curvo` no caso curvo: `p.z -= (p.y - s_ref)·sin(inclinacao)`. O TS passa o contorno já comprimido em `z` por `cosθ`; o Rust devolve o layout de malha/volume de hoje; o TS aplica `tiltMap` e converte o volume do pré-mapa para o mundo.

Se “não mudar Rust” for rígido: comprimir o contorno por `cosθ`, reutilizar `furo_prisma_furar[_curvo]` e aplicar `tiltMap`; volume e contorno de face ficam certos (os `cos` se cancelam), mas o reveal fica horizontal. É aproximação, não cumpre “rect = retângulo atual”. Cliente antigo continua retangular e com aviso: adicionar `ClienteFuroContorno.inclinada?: boolean` e só rotear para contorno quando `true`.

## 5. Volume removido esperado (por camada, para os testes)

`A = areaPerimetroDoContorno(forma).area` (área da forma na face); `e` = espessura; `ρ` = raio médio da camada no pré-mapa; `R` = raio do eixo; `k = sign(sag)`; `θ = tilt` com sinal; `z̄ = sill + cosθ·v̄` (`v̄` = centroide da forma na face; círculo: `h/2`).

- **Reta inclinada:** `V = A · e`.
- **Curva inclinada:** `V = A · e · [1 + (ρ − R)/(R·cosθ) + k·z̄·tanθ/R]`. Para camada centrada no eixo (`ρ = R`): `V = A · e · [1 + k·z̄·tanθ/R]`. Em `θ = 0` cai em `A·e·ρ/R`, a fórmula atual da curva.
- Literais (bloco `e = 0,14`, `R = 5`, `sill = 1,2`, círculo 0,8, `A = 0,501220578`): reta inclinada `V = 0,070170881`; curva +1 inclinada +10° (`z̄ = 1,593923`) `V = 0,074115`; retângulo 0,8 × 0,8 na mesma curva `0,094636` (confere com o medido 0,0946).
- Teste independente: estender `removidoIntegral` (`furo-contorno-curvo.wasm.test.ts:96-117`) com o jacobiano do `tiltMap` (`(ρ_mundo/ρ_pré)/cosθ`), tolerância 5e-4; a fórmula fechada compara a 5e-3 (cordas). `openingsArea` continua `A` (área real da face), não a projeção.

## 6. Passos (fichas pequenas)

1. **EV-INCL-1 — Rust oblíquo + rota + 3D/quantitativo na reta inclinada.** Arquivos: `crates/geom-wasm/src/furo_contorno_prisma.rs` (novo export/shear; testes em `furo_contorno_prisma_testes.rs`), `packages/geom/src/furoPrisma.ts` + `index.ts`, `furoContornoDespacho.ts` (`inclinada?`, `tilt`/`sRef`), `resolveContorno.ts` (`tilt` e flag de junção inclinada, não `semRegioes`), `furoContornoParede.ts` (contorno comprimido, `tiltMap` em `malhaParaMundo`, volume no mundo), `solids.ts`, `quantities.ts`, `wallTiltQuantities.ts`, `openingShapeIssues.ts`, `furoClienteReal.ts`. Teste novo `tests/furo-contorno-inclinado.wasm.test.ts` (círculo/meia-lua/arco em tilt ±10: volume literal, `furosContorno`, `openingsArea`, 3D, quantitativo, aviso só sem `inclinada`, polígono retangular × retângulo atual).
2. **EV-INCL-2 — Vistas, corte e DXF.** `section.ts` (vazios do contorno no caminho `tiltSectionMap`; `zTop`/`polygons` com projeção `cosθ`), `vaoContornoVistas.ts`/`openingShapeViews.ts`; `dxfSection.ts` só consome. Testes: `furo-contorno-varredura-vistas.wasm.test.ts` e `sectionVaosNasVistas.test.ts` (elevação com altura `h·cosθ`, corte perpendicular atravessa o vão, DXF com os anéis).
3. **EV-INCL-3 — Curva inclinada.** Mesmo export com `raio != 0` + shear antes de `mapa_curvo`; `furoPrisma.ts`, `furoContornoParede.ts` (raio + tilt), `quantities.ts`, `furoClienteReal.ts` (`curva && inclinada`). Testes: ampliar `furo-contorno-curvo.wasm.test.ts` com `tilt ±10` (integral com jacobiano e `V = 0,074115`); atualizar `varredura-quant`/`varredura-formas`.
4. **EV-INCL-4 (dívida) — Retornos, junções inclinadas e perfil de topo.** Manter retangular com aviso até tratar `tiltJoin`, topo/perfil e retorno oblíquo (`furo_contorno_retorno_ext.rs`); teste de fallback.

## 7. Riscos

- **Sinal/referência do shear:** `tilt` positivo = topo para a esquerda de `a→b`; medir de `sMid`, senão as faces ficam deslocadas do lado errado. Testar `tilt ±10` e `sag ±1`.
- **Guardas de rota:** `clusterInclinado` hoje é `semRegioes` (todo grupo com tilt); sem trocar por “tem junção inclinada de fato”, nenhuma inclinada isolada entra no contorno.
- **Quantitativos:** a correção de `quantities.ts:96-104` é do retângulo; com `fc` (faixas inteiras) não aplicar duas vezes. `openingsArea` é área de face (`A`), não projeção.
- **Vistas:** `section.ts:359-367` ignora `vaziosCorte` no caminho inclinado; sem tratar, o corte fica maciço. A elevação não pode comprimir duas vezes (`forma` da face × projeção `cosθ`).
- **Curva inclinada:** shear antes de `mapa_curvo`; a fórmula usa `z̄`, não `H/2`; cordas pedem 5e-3; camadas fora do eixo usam `(ρ−R)/(R·cosθ)`.
- **Escopo/perf:** junções inclinadas, topo/perfil, retornos e curva com perfil seguem retangulares; wasm antigo segue retangular (`inclinada`). Custo: uma chamada Rust por camada (memo/cache existentes); medir no app real.
- **Golden/testes existentes:** `furoContornoTroca.test.ts:149`, contratos 2/3 e os goldens `varredura-formas`, `varredura-quant` e `varredura-tipos` mudam quando a rota valer; atualizar só na implementação.

## 8. Correções e vistas (EV-INCL-1 a EV-INCL-2)

**Rampa do vão no piso (soleira 0).** O cortador é cisalhado com `z' = z − (s − s_ref)·sen θ·f`, `f = z/H` (H = altura comprimida
do contorno), e `s_ref` é o meio da PAREDE. Assim a base fica horizontal no piso e o topo é o plano perpendicular às faces, numa
geometria só (a mesma para todas as camadas, na 3D e nas vistas). O total da parede é `A·e` (exato); cada camada tem
`A·e_i·(1 − sen θ·(s_i − s_ref)/H)`, com `s_i` o meio da camada. Fora do piso (soleira > 0) o cisalhamento é uniforme e a
camada tem exatamente `A·e_i`. Um primeiro corte usava o meio da CAMADA como referência para dar `A·e_i` em cada camada; isso
deixava o topo do vão degrau de até `e_i·sen θ` entre camadas, e foi trocado pela referência da parede.

**Vistas.**
- Elevação na inclinada reta: o contorno comprimido em z por `cos θ` (`h·cos θ`), com a área `A·cos θ`.
- Elevação na curva: o contorno é projetado no arco (`x` = comprimento de eixo a partir do centro), e a elevação é a paralela à
  corda. Antes, o vão fora do eixo local virava retângulo.
- Corte na inclinada reta: o furo é o paralelogramo perpendicular às faces (área `e·h`), subtraído da faixa cortada e da face
  além do plano. O retângulo do vão (`rect`) saía deslocado; agora segue o furo.
- DXF: os anéis do corte e da elevação são os mesmos das vistas (`contorno.aneis`).

**Pendências.** A planta e o símbolo de planta (DXF) da inclinada reta seguem o retângulo (`plantaRetangular`); a curva
inclinada segue retangular (EV-INCL-3, com aviso). O golden da planta (DXF "polilinhas fechadas") tem DIVERGE nos vãos
redondos de todas as paredes, herdado da versão anterior.

**Curva inclinada: aresta longa do contorno (causa das ±1 % da meia-lua e dos trapézios).** O cortador do parede curva é
extrudado e depois levado ao mapa radial por vértice. Com o cisalhamento, uma aresta longa do contorno (fundo de 1,2 m do
meia-lua; lados do trapézio) vira uma face mal aproximada, e o volume do cortador passava a depender do sinal da inclinação
(+10°: +1,1 %; −10°: −1,1 % do pré-mapa; o retângulo e o círculo, com arestas curtas, não). Correção: o cortador de parede curva
inclinada quebra as arestas do contorno em pedaços de até 0,01 m (`densifica_aresta`, `ARESTA_MAX_INCL`). Verificado: o
pré-mapa do meia-lua fica em A·cosθ·e com erro de 2·10⁻⁷, nos dois sinais.

**Juiz independente (integral numérica).** Integra-se o removido da camada sobre a forma na face, com ρ' = R + k·z·tanθ + k·s/cosθ
e o jacobiano (ρ'/R)/cosθ, sem o kernel. Resultados (camada 0, e = 0,002 m, +10°): meia-lua: kernel 1,242827·10⁻³, integral
1,242556·10⁻³, fórmula fechada 1,243011·10⁻³ (A·e·(1 + (ρ−R)/(R·cosθ) + k·z̄·tanθ/R), z̄ = centroide em z do contorno
comprimido); trapézio (topo maior): 2,600108·10⁻³, 2,599820·10⁻³, 2,600494·10⁻³. Os três concordam em 4·10⁻⁴ (erro de grade da
integral). A fórmula com o centroide real está correta; o defeito era do kernel. Testes: `juiz independente` em
tests/furo-contorno-inclinado.wasm.test.ts (1·10⁻³). Os goldens de curva inclinada ±10° ficam com todas as células OK; os
valores das formas com arestas longas (empena, L, trapézios, meia-lua) mudam até 4·10⁻³ por camada, na direção da integral.
