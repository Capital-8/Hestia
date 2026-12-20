# Estrutura nativa e armadura paramétrica (Onda 4 — E1)

Estado: **existe** em `packages/model/src/armadura.ts` (exportado por `@hestia/model`). Tudo é aditivo: `SCHEMA_VERSION`
não muda e projetos antigos abrem sem migração. Não há solver nem detalhamento normativo completo: o modelo gera
barras parametrizadas com **geometria didática realista** — polilinhas 3D em coordenadas de mundo (metros, Z para
cima), com cobrimento pela **superfície** da barra, dobras arredondadas e ganchos — para quantitativos e visualização.
Exportação/desenho de armadura (IFC, PDF, DXF, pranchas) está **fora de escopo** desta onda.

## 1. Campos novos (opcionais)

| Onde | Campos |
|---|---|
| `WallType`, `FloorType`, `SlabType` | `estrutural?: boolean` (ausente = `false`), `armadura?: ArmaduraDef[]`, `recobrimentoMm?: number` |
| `ColumnType`, `BeamType`, `FootingType` | `armadura?: ArmaduraDef[]`, `recobrimentoMm?: number` |
| `Column`, `Beam`, `Footing` | `estrutural?: boolean` (instância) |
| `Footing` | `outline?: Vec2[]` — contorno livre em planta, relativo a `at` (+ excentricidade) **antes** de `rotation` |
| `FootingType` | `shape?: 'retangular'|'piramidal'|'blocoEstaca'`, `topWidth?`, `topLength?`, `baseHeight?`, `piles?: FootingPilePlacement[]`; catálogo padrão com 4 tipos pré-configurados (`ft_iso_100x100`, `ft_iso_150x150`, `ft_pir_150x150` piramidal topo 75×75 baseHeight 0 e `ft_bloco_80x80` bloco sob estaca com 1 estaca + gaiola) |
| `Project` | `pileTypes?: Record<Id, PileType>` — catálogo opcional de estacas reutilizáveis (padrões em memória via `pileTypeMap/findPileType`; `DEFAULT_PILE_TYPES` = `pt_conc_30`) |

- `recobrimentoMm` do TIPO (opcional, mm) é o recobrimento padrão usado quando a regra não define o seu. Ausente = 25 mm.
  A regra (`ArmaduraDef.recobrimentoMm`) sempre tem precedência.
- `footingPolygon(f, tipo)` usa `outline` quando presente e válido (`>= 3` pontos); senão continua o retângulo
  `width × length`. `footingOutlineIssue(outline)` valida pontos finitos, anel simples, área não nula e mínimo de 3
  pontos. A validação entra em `structuralIssues`/`validateProject` e nos comandos de plugin.
- Transformações: `transformFooting` mantém `outline` em coordenadas locais em translação/rotação e **reflete y** no
  espelho (mesma convenção de `eccentricityY`); cópias, espelhos e rotações via `transform` ficam consistentes.
- `collectStructuralModel` devolve `estrutural: boolean` em barras, placas e sapatas (paredes/lajes/pisos pelo tipo;
  pilares/vigas/sapatas pela instância).
- `pluginCommands`: `addWall`/`addFloor`/`addSlab`/`addColumn`/`addBeam`/`addFooting` e
  `upsertWallType`/`upsertFloorType`/`upsertSlabType`/`upsertColumnType`/`upsertBeamType`/`upsertFootingType` aceitam e
  validam `estrutural` (booleano), `armadura` e `outline` (JSON puro; tipos sob `<pluginId>:`). Os upserts preservam o
  objeto inteiro.

## 2. Schema de `ArmaduraDef`

```ts
type ArmaduraPapel =
  | 'longitudinal' | 'estribo' | 'malha' | 'borda' | 'abertura' | 'conector' | 'arranque' | 'pele'
  | 'estriboVertical' | 'diagonalX'; // bloco sob estaca (gaiola vertical XZ/YZ e estribo vertical diagonal pelo eixo, nas duas diagonais)
type ArmaduraDobraModo = 'auto' | 'ateFaceOposta' | 'fixo';
type ArmaduraDirecao = 'axial' | 'transversal' | 'vertical' | 'horizontal' | 'x' | 'y' | 'normal';
type ArmaduraFace =
  | 'A' | 'B' | 'C' | 'D' | 'ambas' | 'inferior' | 'superior' | 'faces'
  | 'cantos' | 'lateralA' | 'lateralB' | 'laterais';

interface ArmaduraZona { de?: number; ate?: number; espacamentoCm?: number; quantidade?: number }
interface ArmaduraDef {
  id?: string;
  papel: ArmaduraPapel;
  direcao?: ArmaduraDirecao;
  face?: ArmaduraFace;
  bitolaMm: number;          // 4..40 mm (diâmetro nominal)
  espacamentoCm?: number;    // 5..50 cm
  quantidade?: number;       // alternativa ao espaçamento (inteiro 1..1000)
  recobrimentoMm?: number;   // padrão 25 (10..100 mm); precedência sobre o do tipo
  material?: string;         // padrão 'CA-50'
  zonas?: ArmaduraZona[];    // trechos em m ao longo do elemento (máx. 20)
  observacao?: string;
  // Aditivos desta onda (opcionais, defaults por papel):
  gancho?: 0 | 90 | 135 | 180 | 'reta' | 'nenhum' | '0' | '90' | '135' | '180';
  ganchoInicio?: 0 | 90 | 135 | 180 | 'reta' | 'nenhum' | '0' | '90' | '135' | '180'; // extremidade inicial (pé/A)
  ganchoFim?: 0 | 90 | 135 | 180 | 'reta' | 'nenhum' | '0' | '90' | '135' | '180';    // extremidade final (topo/B)
  forma?: 'reta' | 'estribo' | 'fechado' | 'fechada' | 'aberto' | 'aberta' | 'u' | 'z' | 'l'
        | 'malha' | 'dobra' | 'gancho' | 'retangular' | 'circular' | 'espiral';
  camada?: number;           // inteiro 0..50 (0 = mais externa); ordena camadas (malhas, longitudinais, pele, vigas)
  folgaCamadaMm?: number;    // 0..200 mm (padrão 10): folga livre entre camadas empilhadas (pilar/viga)
  // Dobras/ganchos configuráveis por ponta (opcionais; ver §3.2):
  dobraInicioModo?: 'auto' | 'ateFaceOposta' | 'fixo';
  dobraFimModo?: 'auto' | 'ateFaceOposta' | 'fixo';
  dobraInicioMm?: number;          // trecho reto fixo (mm), 0..100000; só com modo 'fixo'
  dobraFimMm?: number;
  dobraInicioDiametros?: number;   // alternativa em múltiplos de Ø (0..1000); só com modo 'fixo'
  dobraFimDiametros?: number;
  // Arranque de sapata (opcionais; ver §3.6):
  arranqueNivelId?: string;       // nível de destino do topo do arranque (elevação do nível + deslocamento)
  arranqueDeslocamentoM?: number; // -1000..1000 m, padrão 0: somado à elevação de arranqueNivelId
  arranqueAlturaM?: number;       // 0..1000 m: altura fixa acima do topo da sapata (alternativa)
  arranqueIgualPilar?: boolean;   // arranque de sapata: uma barra por longitudinal do pilar, com mesma bitola/aço/cobrimento/posição
  estacaAlturaM?: number;         // longitudinal de estaca: altura do topo acima da base do bloco (0..1000 m)
}
```

Limites em `ARMADURA_LIMITS`: até 32 regras por tipo, bitola 4..40 mm, espaçamento 5..50 cm, recobrimento 10..100 mm,
até 20 zonas por regra, camada 0..50, folga entre camadas 0..200 mm, teto de 5000 barras geradas por elemento e
densidade do aço 7850 kg/m³. `arranqueNivelId` (texto não vazio, máx. 100), `arranqueDeslocamentoM` (-1000..1000 m),
`arranqueAlturaM` (0..1000 m) e `arranqueIgualPilar` (booleano) também são validados por `validarArmadura` e preservados
por `normalizarArmadura`.
`quantidade` tem precedência sobre `espacamentoCm` quando ambos existem; zonas sobrescrevem a regra-mãe no trecho
`de..ate` (m). `gancho`, `ganchoInicio`, `ganchoFim`, `forma` e `camada` são validados (valores/limites) e
retrocompatíveis: regras antigas continuam válidas. `forma` é uma dica didática do schema; os defaults de geometria
continuam vindo do `papel` (e de `gancho`/`camada`).

