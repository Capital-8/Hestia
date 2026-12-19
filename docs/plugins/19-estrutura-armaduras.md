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
  | 'longitudinal' | 'estribo' | 'malha' | 'borda' | 'abertura' | 'conector' | 'arranque' | 'pele';
type ArmaduraDirecao = 'axial' | 'transversal' | 'vertical' | 'horizontal' | 'x' | 'y' | 'normal';
type ArmaduraFace = 'A' | 'B' | 'ambas' | 'inferior' | 'superior' | 'faces';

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
  forma?: 'reta' | 'estribo' | 'fechado' | 'fechada' | 'aberto' | 'aberta' | 'u' | 'z' | 'l'
        | 'malha' | 'dobra' | 'gancho' | 'retangular' | 'circular' | 'espiral';
  camada?: number;           // inteiro 0..50 (0 = mais externa); ordena camadas de malhas/camadas de viga
}
```

Limites em `ARMADURA_LIMITS`: até 32 regras por tipo, bitola 4..40 mm, espaçamento 5..50 cm, recobrimento 10..100 mm,
até 20 zonas por regra, camada 0..50, teto de 5000 barras geradas por elemento e densidade do aço 7850 kg/m³.
`quantidade` tem precedência sobre `espacamentoCm` quando ambos existem; zonas sobrescrevem a regra-mãe no trecho
`de..ate` (m). `gancho`, `forma` e `camada` são validados (valores/limites) e retrocompatíveis: regras antigas continuam
válidas. `forma` é uma dica didática do schema; os defaults de geometria continuam vindo do `papel` (e de `gancho`/`camada`).

Defaults de gancho por papel (`gancho` ausente):

| Papel | Gancho padrão | Observação |
|---|---|---|
| `estribo` | 135° | dois ganchos no mesmo canto, abraçando o longitudinal de canto |
| `longitudinal` | reta (`0`) | gancho 90/135/180 aplicado nas duas extremidades se a regra pedir |
| `conector` | 90° | dobra didática nas duas faces (suporta 90°; `0`/`reta` gera travessa reta) |
| `borda` (parede) | 90° | ganchos nas extremidades verticais, dobrando ao longo da parede |
| `abertura` (parede) | 90° | ganchos afastando-se da abertura |
| `arranque` (sapata) | 90° | dobra de pé para fora, acima da malha inferior; `0`/`reta` gera barra vertical reta |
| `malha` (parede) | reta (`0`) | se pedido, ganchos 90/135/180 nas extremidades |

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

Convenções de face: em paredes, **A** = lado esquerdo de `a→b` (`+lateral`) e **B** = lado direito; em lajes/pisos/
sapatas, `inferior`/`superior` (A = inferior, B = superior), e `ambas`/`faces` gera as duas faces. Em vigas,
`superior`/`inferior` escolhem a fibra; `ambas`/`faces` gera as duas. Em pilares retangulares, **A** = face local
`x = -largura/2` e **B** = face local `x = +largura/2` (as faces que correm ao longo da profundidade): uma regra
longitudinal com `face: "A"` ou `"B"` distribui sua `quantidade` naquela face; `ambas`/ausente distribui pelo
contorno interno (cantos + faces). Em pilar circular a face é metadado e a distribuição é no círculo interno.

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
}
```

### 3.3 Pilar

- **Longitudinais** distribuídas por cantos + faces do contorno interno ao estribo. Em seção retangular os cantos ficam
  na diagonal interna do arco do estribo (`ρ = R - Øest/2 - Ølong/2`, posição `hx - ρ + ρ/√2`), de modo que a barra não
  invade a curva do estribo; barras extras são repartidas pelas faces retas. Com `face: "A"` (local `x = -largura/2`)
  ou `face: "B"` (`+largura/2`), a `quantidade` vale para aquela face: as barras vão de `-(hy - ρ)` a `+(hy - ρ)` nas
  pontas tangentes ao arco (meio da face quando `quantidade = 1`), então `3` na face A + `3` na face B geram 6 barras
  distintas (3 por face). Em seção circular ficam no círculo interno `r - cob - Øest - Ølong/2`. Barras coincidentes
  são descartadas com aviso; quantidade acima da capacidade é limitada com aviso; `quantidade >= 4` (face `ambas`)
  gera pelo menos os 4 cantos quando a seção comporta (se não comporta, aviso e regra ignorada). Regras longitudinais
  diferentes também são conferidas entre si: barra que colidir com outra já posicionada (ex.: duas regras na mesma
  face) é descartada com aviso, sem sobreposição. `gancho` 90/135/180 aplica gancho nas duas extremidades verticais
  virando para dentro da seção; default reta. O gancho é encurtado/ignorado com aviso se não couber no
  cobrimento/altura.
