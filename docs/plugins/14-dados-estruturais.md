# Dados estruturais para plugins (Onda 3 — C3)

Estado: **existe** em `packages/model/src/structuralProps.ts` (aditivo; `SCHEMA_VERSION` continua 30). Não há solver:
o modelo só prepara e normaliza dados de engenharia (materiais, seções e um extrato estrutural) para que um plugin de
análise/quantitativos calcule o que precisar. Nada depende de engine, THREE ou Rust; todas as funções são puras.

## 1. Propriedades físicas dos materiais (`Material.fisico`)

O bloco opcional `Material.fisico` (já existente em `materialBlocks.ts`) agora vem preenchido nos materiais padrão de
`defaults.ts` e no catálogo extra (`catalogoMateriaisExtras.ts`). Unidades: densidade **kg/m³**, resistências e módulo de
elasticidade **MPa**, condutividade **W/(m·K)** e dilatação **1/K**.

Valores de referência adotados (todos só dados; editáveis no diálogo de materiais):

| Material | densidade (kg/m³) | fc (MPa) | ft (MPa) | E (MPa) | k (W/m·K) | α (1/K) |
|---|---:|---:|---:|---:|---:|---:|
| `mat_concreto` (C25) | 2400 | 25 | 2,5 | 28.000 | 1,7 | 1,0e-5 |
| `mat_aco` / `mat_perfil` / `mat_telha_metalica` | 7850 | 250 | 400 | 200.000 | 50 | 1,2e-5 |
| `mat_madeira` (e madeiras do catálogo) | 600 | 20 | 15 | 9.500 | 0,15 | 5,0e-6 |
| `mat_vidro` (e vidros do catálogo) | 2500 | 800 | 45 | 70.000 | 1,0 | 9,0e-6 |
| `mat_aluminio` | 2700 | 110 | 150 | 70.000 | 200 | 2,3e-5 |
| blocos e alvenaria | 1700–1800 | 8 | 0,8 | 8.000 | 0,9 | 1,0e-5 |
| argamassa / reboco | 1900 | 6–8 | 0,8–1 | 12.000 | 0,9 | 1,0e-5 |

Projetos antigos sem `fisico` continuam válidos (o bloco é opcional; `normalizarMaterial` descarta valores inválidos e
mantém a ordem canônica das chaves). Para consumir sem se preocupar com campos ausentes/inválidos use
`materialMechanical(material)` (alias `materialStructuralProps`): devolve todos os campos com `null` quando não
informados, mais `moduloElasticidadePa` (E em Pa), `pesoEspecifico` (kN/m³ = densidade × 9,80665 / 1000) e
`informado` (`true` se algum campo válido existe). Nunca inventa valores.

## 2. Propriedades de seção e sapatas (`structuralProps.ts`)

Convenção de eixos: na seção transversal, **x** é o eixo horizontal (ao longo de `width`/`flangeWidth`) e **y** o
vertical (ao longo de `depth`). Assim `ix`/`wx`/`rx` são em torno de x (eixo forte das seções usuais de viga) e
`iy`/`wy`/`ry` em torno de y. Unidades: m, m², m³, m⁴.

```ts
import {
  columnSectionProperties, beamSectionProperties, beamSectionPerimeter,
  footingProperties, materialMechanical, materialStructuralProps,
  collectStructuralModel,
} from '@hestia/model';

interface SectionProperties { area: number; ix: number; iy: number; wx: number; wy: number; rx: number; ry: number }
interface FootingProperties extends SectionProperties { volume: number; thickness: number }
```

- `columnSectionProperties({ shape, width, depth, flangeThickness?, webThickness? })`: `rect`, `round` (`width` é o
  diâmetro, como em `columnPolygon`/`columnSectionArea`) e `i-section` (duas mesas `width` com `flangeThickness` e alma
  `webThickness` ao longo de `depth`). Retângulo: `Ix = b·h³/12`, `Wx = b·h²/6`; círculo: `I = π·d⁴/64`,
  `W = π·d³/32`, `r = d/4`. Raios: `sqrt(I/A)`.
- `beamSectionProperties({ shape, width, depth, flangeWidth?, flangeThickness?, webThickness? })`: `rect`,
  `i-section` e `t-section`. Usa `beamProfileDims` (mesmos defaults/limites de `beamSectionArea`), então a área bate
  com `beamSectionArea`. Na `t-section` (mesa em cima) o centróide é composto e `wx` usa a fibra mais afastada
  (módulo mínimo, conservador); `wy` idem em y (a seção é simétrica em x).
- `beamSectionPerimeter(tipo)`: perímetro da seção (m), usado para área de contorno/forma.
- `footingProperties({ width, length, thickness })`: área da base, volume (`área × espessura`), inércias e módulos da
  base retangular (`Ix = width·length³/12`, etc.).

## 3. Campos para `checks` e `schedules` (`pluginFields.ts`)

Além dos campos comuns (`id`, `kind`, `mark`, `levelId`, `levelName`) e de parede/abertura/piso/ambiente, agora existem
os campos estruturais (números em m, m², m³, m⁴, m³ de módulo de seção; calculados por `pluginFieldsOf`, arredondados a
6 casas). `source`/`applyTo` aceita `column`, `beam` e `footing`:

| Origem | Campos extras |
|---|---|
| `column` | `typeId`, `typeName`, `typeCode`, `height`, `sectionArea`, `perimeter`, `area` (lateral = perímetro × altura), `volume`, `sectionIx`, `sectionIy`, `sectionWx`, `sectionWy`, `sectionRx`, `sectionRy`, `material`, `materialId`, `cost`, `rotation` |
| `beam` | `typeId`, `typeName`, `typeCode`, `length` (real, com flecha/arco), `width`, `depth` (efetivos), `sectionArea`, `perimeter`, `area` (contorno = perímetro × comprimento), `volume`, `sectionIx`, `sectionIy`, `sectionWx`, `sectionWy`, `sectionRx`, `sectionRy`, `material`, `materialId`, `cost`, `sag` |
| `footing` | `typeId`, `typeName`, `typeCode`, `width`, `length`, `thickness`, `area` (base), `volume`, `sectionIx`, `sectionIy`, `sectionWx`, `sectionWy`, `sectionRx`, `sectionRy`, `material`, `materialId`, `cost`, `rotation`, `eccentricityX`, `eccentricityY`, `columnId` |

`material` é o nome do material do tipo (ou `null`); `materialId` é o id no projeto; `cost` é o custo do tipo. Exemplo de
regra declarativa:

```json
{ ">=": [{ "var": "sectionArea" }, 0.06] }
```

em `checks` com `applyTo: "column"` ou como coluna/filtro de `schedules` com `source: "beam"` (ex.: `sum` de `volume`).
A lista canônica fica em `PLUGIN_FIELDS` (`common`, `wall`, `opening`, `floor`, `room`, `column`, `beam`, `footing`).

## 4. Extrato estrutural (`collectStructuralModel(project)`)

`collectStructuralModel(project)` devolve, sem alterar o projeto nem usar engine/solver:

```ts
interface StructuralModel {
  nodes: Array<{ id: string; x: number; y: number; z: number }>;
  bars: StructuralBar[];      // pilares e vigas
  plates: StructuralPlate[];  // paredes, lajes e pisos
  footings: StructuralFooting[];
  counts: { nodes: number; bars: number; plates: number; footings: number };
}
```

- Ordenação determinística por id de elemento; ids de barras/placas/sapatas são os ids dos elementos e os nós são
  `n1`, `n2`…; nós coincidentes (tolerância de 1 µm, em x/y/z) são unificados.
- **Pilares**: barra vertical em `at`, de `z0` a `z1` (`columnElevationSpan`, com nível de topo/baseOffset), com
  `section` (propriedades da seção), `mechanical` (material), `rotation`.
- **Vigas**: barra de `a` a `b` no plano médio da altura (`z = z0 + depth/2` de `beamElevationSpan`), com `length` real
  (arco quando `sag` ≠ 0), `sag`, `section`, `mechanical`. O eixo local combina com `a→b`.
- **Sapatas**: `footings` com o ponto de referência `at`, centroide da base `(x, y)` já com excentricidade rotacionada,
  `z0`/`z1`, `rotation`, `columnId`, `props` (`FootingProperties`) e `mechanical`.
- **Paredes** (`kind: 'wall'`): placa vertical com `a`/`b` na base (3D), `height`, `z0`/`z1`, `area = wallLength × height`,
  `sag` e espessuras. **Lajes/pisos** (`kind: 'slab' | 'floor'`): `boundary`/`holes`, área líquida em planta, `z0`/`z1`
  e `slope` (laje). Em todos, `thickness` é a espessura do miolo estrutural (camadas `structure`; sem elas, a total),
  `fullThickness` é a soma das camadas (na parede cortina, a profundidade) e `materialId`/`mechanical` são do miolo.

Como um plugin consome: com `model.read`, o script recebe a cópia congelada do `Project` (`ctx.model.read()`); pode
acessar os mesmos campos já preenchidos (inclusive `materials[id].fisico`) e reproduzir as fórmulas acima no worker, ou
— em ações/host/ferramentas TypeScript que importam `@hestia/model` — chamar diretamente `collectStructuralModel`,
`columnSectionProperties`, `beamSectionProperties`, `footingProperties` e `materialMechanical`. Para relatórios
declarativos, use os campos de `PLUGIN_FIELDS` em `checks`/`schedules` (não é necessário escrever fórmula no worker).

## 5. Arquivos e testes

- `packages/model/src/structuralProps.ts` (novo; exportado por `index.ts`).
- `packages/model/src/defaults.ts`, `catalogoMateriaisExtras.ts` (`fisico` padrão), `pluginFields.ts` (campos).
- `packages/model/src/structuralProps.test.ts` (fórmulas de seção, materiais, campos, `checks`/`schedules`,
  `collectStructuralModel`); testes existentes ajustados quando necessário (`materialBlocks.test.ts`).
- `npx vitest run packages/model/src` e `npx tsc -p tsconfig.json --noEmit` são a verificação.