Semântica dos ganchos por extremidade: o ângulo efetivo no **início** é `ganchoInicio ?? gancho ?? padrãoDoPapel` e no
**fim** é `ganchoFim ?? gancho ?? padrãoDoPapel` (`0`/`'reta'`/`'nenhum'` explícitos = sem gancho). O início é o pé/base
em pilares, a extremidade A (primeiro ponto/`t0`) em vigas e o primeiro ponto do trecho em malhas; o fim é o topo,
a extremidade B e o último ponto. `gancho` legado continua aplicando o mesmo ângulo às duas pontas quando os campos
por extremidade não são informados. Cada gancho usa o raio de dobra mínimo da bitola/aço (`ARMADURA_DOBRAS`) e o
trecho reto por ângulo (90° → 10Ø, 135° → 5Ø, 180° → 10Ø), inclusive quando os ângulos diferem entre as pontas.

Dobras configuráveis por ponta (`dobraInicioModo`/`dobraFimModo`, aditivas):
- `auto` (ausente): trecho reto automático pela norma (90°=10Ø, 135°=5Ø, 180°=10Ø), exatamente como antes.
- `ateFaceOposta`: o trecho reto cresce até alcançar o alvo oposto, sempre dentro do concreto/cobrimento:
  - em **malhas** (laje/piso/sapata), a ponta para junto da **malha oposta** mais próxima do interior: eixo da ponta
    encosta na superfície da barra oposta (`z_alvo = z_eixo_oposto − (r_oposto + r_próprio)` para a face inferior subindo;
    simetricamente para a superior descendo). Se não existir malha na face oposta (ou, na sapata piramidal, fora do
    retângulo do topo), a ponta para na face de concreto oposta descontado cobrimento/raio; na piramidal usa a altura
    local do tronco no ponto da ponta;
  - em **longitudinais de pilar/viga**, o trecho reto vai até a face de concreto oposta (descontado cobrimento/raio),
    na direção da dobra (para 90°/135°; em 180° não há direção para a face oposta: avisa e usa o comprimento
    automático);
- `fixo`: usa exatamente `dobra*Mm` **ou** `dobra*Diametros` como trecho reto **depois da dobra** (o arco/raio continua
  sendo o da bitola/aço). Se não couber no concreto, o trecho é encurtado/ignorado com aviso, nunca sai do concreto.
Validação: modo inválido, valores negativos/fora de faixa, `fixo` sem valor ou com mm e ×Ø simultâneos, valores de
comprimento sem modo `fixo`, ou modo `fixo`/`ateFaceOposta` com gancho efetivo 0 são erros de `validarArmadura`.
Regras sem campos novos continuam idênticas; os campos são preservados por `normalizarArmadura`.

Término do longitudinal da estaca (`papel:'longitudinal'` em `PileType.armadura`): ausente `estacaAlturaM` = a barra
sobe da ponta da estaca até o **topo do bloco descontado o recobrimento/raio**; com `estacaAlturaM` (m), o topo da barra
fica em `z_base_do_bloco + estacaAlturaM` (altura acima da face inferior do bloco), limitado ao máximo do topo do bloco
menos recobrimento/raio — valor excedente é limitado com aviso. O campo é validado (0..1000 m) e editável no contexto de
estaca (diálogo do bloco), com campo máximo derivado da altura do bloco.

Defaults de gancho por papel (`gancho`/`ganchoInicio`/`ganchoFim` ausentes):

| Papel | Gancho padrão | Observação |
|---|---|---|
| `estribo` | 135° | dois ganchos no mesmo canto, abraçando o longitudinal de canto; em sapata, estribo perimetral fechado com laços horizontais distribuídos em Z e ganchos num canto convexo |
| `longitudinal` | reta (`0`) | gancho 90/135/180 aplicado nas duas extremidades se `gancho`; `ganchoInicio`/`ganchoFim` independentes |
| `conector` | 90° | dobra didática nas duas faces (suporta 90°; `0`/`reta` gera travessa reta) |
| `borda` (parede) | 90° | ganchos nas extremidades verticais, dobrando ao longo da parede |
| `borda` (sapata, legado) | 135° | mesmo estribo perimetral fechado de `papel:'estribo'` |
| `abertura` (parede) | 90° | ganchos afastando-se da abertura |
| `arranque` (sapata) | 90° | dobra de pé para fora, acima da malha inferior; `gancho: 0`/`reta` gera barra vertical reta |
| `malha` (parede) | reta (`0`) | `gancho`/`ganchoInicio`/`ganchoFim` opcionais (dobra ao longo da parede/vertical) |
| `malha` (laje/piso/sapata) | reta (`0`) | `gancho`/`ganchoInicio`/`ganchoFim` opcionais: face inferior dobra +Z (para cima), superior −Z (para baixo) |

## 3. Geometria: cobrimento pela superfície, dobras, ganchos e camadas

### 3.1 Cobrimento pela SUPERFÍCIE da barra

O recobrimento é sempre da face do concreto até a **superfície** da barra; o centro é deslocado pelo raio nominal
`Ø/2`. Se `cob` é o recobrimento da regra (m) e `Ø` a bitola (m):

- **Estribo**: centro = face + `cob` + `Øest/2` (distância do centro à face é `cob + Øest/2`).
- **Longitudinal dentro do estribo**: centro = face + `cob` + `Øest` + `Ølong/2`; nas extremidades verticais/axiais,
  centro = face + `cob` + `Ølong/2`.
- **Malhas de parede/laje/piso/sapata, bordas, conectores**: centro = face + `cob` + `Ø/2` na camada mais externa.
  Camadas mais internas são empilhadas a partir da superfície oposta da camada anterior:
  `centro = max(cob, fundoAnterior) + Ø/2` (com `fundoAnterior = centroAnterior + Øanterior/2`). Isso garante que
  camadas X/Y (ou vertical/horizontal) fiquem em planos distintos, separadas por bitola, sem atravessar nem sobrepor.
- Padrão do concreto: `recobrimentoMm` da regra; se ausente, `recobrimentoMm` do tipo; se ambos ausentes, 25 mm.

Convenções de face:

- **Pilar retangular**: `A` = face local `x = -largura/2`; `B` = `+largura/2`; `C` = `y = -profundidade/2`;
  `D` = `+profundidade/2`. `cantos` gera uma barra na diagonal dos 4 cantos arredondados (4 barras; `quantidade`
  diferente de 4 é ignorada com aviso). `ambas`/`faces`/ausente usa distribuição de **perímetro simétrica e uniforme**
  pelo contorno interno arredondado (locus do centro da barra): `1` no centro; `2` nos meios das faces A e B;
  `4` nas diagonais internas dos 4 cantos arredondados; demais contagens (3, 5, 6, …, 12, …) igualmente espaçadas
  por comprimento de arco a partir do meio da face D (`0, +hy`), com reflexão em x para qualquer contagem e em y
  para contagens pares (faces opostas com a mesma quantidade quando cabem). Em pilar circular a face é metadado e a
  distribuição é no círculo interno.
- **Viga**: `superior`/`inferior` para longitudinais (e `ambas`/`faces` = as duas fibras); para `papel: "pele"`,
  `lateralA` = lado `+lateral` (esquerdo de `a→b`), `lateralB` = lado `-lateral`, e `laterais`/`ambas`/`faces`/ausente =
  as duas laterais.
- **Parede**: `A` = lado esquerdo de `a→b` (`+lateral`), `B` = lado direito; `ambas`/`faces` = as duas.
- **Laje/piso/sapata**: `inferior`/`superior`; `ambas`/`faces` = as duas.

**Camadas explícitas**: `camada` (0 = mais externa, junto à face) ordena camadas na mesma face. Regras sem `camada`
ocupam a primeira camada livre na ordem em que aparecem; regras com a mesma `camada` dividem a mesma camada (a
validação de sobreposição entre regras continua valendo); numerações não contíguas são colapsadas para a ordem das
camadas presentes (sem “buraco” físico). O centro de cada camada é empilhado a partir da superfície
da camada anterior: `cobrimento + Øestribo + (soma das bitolas máximas das camadas anteriores) + folga × nº de
camadas anteriores + Øbarra/2`, com `folga = folgaCamadaMm/1000` (padrão 10 mm). Assim bitolas mistas mantêm a
superfície de cada camada tangente ao plano de cobrimento e não se sobrepõem. Em pilar, a camada desloca o contorno
inteiro para dentro em Δ: as meias dimensões caem para `Lx0 - Δ`/`Ly0 - Δ` e o raio de canto para `max(0, ρ - Δ)`
(quando Δ ≥ ρ o contorno erodido passa a ter cantos retos); regras presas a faces usam o trecho reto dessa seção
erodida (`Cx' = hx' - ρ'`, `Cy' = hy' - ρ'`) e `cantos` usa a diagonal do arco erodido.