- **Estribos**: retângulo de cantos arredondados (raio centerline `R`), centro em `cob + Øest/2`; laço aberto com dois
  ganchos de 135° no mesmo canto, com dois trechos retos paralelos inclinados para dentro (abraçando o longitudinal de
  canto), sem sobrepor os ramos principais; cantos arredondados densificados. Em pilar circular, estribo circular com
  dois ganchos no fechamento. Estações seguem `zonas`/`espacamentoCm` ao longo da altura, com margem de superfície
  `cob + Øest/2`. O canto do gancho alterna entre estações (TR/TL).

### 3.4 Viga

- **Longitudinais** dentro dos estribos: face inferior/superior com margem de superfície
  `cob + Øest + Ølong/2`. Múltiplas barras são distribuídas lateralmente na largura interna útil; na camada externa
  (junto à face) as extremidades recuam até o ponto tangente do canto arredondado do estribo (meia largura
  `largura/2 - cob - Øest/2 - R`, com `R = 2,5Øest` em CA-50), sem invadir o arco; em camadas mais internas a largura
  útil cresce até a face reta. Quando não cabem em uma camada, são empilhadas em camadas verticais adicionais
  afastadas por `Ølong + 10 mm`, respeitando o plano médio da seção. Excesso que não cabe é limitado com aviso. `gancho` 90/135/180 nas extremidades (dobra no plano
  vertical para dentro da seção) aplica gancho nas duas pontas; default reta. O caminho acompanha o eixo reto ou o arco
  (`sag`) existente, com margem de `cob + raio` nas pontas axiais.
- **Estribos** verticais (perpendiculares ao eixo, acompanhando a tangente no arco), retângulo arredondado com dois
  ganchos de 135°; o canto do gancho alterna entre estações consecutivas (dois cantos superiores). Estações seguem
  `zonas`/espaçamento com margem `cob + Øest/2` nas pontas da viga.

### 3.5 Parede estrutural

- **Malhas** por face A/B em camadas: por padrão a malha vertical é a camada externa (face + `cob` + `Øv/2`) e a
  horizontal fica na camada interna seguinte (deslocada pela bitola da vertical), cada uma com seu próprio
  `cob + Ø/2`; `camada` explícita ordena as camadas (0 = mais externa). Espessura insuficiente para as camadas de uma
  face gera aviso e ignora a regra naquela face. Barras verticais/horizontais respeitam `cob + raio` nas extremidades
  (topo/base e pontas do comprimento). `gancho` opcional nas extremidades é suportado (dobra ao longo da parede/vertical).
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
  margem de superfície `cob + raio` nas estações e nas pontas dos trechos. Na face inferior, X é a camada externa e Y a
  interna (separadas por `Øx`); na face superior idem, medidas de cima para baixo. `camada` explícita permite ordenar
  de outro modo. O planejador de camadas invalida (com aviso) camadas que não cabem na espessura ou que se cruzariam
  entre as faces. Em laje com `slope`, o Z de cada ponto segue a inclinação da face superior.
- **Bordas** de laje/piso e sapata: segmentos por aresta do contorno/furos, deslocados perpendicularmente para dentro do
  concreto por `cob + raio` e aparados nas pontas; nas faces inferior/superior o centro fica em `cob + raio` da face.
- **Arranques de sapata**: posições no contorno interno do pilar (`cob + raio` das faces do pilar), com pé horizontal
  dobrado 90° para fora apoiado **acima** da malha inferior (centro em `z0 + baseMalhaInferior + raio`, isto é, a
  superfície inferior da barra tangencia o topo da malha inferior; sem malha, fica em `cob + raio` do fundo). A dobra
  de pé tem trecho reto 10Ø limitado pelo espaço livre até o contorno da sapata (com margem `cob + raio`); se não couber,
  avisa e gera barra vertical reta. O trecho vertical sobe até o topo do pilar menos `cob + raio`.

## 4. Exemplos de regras por elemento

Pilar (`ColumnType.armadura`):

```json
[
  { "papel": "longitudinal", "bitolaMm": 12.5, "quantidade": 8, "gancho": 90 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20,
    "zonas": [{ "de": 0, "ate": 1, "espacamentoCm": 10 }, { "de": 1, "ate": 3 }] }
]
```

Viga (`BeamType.armadura`):

