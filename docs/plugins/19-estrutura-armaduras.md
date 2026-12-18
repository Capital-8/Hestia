# Estrutura nativa e armadura paramétrica (Onda 4 — E1)

Estado: **existe** em `packages/model/src/armadura.ts` (exportado por `@hestia/model`). Tudo é aditivo: `SCHEMA_VERSION`
não muda e projetos antigos abrem sem migração. Não há solver, detalhamento normativo nem IFC: o modelo gera barras
parametrizadas (polilinhas 3D em coordenadas de mundo, metros, Z para cima) para quantitativos e visualização.

## 1. Campos novos (opcionais)

| Onde | Campos |
|---|---|
| `WallType`, `FloorType`, `SlabType` | `estrutural?: boolean` (ausente = `false`), `armadura?: ArmaduraDef[]` |
| `ColumnType`, `BeamType`, `FootingType` | `armadura?: ArmaduraDef[]` |
| `Column`, `Beam`, `Footing` | `estrutural?: boolean` (instância) |
| `Footing` | `outline?: Vec2[]` — contorno livre em planta, relativo a `at` (+ excentricidade) **antes** de `rotation` |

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
  bitolaMm: number;          // 4..40 mm
  espacamentoCm?: number;    // 5..50 cm
  quantidade?: number;       // alternativa ao espaçamento (inteiro 1..1000)
  recobrimentoMm?: number;   // padrão 25 (10..100 mm)
  material?: string;         // padrão 'CA-50'
  zonas?: ArmaduraZona[];    // trechos em m ao longo do elemento (máx. 20)
  observacao?: string;
}
```

Limites em `ARMADURA_LIMITS`: até 32 regras por tipo, bitola 4..40 mm, espaçamento 5..50 cm, recobrimento 10..100 mm,
até 20 zonas por regra, teto de 5000 barras geradas por elemento e densidade do aço 7850 kg/m³. `quantidade` tem
precedência sobre `espacamentoCm` quando ambos existem; zonas sobrescrevem a regra-mãe no trecho `de..ate` (m).

Convenções de face: em paredes, **A** = lado esquerdo de `a→b` (`+lateral`) e **B** = lado direito; em lajes/pisos/
sapatas, `inferior`/`superior` (A = inferior, B = superior), e `ambas`/`faces` gera as duas faces. Em vigas,
`superior`/`inferior` escolhem a fibra; `ambas` gera as duas. Em pilares, as longitudinais ficam no perímetro interno
(retângulo/círculo) e os estribos são polilinhas fechadas ao redor da seção.

## 3. Exemplos de regras por elemento

Pilar (`ColumnType.armadura`):

```json
[
  { "papel": "longitudinal", "bitolaMm": 12.5, "quantidade": 4 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20,
    "zonas": [{ "de": 0, "ate": 1, "espacamentoCm": 10 }, { "de": 1, "ate": 3 }] }
]
```

Viga (`BeamType.armadura`):

```json
[
  { "papel": "longitudinal", "face": "inferior", "bitolaMm": 16, "quantidade": 2 },
  { "papel": "longitudinal", "face": "superior", "bitolaMm": 12.5, "quantidade": 2 },
  { "papel": "estribo", "bitolaMm": 8, "espacamentoCm": 20 }
]
```

Parede estrutural (`WallType` com `estrutural: true`):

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
  { "papel": "malha", "direcao": "x", "face": "superior", "bitolaMm": 8, "espacamentoCm": 20 }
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

## 4. API exportada (`@hestia/model` — `armadura.ts`)

```ts
const ARMADURA_LIMITS: { maxRegras: 32; maxZonas: 20; bitolaMinMm: 4; bitolaMaxMm: 40;
  espacamentoMinCm: 5; espacamentoMaxCm: 50; recobrimentoMinMm: 10; recobrimentoMaxMm: 100;
  quantidadeMax: 1000; maxBarrasPorRegra: 5000; densidadeAcoKgM3: 7850 };
const ARMADURA_PADROES: { recobrimentoMm: 25; material: 'CA-50' };

validarArmadura(lista: unknown, contexto?: string): string[];          // issues legíveis; vazio = válido
normalizarArmadura(lista: unknown, contexto?: string): ArmaduraDef[];  // aplica padrões; lança Error legível
pesoAcoKgPorMetro(bitolaMm: number): number;                           // πd²/4 × 7850 / 1e6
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

`ArmaduraBarra` = `{ id, papel, face?, bitolaMm, material, pontos: [x,y,z][], comprimentoM, pesoKg }`.
`ArmaduraResumo` = `{ pesoTotalKg, porBitola: Record<string, { metros, pesoKg }>, porPapel: Record<string, { metros, pesoKg }> }`.
Ausência de tipo/regras (ou de `estrutural: true` em parede/laje/piso) e regras inválidas **nunca lançam**: devolvem
barras vazias, resumo zerado e avisos legíveis.

## 5. Limitações (geração simplificada)

- Sem detalhamento normativo (ganchos, ancoragem, emenda/dobra, taxas mínimas, cobrimento por classe de agressividade),
  sem verificação de esbeltez/flambagem e sem exportação IFC/desenho de armadura.
- Barras são linhas/polilinhas no eixo da barra, sem raio de dobra nem representação de seção.
- Pilar: seções `rect`/`round` (e aproximação retangular para `i-section`); longitudinais no perímetro interno e estribos
  fechados por seção; sem ganchos de estribo.
- Viga: eixo reto ou em arco (`sag`); estribos em planos perpendiculares ao eixo; seções tratadas pela largura/altura
  externas (`rect`/`t`/`i` sem detalhamento de mesa/alma).
- Parede: malha nas faces A/B com espessura total do tipo e linha média no eixo; conectores em grade (espaçamento em
  ambas as direções ou quantidade total); `borda` nas extremidades verticais; `abertura` gera barras de contorno
  verticais/horizontais nas aberturas hospedadas simples (sem reforços diagonais nem deslocamento por regime de vão).
  Paredes curvas usam arco (`sag`); inclinação (`tilt`) e perfil superior não deslocam as barras.
- Laje/piso/sapata: malha recortada analiticamente pelo contorno e furos (linhas globais x/y; sem malha ortogonal
  girada), recobrimento aplicado nas pontas e nas estações; laje inclinada acompanha `slope` na cota; sapata com
  `outline` livre é recortada pelo polígono em planta. `borda` de laje/sapata é simplificada por arestas do contorno.
- `arranque` de sapata só é gerado com `columnId` apontando para um pilar existente (percorre do fundo da sapata ao
  topo do pilar, simplificado).
- `zonas` valem para estribos (pilar/viga) e malhas de parede; em laje/piso/sapata são ignoradas com aviso.
- `papel: 'pele'` é aceito no schema, mas ainda não gera barras (aviso de papel não suportado no elemento).