**Raio de dobra vs. face reta (`ρ ≤ 0`)**: para o longitudinal, o raio disponível no canto é
`ρ = Rst - Øest/2 - Ølong/2`, onde `Rst = raioDobraCentroM(Øest)` é o raio de dobra do estribo. Quando `ρ ≤ 0` (a
barra é grande em relação ao raio de dobra, ex.: estribo Ø5 + longitudinal Ø20), a dobra **não invalida a regra**:
apenas os cantos ficam retos e a região útil é o retângulo `±Lx0, ±Ly0`; barras no meio/tramo reto das faces
continuam cabendo normalmente. Só é rejeitada a seção sem espaço para cobrimento + estribo + barra (`Lx0 ≤ 0` ou
`Ly0 ≤ 0`, ou raio interno `≤ 0` no pilar circular).

### 3.2 Dobras, raio mínimo e ganchos (didático, NBR 6118 simplificada)

O raio da **linha do eixo** da dobra é `(fatorPino + 1) × Ø / 2` (o pino/mandril tem diâmetro interno `fatorPino × Ø`,
então o diâmetro da linha do eixo é `(fatorPino + 1) × Ø`):

| Aço / bitola | Pino (diâmetro interno) | Raio da linha do eixo |
|---|---|---|
| CA-50, Ø ≤ 20 mm | 4Ø | 2,5Ø |
| CA-50, Ø > 20 mm | 5Ø | 3,0Ø |
| CA-60, Ø ≤ 20 mm | 5Ø | 3,0Ø |
| CA-60, Ø > 20 mm | 6Ø | 3,5Ø |
| Outros | 4Ø | 2,5Ø |

Trecho reto do gancho (múltiplos de Ø):

| Gancho | Trecho reto mínimo |
|---|---|
| 90° | 10Ø |
| 135° | 5Ø |
| 180° | 10Ø (documentado; adotada a opção conservadora) |

Cada arco é densificado em segmentos (4 para 90°, 6 para 135°, 8 para 180°), com 4–8 segmentos/pontos por arco.
O comprimento de corte desenvolvido é a soma dos trechos retos + arcos + trechos retos dos ganchos; a polilinha
gerada inclui os pontos dos arcos e das pontas retas. `comprimentoM` é o comprimento real do caminho (inclui
dobras/ganchos), `comprimentoCorteM` é o mesmo valor desenvolvido e `pesoKg = pesoAcoKgPorMetro(bitolaMm) × comprimentoCorteM`.

Exports úteis (aditivos): `ARMADURA_DOBRAS` (tabela de pinos, fatores de trecho reto e segmentos de arco),
`raioDobraCentroM(bitolaMm, material)`, `comprimentoRetoGanchoM(bitolaMm, anguloGraus)`.

Metadados aditivos em `ArmaduraBarra`:

```ts
interface ArmaduraGanchoAplicado {
  anguloGraus: 90 | 135 | 180;
  comprimentoRetoM: number; // trecho reto efetivamente aplicado
  raioDobraM: number;       // raio da linha do eixo
  inicioIndice?: number;
  fimIndice?: number;
}
interface ArmaduraBarra {
  id; papel; face?; bitolaMm; material; pontos: [x,y,z][]; comprimentoM; pesoKg;
  diametroM?: number;         // bitolaMm / 1000
  raioM?: number;             // bitolaMm / 2000
  comprimentoCorteM?: number; // = comprimentoM (caminho desenvolvido)
  ganchos?: ArmaduraGanchoAplicado[];
  camada?: number;            // camada adotada em malhas/vigas
  recobrimentoMm?: number;    // recobrimento da regra que gerou a barra (mm), aditivo
}
```

### 3.3 Pilar

- **Longitudinais** nas 4 faces (`A/B/C/D`), cantos (`cantos`), perímetro (`ambas`/`faces`/ausente) e camadas (`camada`):
  - face `A/B/C/D`: a `quantidade` vale para aquela face; as barras são distribuídas no trecho reto da face, entre os
    cantos arredondados do estribo, com recuo `Øbarra/2 + maior raio longitudinal + 2 mm` em cada ponta para deixar
    espaço aos cantos e às faces vizinhas (sem sobrepor). `quantidade = 1` fica no meio da face; `camada > 0` desloca
    a face para dentro pelo Δ de camadas e usa o retângulo erodido `(Lx0 - Δ, Ly0 - Δ, max(0, ρ - Δ))` (quando Δ
    passa de ρ, o canto fica reto e a face reta termina em `hx'`/`hy'`);
  - `cantos`: uma barra na diagonal interna do arco de cada um dos 4 cantos (`ρ = Rst - Øest/2 - Øbarra/2`, posição
    `centroDoArco + ρ/√2` sobre o contorno já recuado por Δ; se `ρ - Δ ≤ 0`, no canto reto `±hx', ±hy'`); `quantidade`
    diferente de 4 gera aviso e ainda produz 4;
  - `ambas`/`faces`/ausente: distribuição de perímetro simétrica e uniforme descrita em §3.1 (`1` centro, `2` meios de
    A/B, `4` cantos na diagonal do arco, demais contagens igualmente espaçadas por arco a partir do meio da face D);
    `camada` erode o contorno por Δ como acima;
  - em seção circular as barras ficam no círculo interno `r = largura/2 - cob - Øest - Δ - Ølong/2` (superfície
    externa em `largura/2 - cob - Øest`, cobrimento pela superfície), com `quantidade = 1` no centro;
  - `ρ ≤ 0` é permitido: a dobra do estribo só limita o canto arredondado; no trecho reto da face a barra cabe até
    `Lx0`/`Ly0`. Barras coincidentes são descartadas com aviso; quantidade acima da capacidade é limitada com aviso;
    `quantidade >= 4` (face `ambas`) gera pelo menos os 4 cantos quando a seção comporta. Regras longitudinais
    diferentes (inclusive faces ou camadas distintas) são conferidas entre si: barra que colidir com outra já
    posicionada é descartada com aviso, sem sobreposição. `gancho` 90/135/180 aplica gancho nas duas extremidades
    verticais virando para dentro da seção; default reta. `ganchoInicio` controla o pé (z menor) e `ganchoFim` o topo
    (z maior), com fallback `gancho` legado; cada ponta pode ter ângulo/trecho reto próprio e o metadado `ganchos`
    lista apenas os ganchos efetivamente aplicados (ordem início → fim). Os ganchos são encurtados/ignorados com aviso
    se não couberem no cobrimento/altura; se o trecho reto cheio não couber na direção radial, tenta a mesma dobra
    girada no plano da seção antes de encurtar (ex.: barra no meio da face curta).
- **Estribos**: retângulo de cantos arredondados (raio centerline `R`), centro em `cob + Øest/2`; laço aberto com dois
  ganchos de 135° no mesmo canto, com dois trechos retos paralelos inclinados para dentro (abraçando o longitudinal de
  canto), sem sobrepor os ramos principais; cantos arredondados densificados. Em pilar circular/estaca redonda, o estribo é um anel
  circular de centro em `cob + Øest/2` e raio de eixo `Rc = largura/2 - cob - Øest/2`, com todas as barras/ganchos
  dentro do concreto (`raio ≤ Rc`) e os longitudinais envolvidos (seu eixo fica em `largura/2 - cob - Øest - Ølong/2`).
  O fechamento mantém o **anel circular completo** (circunferência exata de raio `Rc`, sem curva de transição para
  dentro antes do gancho) e usa um **gancho em U com a mesma silhueta local do gancho do canto retangular** (girada
  para apontar para dentro): dois arcos de dobra de mesmo centro `C = (Rc − R, 0)` e raio `R` (ângulo configurado
  90/135/180°, padrão 135°), cuja silhueta contínua vai de `A−45°` a `45°−A` e duas pontas retas de comprimento próprio
  (`5Ø` no 135°). No 135° isso é o U clássico (semicírculo 90°→−90° + duas pernas paralelas separadas por `2·R = 5Ø`)
  com as **pontas afastadas**, sem se tocar nem cruzar. O ponto médio do arco do gancho é `T = (Rc, 0)`, interno-
  tangente ao anel; o caminho percorre a metade superior do U até `T`, dá a volta circular completa tocando `T` e
  continua pela metade inferior do U até a outra ponta — o anel permanece circular em todos os pontos (raio `Rc`) e o U
  só se curva a partir do cruzamento tangencial em `T`. A validação de testes compara a assinatura de distâncias da
  silhueta local única dos ganchos (arcos + pontas, sem contar pontos repetidos da sobreposição) do estribo circular e
  do estribo retangular para 90/135/180°, garantindo que o formato do U seja exatamente o mesmo, e verifica que o anel
  circular tem raio `Rc` constante. Com `anguloGraus = 0` o resultado é um anel fechado exato sem ganchos. Estações
  seguem `zonas`/`espacamentoCm` ao longo da altura, com margem de superfície `cob + Øest/2`. O canto do gancho
  alterna entre estações (TR/TL) no estribo retangular.

### 3.4 Viga