```json
[
  { "papel": "longitudinal", "face": "inferior", "bitolaMm": 16, "quantidade": 4, "gancho": 90 },
  { "papel": "longitudinal", "face": "superior", "bitolaMm": 12.5, "quantidade": 3 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20 }
]
```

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
  { "papel": "malha", "direcao": "x", "face": "inferior", "bitolaMm": 8, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "y", "face": "inferior", "bitolaMm": 8, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "x", "face": "superior", "bitolaMm": 8, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "y", "face": "superior", "bitolaMm": 8, "espacamentoCm": 20 }
]
```

Sapata (`FootingType.armadura`; `Footing.columnId` habilita o arranque e `Footing.outline` substitui o retângulo):

```json
[
  { "papel": "malha", "direcao": "x", "face": "inferior", "bitolaMm": 10, "espacamentoCm": 20 },
  { "papel": "malha", "direcao": "y", "face": "inferior", "bitolaMm": 10, "espacamentoCm": 20 },
  { "papel": "arranque", "bitolaMm": 10, "quantidade": 4 }
]
```

## 5. API exportada (`@hestia/model` — `armadura.ts`)

```ts
const ARMADURA_LIMITS: { maxRegras: 32; maxZonas: 20; bitolaMinMm: 4; bitolaMaxMm: 40;
  espacamentoMinCm: 5; espacamentoMaxCm: 50; recobrimentoMinMm: 10; recobrimentoMaxMm: 100;
  quantidadeMax: 1000; camadaMax: 50; maxBarrasPorRegra: 5000; densidadeAcoKgM3: 7850 };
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

- `validarArmadura` valida `gancho` (0/90/135/180 ou textos `reta`/`nenhum`/números com `°`), `forma` (conjunto
  didático) e `camada` (inteiro 0..50), além dos campos e limites já existentes; `normalizarArmadura` preserva esses
  campos opcionais.
- Avisos em `gerarArmaduraEstrutural` (nunca lança): seção/espessura insuficiente para cobrimento + estribo +
  longitudinais (ex.: seção retangular `<= 2×cob + 2×Øest + 2×Ølong` ou menor que o raio de dobra), estribo/longitudinal
  ignorado; quantidade acima da capacidade sem sobreposição (limitada; barras coincidentes descartadas, inclusive
  entre regras diferentes no mesmo pilar); gancho/dobra
  que não cabe no concreto (encurtado ou barra reta); camada de malha que não cabe na espessura ou se cruza entre faces;
  contorno pequeno demais para a malha; comprimento insuficiente para estribo/conector/guia; sapata sem pilar/coluna
  fora do contorno; abertura sem vãos; `zonas` ignoradas em malha de laje/piso/sapata; papel não suportado no elemento
  (`pele`, etc.). Em todos os casos as barras efetivamente geradas permanecem dentro do concreto com cobrimento pela
  superfície.

## 7. Limitações (didático, não normativo)

- Não substitui projeto/detalhamento normativo: não verifica taxa mínima/máxima de armadura, ELU/ELS, ancoragem,
  emendas/traspasse, comprimento de ancoragem por aderência, classes de agressividade, flambagem ou espaçamento mínimo
  normativo entre barras por agregado. As tabelas de dobra/gancho são didáticas (NBR 6118 simplificada) e configuráveis
  no código por `ARMADURA_DOBRAS`.
- Barras são linhas/polilinhas no eixo com raio nominal em metadados (`raioM`/`diametroM`), não malhas 3D de seção.
- Pilar: `rect` e `round` têm geometria própria; `i-section` é aproximada pelo retângulo externo (`width × depth`).
  Face A/B em pilar restringe ao par de faces locais `x = ±largura/2` (não há rótulos para as faces de `depth`);
  `ambas`/ausente distribui pelo contorno; em pilar `round` a face é só metadado.
- Viga: seções `t-section`/`i-section` usam largura/altura externas sem detalhamento de mesa/alma; vigas curvas usam
  o arco (`sag`) por amostragem; ganchos de extremidade em viga curva são aproximados no plano tangente/vertical.
- Parede: `tilt`/perfil superior não deslocam as barras; em parede curva os ganchos de borda/abertura são aproximados
  no plano local e a validação de limites de `t` em arco é simplificada. Conectores usam dobra didática de 90°.
- Laje/piso/sapata: malha global X/Y (sem malha girada); recorte em furos e bordas inclinadas é aproximado pelo
  recorte por eixo (o afastamento perpendicular exato não é calculado em arestas diagonais). `gancho` em malha de
  laje/piso/sapata e em borda de superfície é aceito no schema mas não altera essas barras (limitação didática).
  `borda` de contorno côncavo pode ter pequena variação perto de cantos agudos.
- `arranque` só é gerado com `columnId` apontando para um pilar existente; a dobra de pé é sempre de 90° didática para
  fora (limitada pelo contorno da sapata) e o trecho vertical vai até o topo do pilar (menos cobrimento/raio).
- `zonas` valem para estribos (pilar/viga) e malhas de parede; em laje/piso/sapata são ignoradas com aviso.
- `papel: 'pele'` é aceito no schema, mas não gera barras (aviso de papel não suportado no elemento).
- Exportação/desenhos de armadura (IFC/PDF/DXF/pranchas) não fazem parte desta geração.