- **Longitudinais** dentro dos estribos: face inferior/superior, com `camada` explícita (0 = junto à face) ou
  automática (regras sem `camada` ocupam camadas livres; excesso de barras de uma regra que não cabe na largura é
  empilhado em camadas adicionais afastadas por `Ø + folgaCamadaMm`). O centro de cada camada fica a
  `cob + Øest + Δ + Øbarra/2` da face (Δ = camadas anteriores + folgas); a largura útil fecha nos cantos arredondados
  do estribo (`meiaLarguraVigaUtil`: reta em `largura/2 - cob - Øest - Øbarra` na parte central e limitada pelo arco
  `Cx + √(ρ² - (|z|-Cy)²)` perto dos cantos), então a camada externa recua e as internas ganham largura conforme
  sobem para o meio. Regras/camadas diferentes são conferidas entre si na seção (s,z), com descarte avisado de
  sobreposição. `gancho` 90/135/180 nas extremidades (dobra no plano vertical para dentro da seção) aplica gancho nas
  duas pontas; default reta. `ganchoInicio` vale para a extremidade A (primeiro ponto/`t0`) e `ganchoFim` para a
  extremidade B, com fallback em `gancho` legado; na face inferior os ganchos dobram para +Z e na superior para −Z,
  com raio/trecho próprio por ponta e metadado `ganchos` apenas dos ganchos aplicados. O caminho acompanha o eixo reto
  ou o arco (`sag`) existente, com margem de `cob + raio` nas pontas axiais.
- **Armadura de pele** (`papel: "pele"`): barras verticais nas laterais (`lateralA`/`lateralB`/`laterais`), dentro do
  estribo com centro a `cob + Øest + Δ + Øpele/2` da face lateral (suporta `camada`), distribuídas ao longo da altura
  por `quantidade` ou `espacamentoCm` (padrão 20 cm). O intervalo vertical é limitado pelo trecho reto do estribo e
  encolhe automaticamente (passo de 12%) até nenhuma estação colidir com os longitudinais/camadas existentes; se não
  houver vão livre, avisa e ignora aquela lateral. As barras correm no vão axial com margem `cob + raio`; `gancho` é
  aceito no schema mas a pele é gerada reta (aviso).
- **Estribos** verticais (perpendiculares ao eixo, acompanhando a tangente no arco), retângulo arredondado com dois
  ganchos de 135°; o canto do gancho alterna entre estações consecutivas (dois cantos superiores). Estações seguem
  `zonas`/espaçamento com margem `cob + Øest/2` nas pontas da viga.

### 3.5 Parede estrutural

- **Malhas** por face A/B em camadas: por padrão a malha vertical é a camada externa (face + `cob` + `Øv/2`) e a
  horizontal fica na camada interna seguinte (deslocada pela bitola da vertical), cada uma com seu próprio
  `cob + Ø/2`; `camada` explícita ordena as camadas (0 = mais externa). Espessura insuficiente para as camadas de uma
  face gera aviso e ignora a regra naquela face. Barras verticais/horizontais respeitam `cob + raio` nas extremidades
  (topo/base e pontas do comprimento). `gancho`/`ganchoInicio`/`ganchoFim` opcionais são suportados por ponta (dobra
  vertical nas barras horizontais e ao longo da parede nas verticais), encurtando/ignorando com aviso se não couber.
- **Conectores** atravessam a espessura entre as faces com U de duas dobras de 90° e trechos retos nas pontas
  (comprimento 10Ø) correndo ao longo da parede nas duas faces; a estação é recuada por `R + trecho reto` para caber.
  Se não houver comprimento para os ganchos, avisa e gera travessa reta. `gancho: 0/'reta'` gera travessa reta.
- **Bordas** (extremidades verticais nas faces A/B): barras verticais em `face + cob + Ø/2`, afastadas do encontro por
  `cob + raio`, com dois ganchos de 90° dobrando para dentro ao longo da parede (se não couber, barra reta).
- **Aberturas** hospedadas: barras verticais/horizontais contornando a abertura, afastadas da borda do vão por
  `cob + raio` (superfície da barra), com dois ganchos de 90° afastando-se da abertura; recorte/limites da parede
  continuam respeitados.

### 3.6 Laje / piso e sapata

- **Malha** global X/Y recortada analiticamente pelo contorno e furos existentes (`lineIntervals`/`clipLineMesh`), com
  margem de superfície `cob + raio` nas estações e nas pontas dos trechos (ou `max(cob, cobEst) + Øest + raio` quando
  há estribo perimetral em sapata — ver abaixo). Na face inferior, X é a camada externa e Y a interna (separadas por
  `Øx`); na face superior idem, medidas de cima para baixo (`z = topo − centerDepth`, centro da camada externa em
  `cob + raio`). `face:'superior'` gera só a malha superior e `ambas`/`faces` as duas; `camada` explícita ordena as
  camadas em cada face (0 = mais externa, junto à face). O planejador de camadas invalida (com aviso) camadas que não
  cabem na espessura ou que se cruzariam entre as faces. Em laje com `slope`, o Z de cada ponto segue a inclinação da
  face superior.
  - **Ganchos em malha de laje/piso/sapata**: `gancho`, `ganchoInicio` e `ganchoFim` são aplicados nas duas pontas de
    cada trecho (fallback `gancho` legado; `0`/`reta` = sem gancho), usando o raio de dobra mínimo e o trecho reto do
    ângulo. Na face `inferior` a ponta dobra para **+Z** (para cima, para dentro da espessura) e na face `superior`
    para **−Z** (para baixo). O eixo é retraído pelo raio de dobra em cada ponta para que arcos e trechos retos
    permaneçam dentro do trecho recortado; se a espessura útil ou o segmento não comportar, o trecho reto é encurtado
    e, se nem o arco couber, o gancho é ignorado com aviso. Todos os pontos (incluindo ganchos) ficam dentro do
    concreto: contorno/furos respeitados pelo recorte e Z limitado pelas faces com cobrimento pela superfície.
    Funciona para retângulo, contorno livre e furos; o metadado `ganchos` reflete os ganchos efetivamente aplicados.
- **Bordas de laje/piso** (`papel:'borda'`): segmentos por aresta do contorno/furos, deslocados perpendicularmente
  para dentro do concreto por `cob + raio` e aparados nas pontas; `face:'inferior'`/`'superior'` (ou `ambas`/`faces`)
  escolhe a face, com o centro em `cob + raio` da face. Em sapata, `borda` é legado do estribo perimetral descrito a
  seguir (não são mais segmentos soltos).
- **Estribo perimetral de sapata** (`papel:'estribo'`, e legado `papel:'borda'`): **laços horizontais em XY**
  (planos paralelos ao plano da sapata), cada um uma barra contínua fechada acompanhando o perímetro de
  `footingPolygon` (retângulo ou `outline` livre) deslocado para dentro com cobrimento pela superfície (centro em
  `cob + Øest/2` da borda em planta). Cantos convexos são arredondados com arcos de raio de dobra
  `R = raioDobraCentroM(Øest, material)`; cantos reflexos permanecem retos (aproximação robusta).
  - **Distribuição ao longo da altura/espessura (Z)**: a faixa útil é `lo = z0 + cob + Øest/2` (centro do laço junto
    à face inferior) a `hi = z1 − cob − Øest/2` (junto à face superior), com `thickness > 2 × (cob + Øest/2)` já
    validado. Quando a regra informa `quantidade` **ou** `espacamentoCm` (este com passo máximo padrão de 20 cm),
    as estações seguem `estacoesNaFaixa(lo, hi, regra, 20)`: `quantidade` exata e uniforme incluindo as pontas
    (`quantidade: 1` = um laço no meio da espessura; `3` = inferior, meio e superior), ou espaçamento máximo
    uniformizado incluindo as pontas (ex.: espessura 40 cm, `lo..hi = 0,342 m`, `espacamentoCm: 20` → 3 laços;
    `10` → 5 laços). Gera-se **um laço fechado por estação**, todos com o mesmo contorno XY deslocado, no `z` da
    estação. Nesse modo `face` não escolhe o Z (é ignorada na distribuição), mas permanece como metadado das barras
    (`regra.face ?? 'ambas'`).
  - **Compatibilidade legada sem distribuição**: se não houver `quantidade` nem `espacamentoCm`, vale `face` como
    antes: `face:'inferior'` → 1 laço em `lo`; `face:'superior'`/`'B'` → 1 laço em `hi`; `face:'ambas'`/`'faces'`
    ou ausente → 2 laços em `lo` e `hi` (se `hi ≈ lo`, não duplica). Cada barra mantém o metadado `face`
    (`inferior`/`superior`) como nos testes legados.
  - **Fechamento/ganchos num canto convexo (estilo pilar/viga)**: os dois ganchos ficam num **canto convexo** do
    contorno deslocado, não no meio do maior trecho reto, com a mesma geometria do estribo retangular de
    pilar/viga (`estriboRetangular2D`): duas dobras de raio `R` com o mesmo centro do arco do canto, abraçando o
    canto (os arcos de fechamento sobrepõem o arco do canto em `min(ângulo do canto, ângulo do gancho)`) e dois
    trechos retos inclinados para dentro do laço. O ângulo é configurável por `gancho` (0/90/135/180, usando as
    constantes de `ARMADURA_DOBRAS`; padrão 135°) e, opcionalmente, por `ganchoInicio`/`ganchoFim`; `gancho: 0`
    (ambos 0) gera um laço fechado sem gancho. No `outline` livre escolhe-se um canto convexo com espaço para o raio
    de dobra `R` e para os trechos retos (preferindo maior folga nas arestas); se o trecho reto não couber, ele é
    encurtado (`½, ¼, …`) e tenta-se outro canto convexo; se nenhum canto/gancho couber, avisa e cai para o laço
    fechado sem gancho. Todos os pontos (laços, arcos e trechos retos dos ganchos) ficam dentro do concreto com a
    margem do estribo (`cob + Øest/2`), inclusive nos cantos. O `papel` original é preservado no metadado
    (`estribo` ou `borda`), e o legado `borda` produz a mesma geometria de estribo perimetral.
- **Estribo por fora dos ganchos**: quando há estribo perimetral na sapata, ele é a armadura mais externa em planta
  (centro em `cobEst + Øest/2`). As malhas inferior/superior, seus ganchos e os arranques (posição e reserva de dobra
  do pé) ficam **por dentro** dele em planta, com margem/inset `max(cob, cobEst) + Øest + Øbarra/2` (análogo ao
  longitudinal dentro de estribo em pilar/viga), de modo que nenhum ponto de malha/gancho/arranque fique fora ou
  atravessando o estribo. Sem estribo perimetral, mantém-se a margem antiga `cob + Øbarra/2`.
- **Arranques de sapata**: por padrão (modo personalizado) as posições ficam no contorno interno do pilar
  (`cob + raio` das faces do pilar), com pé horizontal dobrado 90° para fora apoiado **acima** da malha inferior (centro em `zFoot = z0 + baseMalhaInferior + raio`, isto é,
  a superfície inferior da barra tangencia o topo da malha inferior; `baseMalhaInferior` é a profundidade máxima das
  camadas de malha `face` inferior/ambas, sem contar a malha superior; sem malha, `zFoot` fica em `cob + raio` do
  fundo). O pé é controlado por `ganchoInicio ?? gancho` (padrão 90°): `0`/`reta` gera barra vertical reta sem dobra, e
  qualquer ângulo não nulo aplica a dobra didática de 90° para fora; `ganchoFim` não altera o pé. A dobra de pé tem
  trecho reto 10Ø limitado pelo espaço livre até o contorno da sapata com a margem efetiva (incluindo o estribo
  perimetral, quando existir); se não couber ou se `zEnd` não passar de `zFoot`, avisa e gera barra vertical
  reta/ignora conforme o caso. O topo do arranque (`zEnd`) segue esta precedência:
  1. `arranqueNivelId` definido: procura o nível em `project.levels`; se existir,
     `zEnd = levelElevation(nível) + (arranqueDeslocamentoM ?? 0) - cobPilar - raio` (topo do concreto alvo =
     elevação do nível + deslocamento; extremidade com cobrimento/raio). Se o nível não existir, avisa e cai no modo
     legado (topo do pilar);
  2. senão, `arranqueAlturaM` definido: `zEnd = topoDaSapata + arranqueAlturaM - cobPilar - raio` (altura fixa acima do
     topo da sapata, extremidade com cobrimento/raio);
  3. senão, modo legado: `zEnd = topoDoPilar - cobPilar - raio` (via `columnElevationSpan`).
  Se `zEnd <= zFoot + 1e-6`, avisa e ignora a regra de arranque. Com dobra de pé, o trecho vertical sobe de `zFoot`
  até `zEnd` (a dobra de 90° só é aplicada se `zEnd > zFoot + R`), mantendo todos os pontos dentro do concreto.
- **Arranque igual ao pilar (`arranqueIgualPilar: true`)**: ignora bitola, quantidade, espaçamento, recobrimento e
  material próprios da regra de arranque e gera **uma barra de arranque para cada longitudinal vertical do pilar
  associado**, com a mesma bitola, aço, cobrimento e posição em planta (relativa ao centro/rotação do pilar). Funciona
  para pilar retangular/circular e com regras longitudinais mistas (faces, cantos, camadas, bitolas diferentes): cada
  barra gerada toma a bitola/aço/cobrimento da regra longitudinal do pilar que a originou (`ArmaduraBarra.recobrimentoMm`),
  e o pé/zEnd/gancho continuam obedecendo ao término e ao gancho da regra de arranque (usando o raio e o trecho reto da
  bitola efetiva de cada barra). Se o pilar não tiver longitudinal, avisa e ignora a regra; se alguma posição ficar fora
  do contorno da sapata com cobrimento, avisa e ignora (como no modo personalizado). O resumo/UI mostram "Igual ao pilar"
  e ocultam os campos inertes de bitola/distribuição/recobrimento/aço, mantendo término e gancho editáveis.

### 3.7 Sapata piramidal (tronco de pirâmide)

`FootingType.shape = 'piramidal'` usa `width`/`length` como base em `z0`, `thickness` como altura total e os opcionais
`topWidth`/`topLength` (largura/comprimento do topo; default metade da base) e `baseHeight` (altura do prisma reto
inferior antes do tronco; default 0, deve ser `< thickness`). `footingShapeDims` normaliza a geometria;
`footingSectionAtZ`/`footingPyramidLocalTopZ` dão a seção horizontal e a altura local do concreto. O volume em
`footingProperties` é `base×base×baseHeight + slantedHeight/3 × (A_base + A_topo + √(A_base×A_topo))`; a área em planta
continua a da base. Geometria 3D: prisma inferior (se `baseHeight > 0`) + tronco de pirâmide (4 faces inclinadas).
Armaduras:
- **Cobrimento perpendicular real nas faces inclinadas**: para um centro de barra a uma altura `z`, a seção útil é
  `|x| ≤ largura(z)/2 − margem·√(1+kx²)` e `|y| ≤ comprimento(z)/2 − margem·√(1+ky²)`, com
  `kx = (largura−topWidth)/(2·slopedHeight)`, `ky = (comprimento−topLength)/(2·slopedHeight)` (fator 1 no prisma reto);
  assim a distância perpendicular da superfície da barra à face inclinada é ≥ cobrimento. As distribuições de malha
  (`quantidade`/`espacamentoCm`) incluem sempre as duas extremidades (a primeira e a última barra ficam sobre as bordas
  da faixa útil).
- **Malha inferior** recortada na seção útil da base na altura da camada; **malha superior** recortada na interseção do
  retângulo do topo (`topWidth×topLength`, menos cobrimento/camadas) com a seção útil na altura da camada superior,
  com todas as camadas validadas pela espessura total.
- **Ganchos de malha** usam a espessura local e o limite lateral: `limitesZ(pt) = [z0 + cob + r, min(zMaxLateral(pt),
  z1 − cob − r)]`, onde `zMaxLateral` decorre da interseção do ponto com as faces laterais/inclinadas (inclinadas com
  fator de cobrimento perpendicular) e `z1` é o topo horizontal; `ateFaceOposta` para junto da malha superior apenas
  onde ela existe (dentro do retângulo do topo), senão na face inclinada local. Se a espessura local no canto/perímetro
  não comportar o gancho (caso típico com `baseHeight = 0` junto à borda), ele é encurtado/ignorado com aviso, sem
  nunca violar o cobrimento.
- **Estribo perimetral** (horizontal, `papel:'estribo'`/`borda`): em cada estação Z o contorno é o retângulo
  interpolado da seção horizontal em Z (e limitado ao prisma, se `baseHeight > 0`), deslocado para dentro pelo
  cobrimento perpendicular de cada eixo (`(cob+Ø/2)·√(1+kx²)` em X e `(cob+Ø/2)·√(1+ky²)` em Y), com o mesmo
  cantos/ganchos no canto convexo do retangular; a largura/comprimento do laço acompanham o tronco (menores em cima).
- **Arranque** continua ancorado no topo (`z1`), com os modos de término por nível+deslocamento/altura fixa/legado.
- Em `outline` livre o modelo continua tratando o contorno da base; sapata piramidal é pensada para base retangular.

### 3.8 Bloco sob estaca: gaiola de estribos e estacas

`FootingType.shape = 'blocoEstaca'` mantém `width×length×thickness` como o bloco retangular (altura = profundidade do
bloco) e adiciona:
- **`piles?: FootingPilePlacement[]`** — cada estaca com `{ id?, pileTypeId, x, y, penetracaoM, trechoAbaixoM }`:
  `x`/`y` relativos ao centro do bloco (antes de excentricidade/rotação, transformados por `footingPileWorld`), `penetracaoM`
  é o trecho dentro do bloco e `trechoAbaixoM` é o trecho abaixo da face inferior do bloco. O topo da estaca fica em
  `z0 + penetracaoM` e a ponta em `z0 − trechoAbaixoM` (a estaca é cilindro de raio `radiusM`; penetração entre 0 e
  `thickness`; trecho abaixo > 0). No 3D o bloco é extrudado e cada estaca vira cilindro sólido abaixo da base.
- **`PileType` reutilizável** (`Project.pileTypes`, padrões em `DEFAULT_PILE_TYPES`/`findPileType`): `radiusM`,
  `materialId`, `cost?`, `secaoArmadura?: 'circular'|'quadrada'` e `armadura?: ArmaduraDef[]`. A armadura da estaca usa
  o mesmo schema de pilar (papéis `longitudinal` e `estribo`); o fuste é sempre circular, mas a gaiola pode ser:
  - **circular**: longitudinais distribuídos no círculo interno (quantidade ou espaçamento; mínimo 6 se omitido) e
    estribo circular (`estriboCircular2D`) com fechamento em gancho em U igual ao do estribo retangular;
  - **quadrada**: 4 barras nos cantos de um quadrado inscrito no fuste circular + estribo quadrado arredondado
    (`estriboRetangular2D`); dimensões calculadas com cobrimento/cobrimento do estribo para caber no círculo.
  Longitudinais da estaca sobem da ponta (`z0 − trechoAbaixoM + cob + r`) até o topo do bloco menos cobrimento/raio
  (padrão) ou até a altura personalizada `estacaAlturaM` acima da face inferior do bloco, limitada ao topo do bloco
  menos recobrimento/raio (aviso se exceder), com ganchos `ganchoInicio`/`ganchoFim` opcionais (dobras fixa/até face
  oposta suportadas);
  os estribos da estaca são distribuídos no trecho abaixo do bloco (`z0 − trechoAbaixoM + cob + r` até
  `z0 − cob − r`) por `quantidade`/`espacamentoCm` (padrão 20 cm). `zonas` não são aplicadas na estaca.
  Um bloco sem regras próprias ainda gera a armadura das estacas se os tipos de estaca tiverem regras (o wrapper
  valida as regras das estacas e injeta no resumo/coleta; o coletor 3D/2D considera o elemento quando há armadura no
  bloco **ou** nas estacas).
- **Gaiola do bloco** (papéis novos, válidos só em `blocoEstaca`; avisam/ignoram em retangular/piramidal):
  - `papel:'estribo'` (horizontal; na UI “Estribo horizontal”): laços fechados em XY distribuídos na altura por
    `quantidade`/`espacamentoCm`, ganchos no canto convexo (mesma geometria do estribo perimetral de sapata).
  - `papel:'estriboVertical'` (em pé, estilo estribo de viga): `direcao:'x'` = laço retangular fechado no plano **XZ**
    (largura do bloco × altura útil), distribuído ao longo de Y; `direcao:'y'` = laço no plano **YZ**, distribuído ao
    longo de X; com as duas direções (ou duas regras) os laços se cruzam formando a gaiola. Cada laço é contínuo, com
    cantos arredondados e ganchos 135° (ou 0/90/135/180) num canto, usando `estacoesNaFaixa` no eixo perpendicular
    (default 20 cm). Regras de `estriboVertical` são empilhadas por camada explícita/automática (`camada`/`folgaCamadaMm`),
    recuando o laço interno para não coincidir no cruzamento dos laços XZ/YZ.
  - `papel:'diagonalX'` (exibido como **Diagonal**): é um **estribo vertical fechado** (mesma construção de
    `estriboVertical` — retângulo de cantos arredondados com ganchos 90/135/180° ou `0` fechado, trecho reto/raio de
    dobra pela bitola/aço), mas em plano vertical que **atravessa o eixo do bloco na direção da diagonal em planta**.
    `direcao` escolhe a orientação: `'diagonalA'` = canto `(-X,-Y) ↔ (+X,+Y)`, `'diagonalB'` = canto `(-X,+Y) ↔
    (+X,-Y)` e `'diagonalAmbas'` (ou ausente = padrão) gera **as duas direções**, formando o X em planta com dois
    estribos passando pelo eixo; cada direção tem ramos verticais em extremidades opostas (junto aos cantos, recuados
    por `cob+Ø/2`) e ramos superior/inferior ao longo da diagonal. Sem `quantidade`/`espacamentoCm`, gera um laço
    central por direção; com `quantidade`/`espacamentoCm`, distribui laços verticais paralelos na perpendicular de cada
    diagonal (faixa útil ~85% do apoio da seção interna, recortando cada laço pelo retângulo interno do bloco).
    `gancho`/`ganchoInicio`/`ganchoFim` definem o ângulo dos dois ganchos no canto (padrão 135°; `0` fecha o laço).
    Regras separadas com `direcao:'diagonalA'` e `direcao:'diagonalB'` permitem bitola/quantidade/ganchos próprios por
    direção. A direção `'diagonalAmbas'` com quantidade N gera N laços em cada diagonal.
  - As margens de malhas/arranques no bloco seguem a regra do estribo perimetral quando `papel:'estribo'` existir.
- **Validação**: `footingTypeError` (UI) e comandos/plugin recusam geometria piramidal inválida e estacas com raio ≤ 0,
  penetração fora de `[0, thickness]`, trecho abaixo ≤ 0, centro fora do bloco (`|x|+raio > width/2` ou
  `|y|+raio > length/2`) ou estacas sobrepostas (`distância < r1+r2`). `deletePileType` é bloqueado quando o tipo está
  em uso por qualquer bloco; os padrões não podem ser excluídos (duplique para personalizar).
- **Preview/UI**: o diálogo do tipo de sapata permite escolher o Modelo, editar a geometria piramidal, escolher/criar/
  duplicar/excluir tipos de estaca (raio, material, seção da armadura circular/quadrada, armadura pelo próprio editor
  interativo) e posicionar as estacas com presets de 1–6 unidades ou coordenadas/penetração/trecho abaixo manuais. Na
  prévia e no 3D o fuste da estaca **entra no bloco** pela penetração (`z0 + penetracaoM`) e as barras longitudinais
  da estaca aparecem dentro do bloco até o término configurado (topo do bloco menos cobrimento ou altura personalizada).

## 4. Exemplos de regras por elemento

Pilar (`ColumnType.armadura`):

```json
[
  { "papel": "longitudinal", "bitolaMm": 12.5, "quantidade": 8, "ganchoInicio": 135, "ganchoFim": 90 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20,
    "zonas": [{ "de": 0, "ate": 1, "espacamentoCm": 10 }, { "de": 1, "ate": 3 }] }
]
```

No pilar longitudinal, `ganchoInicio` vale para o pé/base (z menor) e `ganchoFim` para o topo (z maior); ambos viram
para dentro da seção. `gancho` legado continua aplicando o mesmo ângulo às duas pontas.

Viga (`BeamType.armadura`):

```json
[
  { "papel": "longitudinal", "face": "inferior", "bitolaMm": 16, "quantidade": 4, "ganchoInicio": 135, "ganchoFim": 90 },
  { "papel": "longitudinal", "face": "superior", "bitolaMm": 12.5, "quantidade": 3 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20 }
]
```

Na viga longitudinal, `ganchoInicio` corresponde à extremidade A (primeiro ponto/`t0`) e `ganchoFim` à extremidade B;
os ganchos dobram no plano vertical para dentro da seção (face inferior para cima, face superior para baixo).

Parede estrutural (`WallType` com `estrutural: true`; `recobrimentoMm` opcional no tipo):

```json
[
  { "papel": "malha", "direcao": "vertical", "face": "A", "bitolaMm": 8, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "vertical", "face": "B", "bitolaMm": 8, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "horizontal", "face": "ambas", "bitolaMm": 8, "espacamentoCm": 20 },
  { "papel": "conector", "direcao": "normal", "bitolaMm": 6, "quantidade": 4 },
  { "papel": "borda", "bitolaMm": 10 },
  { "papel": "abertura", "face": "ambas", "bitolaMm": 10, "quantidade": 1 }
]
```

Laje/piso (`SlabType`/`FloorType` com `estrutural: true`):

```json
[
  { "papel": "malha", "direcao": "x", "face": "inferior", "bitolaMm": 8, "espacamentoCm": 20, "ganchoInicio": 90, "ganchoFim": 90 },
  { "papel": "malha", "direcao": "y", "face": "inferior", "bitolaMm": 8, "espacamentoCm": 20, "ganchoInicio": 90, "ganchoFim": 135 },
  { "papel": "malha", "direcao": "x", "face": "superior", "bitolaMm": 8, "espacamentoCm": 20, "gancho": 90 },
  { "papel": "malha", "direcao": "y", "face": "superior", "bitolaMm": 8, "espacamentoCm": 20, "gancho": 0 }
]
```

Em laje/piso, o gancho da malha na face inferior sobe (+Z) e na face superior desce (−Z); `gancho: 0` ou
`ganchoInicio`/`ganchoFim: 0` deixam a ponta reta. O mesmo vale para malha de sapata e de parede (com dobra no plano
da parede).

Sapata (`FootingType.armadura`; `Footing.columnId` habilita o arranque e `Footing.outline` substitui o retângulo):

```json
[
  { "papel": "malha", "direcao": "x", "face": "inferior", "bitolaMm": 10, "espacamentoCm": 20, "ganchoInicio": 90, "ganchoFim": 90 },
  { "papel": "malha", "direcao": "y", "face": "inferior", "bitolaMm": 10, "espacamentoCm": 20, "gancho": 90 },
  { "papel": "malha", "direcao": "x", "face": "superior", "bitolaMm": 10, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "y", "face": "superior", "bitolaMm": 10, "espacamentoCm": 20 },
  { "papel": "estribo", "face": "ambas", "bitolaMm": 8, "gancho": 135 },
  { "papel": "arranque", "bitolaMm": 10, "quantidade": 4, "arranqueNivelId": "lv_0", "arranqueDeslocamentoM": 1.2 }
]
```

Para distribuir vários estribos perimetrais horizontais ao longo da espessura da sapata, informe `quantidade` ou
`espacamentoCm` (a `face` deixa de escolher o Z e vira metadado):

```json
[
  { "papel": "estribo", "bitolaMm": 8, "quantidade": 3, "gancho": 135 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20, "face": "ambas", "gancho": 90 }
]
```

No primeiro exemplo (sapata de 40 cm), `quantidade: 3` gera 3 laços horizontais em `lo`, meio e `hi`; no segundo,
`espacamentoCm: 20` uniformiza as estações entre `lo` e `hi` respeitando no máximo 20 cm (3 laços em 40 cm de
espessura). Sem `quantidade`/`espacamentoCm` vale o legado: `face:'inferior'` → 1 laço inferior, `'superior'` → 1
superior, `'ambas'`/ausente → 2 laços (inferior e superior). O `papel:'borda'` legado gera o mesmo estribo
perimetral (preservando o `papel` no metadado). `gancho` controla os dois ganchos de fechamento num canto convexo
(padrão 135°, estilo pilar/viga; `0` = laço fechado sem gancho; aceita ainda 90°/180°; `ganchoInicio`/`ganchoFim`
permitem ângulos distintos por ponta). Quando há estribo perimetral, as malhas, seus ganchos e os arranques recuam
`max(cob, cobEst) + Øest + Øbarra/2` da borda, ficando por dentro do estribo; sem estribo vale a margem antiga
`cob + Øbarra/2`.

No arranque, `arranqueNivelId` + `arranqueDeslocamentoM` levam o topo da barra até a elevação do nível (mais o
deslocamento) menos cobrimento/raio; alternativamente `arranqueAlturaM` fixa o topo a uma altura acima do topo da
sapata. Sem esses campos vale o topo do pilar associado (`columnId`). O pé dobrado de 90° é controlado por
`ganchoInicio ?? gancho` (padrão 90°); `0`/`reta` gera barra vertical reta e o pé continua apoiado acima da malha
inferior.

Exemplo de dobras configuráveis em malha de sapata (inferior sobe até a malha superior; superior desce com trecho fixo):

```json
[
  { "papel": "malha", "direcao": "x", "face": "inferior", "bitolaMm": 10, "espacamentoCm": 15,
    "ganchoInicio": 90, "dobraInicioModo": "ateFaceOposta", "ganchoFim": 90, "dobraFimModo": "ateFaceOposta" },
  { "papel": "malha", "direcao": "x", "face": "superior", "bitolaMm": 8, "espacamentoCm": 15,
    "ganchoInicio": 90, "dobraInicioModo": "fixo", "dobraInicioMm": 100 }
]
```

Exemplo de bloco sob estaca com gaiola de estribos (horizontal, verticais XZ/YZ e diagonais em X) e uma estaca de
armadura quadrada:

```json
{
  "FootingType": {
    "shape": "blocoEstaca", "width": 1.2, "length": 1.2, "thickness": 0.6,
    "piles": [{ "pileTypeId": "pt_quadrado", "x": 0, "y": 0, "penetracaoM": 0.08, "trechoAbaixoM": 4 }],
    "armadura": [
      { "papel": "estribo", "bitolaMm": 8, "quantidade": 2, "gancho": 135 },
      { "papel": "estriboVertical", "direcao": "x", "bitolaMm": 8, "quantidade": 2, "gancho": 135 },
      { "papel": "estriboVertical", "direcao": "y", "bitolaMm": 8, "quantidade": 2, "gancho": 135 },
      { "papel": "diagonalX", "direcao": "diagonalAmbas", "bitolaMm": 8, "quantidade": 1, "gancho": 135 }
    ]
  },
  "PileType": {
    "id": "pt_quadrado", "name": "Estaca quadrada", "radiusM": 0.15, "materialId": "mat_concreto",
    "secaoArmadura": "quadrada",
    "armadura": [
      { "papel": "longitudinal", "bitolaMm": 12.5, "quantidade": 4, "ganchoFim": 90 },
      { "papel": "estribo", "bitolaMm": 5, "espacamentoCm": 20 }
    ]
  }
}
```

## 5. API exportada (`@hestia/model` — `armadura.ts`)

```ts
const ARMADURA_LIMITS: { maxRegras: 32; maxZonas: 20; bitolaMinMm: 4; bitolaMaxMm: 40;
  espacamentoMinCm: 5; espacamentoMaxCm: 50; recobrimentoMinMm: 10; recobrimentoMaxMm: 100;
  quantidadeMax: 1000; camadaMax: 50; maxBarrasPorRegra: 5000; densidadeAcoKgM3: 7850;
  dobraFixaMinMm: 0; dobraFixaMaxMm: 100000; dobraFixaMaxDiametros: 1000 };
// Novos exports úteis: ARMADURA_DOBRA_MODOS, footingShapeDims, footingSectionAtZ, footingPyramidLocalTopZ,
// footingPileWorld, footingCenteredRectWorld, pileTypeMap, findPileType, DEFAULT_PILE_TYPES.
const ARMADURA_PADROES: { recobrimentoMm: 25; material: 'CA-50'; ganchoEstriboGraus: 135; ganchoBordaGraus: 90 };
const ARMADURA_DOBRAS: { pinos: {...}; fatorReto: Record<number, number>; segmentosArco: Record<number, number> };

validarArmadura(lista: unknown, contexto?: string): string[];          // issues legíveis; vazio = válido
normalizarArmadura(lista: unknown, contexto?: string): ArmaduraDef[];  // aplica padrões; lança Error legível
pesoAcoKgPorMetro(bitolaMm: number): number;                           // πd²/4 × 7850 / 1e6
raioDobraCentroM(bitolaMm: number, material?: string): number;        // raio da linha do eixo (m)
comprimentoRetoGanchoM(bitolaMm: number, anguloGraus: number): number; // trecho reto do gancho (m)
comprimentoPolilinha3D(pontos: [number, number, number][]): number;
somarMetrosAco(barras: ArmaduraBarra[]): number;
somarPesoAco(barras: ArmaduraBarra[]): number;
acumularResumoArmadura(barras: ArmaduraBarra[]): ArmaduraResumo;

gerarArmaduraEstrutural(
  project: Project,
  element: Element | null | undefined,
  tipo?: ArmaduraTipo | null,
  opts?: { prefixoId?: string },
): ArmaduraGerada; // { barras: ArmaduraBarra[]; resumo: ArmaduraResumo; avisos: string[] }

resumoArmaduraProjeto(project: Project): ArmaduraResumo; // agrega elementos com regras; ignora os demais
```

`ArmaduraResumo` = `{ pesoTotalKg, porBitola: Record<string, { metros, pesoKg }>, porPapel: Record<string, { metros, pesoKg }> }`.
Ausência de tipo/regras (ou de `estrutural: true` em parede/laje/piso) e regras inválidas **nunca lançam**: devolvem
barras vazias, resumo zerado e avisos legíveis.

## 6. Validações e avisos de geração

- `validarArmadura` valida `gancho`, `ganchoInicio` e `ganchoFim` (0/90/135/180 ou textos `reta`/`nenhum`/números
  com `°`), `forma` (conjunto didático), `camada` (inteiro 0..50), `folgaCamadaMm` (0..200 mm), os campos de arranque
  (`arranqueNivelId` texto não vazio até 100 caracteres; `arranqueDeslocamentoM` -1000..1000 m; `arranqueAlturaM`
  0..1000 m) e as dobras (`dobraInicioModo`/`dobraFimModo`, `dobra*Mm` 0..100000, `dobra*Diametros` 0..1000; regras de
  combinação/gancho>0 descritas em §3.2), além dos campos e limites já existentes; `normalizarArmadura` preserva esses
  campos opcionais. Papéis `estriboVertical` e `diagonalX` são aceitos e gerados apenas em `shape:'blocoEstaca'` (nos
  demais modelos geram aviso e são ignorados). As regras das estacas são validadas com contexto próprio antes de gerar.
- Avisos em `gerarArmaduraEstrutural` (nunca lança): seção/espessura insuficiente para cobrimento + estribo +
  longitudinais/estribo (ex.: seção retangular `<= 2×cob + 2×Øest + 2×Ølong`, ou pilar circular sem raio interno
  positivo), estribo/longitudinal ignorado — **não** há mais rejeição global por `ρ ≤ 0` no longitudinal: a dobra só
  limita os cantos e a face reta continua disponível; quantidade acima da capacidade sem sobreposição (limitada; barras
  coincidentes descartadas, inclusive entre regras diferentes/faces/camadas no pilar e entre camadas/pele na viga);
  camada que não cabe na seção; falta de espaço para pele entre os longitudinais; `cantos` com quantidade diferente de
  4; gancho/dobra que não cabe no concreto (girado no plano quando possível, encurtado ou barra reta, incluindo
  ganchos por extremidade diferentes e extremidade reta quando um lado não cabe); gancho de malha de
  laje/piso/sapata/parede encurtado ou ignorado por espessura/segmento insuficiente; camada de malha que não cabe na
  espessura ou se cruza entre faces; contorno pequeno demais para a malha; comprimento insuficiente para
  estribo/conector/guia; estribo perimetral de sapata que não pôde ser gerado no contorno ou cujos ganchos não
  couberam em nenhum canto convexo (tenta encurtar os trechos retos e outro canto; se nenhum servir, avisa e cai
  para laço fechado sem gancho); sapata sem pilar/coluna fora do contorno; arranque com nível
  inexistente (avisa e usa o topo do pilar), destino `zEnd <= zFoot` (avisa e ignora a regra) ou pé sem espaço (barra
  reta); abertura sem vãos; `zonas` ignoradas em malha de laje/piso/sapata; papel não suportado no elemento (outros
  papéis não suportados). Em todos os casos as barras efetivamente geradas permanecem dentro do concreto com
  cobrimento pela superfície.

## 7. Limitações (didático, não normativo)

- Não substitui projeto/detalhamento normativo: não verifica taxa mínima/máxima de armadura, ELU/ELS, ancoragem,
  emendas/traspasse, comprimento de ancoragem por aderência, classes de agressividade, flambagem ou espaçamento mínimo
  normativo entre barras por agregado. As tabelas de dobra/gancho são didáticas (NBR 6118 simplificada) e configuráveis
  no código por `ARMADURA_DOBRAS`.
- Barras são linhas/polilinhas no eixo com raio nominal em metadados (`raioM`/`diametroM`), não malhas 3D de seção.
- Pilar: `rect` e `round` têm geometria própria; `i-section` é aproximada pelo retângulo externo (`width × depth`).
  Faces `A/B/C/D` cobrem as quatro faces do retângulo; `cantos` é uma família própria de 4 barras; `ambas`/`faces`/
  ausente distribui pelo perímetro interno arredondado de forma simétrica e uniforme (igual espaçamento de arco a
  partir do meio da face D; `4` nos cantos, `2` nos meios de A/B, `1` no centro). Em pilar `round` a face é só
  metadado; o estribo é circular com fechamento em gancho em U igual ao do estribo retangular (pontas retas paralelas e afastadas, sem se tocar).
  `ρ = Rst - Øest/2 - Ølong/2` pode ser `≤ 0`: nesse caso o contorno útil é um retângulo de cantos retos (só os cantos
  perdem o arco; as faces retas continuam disponíveis). Camadas além da primeira reduzem `hx`/`hy` por Δ e o raio de
  canto para `max(0, ρ - Δ)`.
- Viga: seções `t-section`/`i-section` usam largura/altura externas sem detalhamento de mesa/alma; vigas curvas usam
  o arco (`sag`) por amostragem; ganchos de extremidade em viga curva são aproximados no plano tangente/vertical.
  Camadas explícitas com numeração não contígua são colapsadas para a ordem das camadas presentes (sem “buraco”
  físico); regras diferentes na mesma camada explícita podem disputar a mesma faixa e ser descartadas com aviso de
  sobreposição. A pele é reta (gancho ignorado com aviso) e só existe em viga (não em pilar). A face `ambas`/`faces`
  do longitudinal aplica a quantidade informada em cada fibra (inferior e superior).
- Parede: `tilt`/perfil superior não deslocam as barras; em parede curva os ganchos de borda/abertura são aproximados
  no plano local e a validação de limites de `t` em arco é simplificada. Conectores usam dobra didática de 90°.
- Laje/piso/sapata: malha global X/Y (sem malha girada); recorte em furos e bordas inclinadas é aproximado pelo
  recorte por eixo (o afastamento perpendicular exato não é calculado em arestas diagonais). Os ganchos de malha
  ficam no plano vertical contendo a barra e são validados pelos limites de Z/cobrimento no XY de cada ponto; em
  laje com `slope` a inclinação entra pela cota local da face. O estribo perimetral de sapata usa offset por
  interseção das arestas deslocadas e arcos nos cantos convexos, com laços horizontais em XY distribuídos em Z por
  `quantidade`/`espacamentoCm` (ou legado por `face`) e ganchos de fechamento num canto convexo com a mesma geometria
  didática do estribo retangular de pilar/viga; em contornos muito estreitos, côncavos agudos ou com cantos reflexos
  próximos, o offset pode ser rejeitado com aviso ou o gancho pode não caber em nenhum canto convexo (cai para laço
  fechado sem gancho, com aviso) — regularidade geométrica didática. O legado `borda` em sapata é um estribo
  perimetral fechado com ganchos (não mais segmentos soltos por aresta).
- `arranque` só é gerado com `columnId` apontando para um pilar existente; a dobra de pé é sempre de 90° didática para
  fora quando `ganchoInicio ?? gancho` é não nulo (limitada pelo contorno da sapata e pela margem do estribo
  perimetral) e o trecho vertical vai até `zEnd` menos cobrimento/raio, onde `zEnd` vem de `arranqueNivelId` +
  `arranqueDeslocamentoM` (precedência), senão de `arranqueAlturaM` acima do topo da sapata, senão do topo do pilar
  (legado). Nível inexistente avisa e cai no legado; `zEnd <= zFoot` avisa e ignora a regra; `ganchoInicio: 0`
  sobrescreve `gancho` e gera barra reta; `ganchoFim` não é usado no arranque. O pé continua apoiado acima da malha
  inferior (as malhas superior/borda não alteram essa base).
- `zonas` valem para estribos (pilar/viga) e malhas de parede; em laje/piso/sapata são ignoradas com aviso.
- Exportação/desenhos de armadura (IFC/PDF/DXF/pranchas) não fazem parte desta geração.

- Bloco sob estaca: a armadura das estacas (longitudinal/estribos) é didática como a de pilar; a gaiola do bloco não
  simula colisão barra–barra com a armadura das estacas nem exige taxa mínima/ancoragem normativa; `zonas` não são
  aplicadas nas estacas; o bloco considera apenas penetração geométrica e a ancoragem padrão do longitudinal até o topo
  do bloco.
- Sapata piramidal: `outline` livre continua sendo a base retangular da sapata piramidal (não há tronco poligonal
  arbitrário); ganchos de malha em pontos de espessura local insuficiente são encurtados/ignorados com aviso. O
  cobrimento perpendicular é aplicado às faces inclinadas e aos ganchos; malhas muito próximas das bordas inclinadas
  podem encurtar/ignorar o gancho em vez de sair do concreto.
- Estaca/bloco: `diagonalX` (Diagonal) é um estribo vertical fechado em plano diagonal através do eixo do bloco, com
  duas direções configuráveis (`diagonalA`, `diagonalB` ou `diagonalAmbas`/ausente = ambas, um laço central por direção
  por padrão; `quantidade`/`espacamentoCm` geram laços paralelos na perpendicular de cada diagonal); o longitudinal da
  estaca pode terminar no topo do bloco menos recobrimento ou em `estacaAlturaM` (altura acima da base do bloco,
  limitada ao topo menos recobrimento/raio).
