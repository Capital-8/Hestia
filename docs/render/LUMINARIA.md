# Luminária — luz artificial como família de componente (desenho)

**Data:** 2026-11-21 · **Decisão:** coordenador (delegada pelo dono, `D-REV-9`) · **Estado:** desenho aprovado para execução; implementação em fichas.
**Objetivo:** ter **luz interna** configurável nos projetos de teste e usá-la no render (`E9`), com as mesmas configurações de luz do
Enscape, como **família igual às outras famílias** (móveis, louças, equipamentos).

## 1. Decisões

| Tema | Decisão | Por quê |
|---|---|---|
| **Menu** | **Sistemas ▸ Elétrico ▸ Luminária** (ferramenta `lightFixture`), mais a categoria **Iluminação** na **Biblioteca** de componentes | o painel "Elétrico" já tem "Luminária" reservada (`tabsSoon.ts`); é o lugar onde Revit/Archicad a põem; a Biblioteca já abre famílias por categoria |
| **Tipo de elemento** | **Sem `kind` novo.** A luminária é um `Component` (instância) cuja `ComponentFamily` tem o bloco opcional `luz` | evita novo elemento no registro de disciplinas/IFC/exportadores; reaproveita colocar, mover, copiar, girar, agrupar, orçamento |
| **Onde a luz é definida** | na **família** (`luz`), com valores por **instância** em `Component.values` (mesmo mecanismo dos parâmetros) | como no Revit: a fonte de luz é da família; intensidade e cor podem variar por instância |
| **Unidades na interface** | **lúmens (lm)**, temperatura de cor (K), ângulo do feixe (°), tamanho (mm) | é o que o usuário conhece de catálogo de luminária |
| **Unidades no contrato** (`F26-L2`) | pontual e spot em **`cd`**; área em **`cd/m²`**; **`lm` só na importação** (a exportação converte) | evita erro de fator de ângulo sólido no renderer (`SPEC-ILUMINACAO §8.1`) |
| **Sem novo menu de render** | a luz **não** é configurada no painel Render (que só ajusta atmosfera, qualidade e saída) | painel Render = ajustes de imagem; luz = elemento do projeto (`feedback` do dono: inclusão de peças pela faixa) |

## 2. Bloco `luz` da família (modelo)

```ts
interface FontedeLuz {
  tipo: 'pontual' | 'spot' | 'hemisferica' | 'area';
  forma?: 'retangulo' | 'linha' | 'disco' | 'esfera';   // só em `area` (esfera também vale para pontual com raio)
  cor: { modo: 'kelvin' | 'rgb'; kelvin?: number; rgb?: string };   // kelvin 1000–12000; rgb '#rrggbb'
  fluxoLm: number;                // lúmens (padrão da família; a instância pode sobrescrever)
  alcanceM?: number;              // raio de influência (m); ausente = derivado
  conesGraus?: { interno: number; externo: number };   // spot
  tamanhoMm?: { largura: number; altura?: number; raio?: number };  // área/esfera
  projetaSombra: boolean;
  ies?: { caminho: string; hash: string };  // LM-63, caminho relativo + hash (como o HDRI, `D-HDRI`)
  posicaoLocalMm?: { x: number; y: number; z: number };  // origem da luz dentro da família
  direcaoLocal?: { x: number; y: number; z: number };    // eixo do feixe (padrão −Z: para baixo)
}
```
Parâmetros da família podem ligar `fluxoLm`, `cor.kelvin`, `conesGraus` e `tamanhoMm` por fórmula, como as peças.

## 3. Conversão para o contrato de cena (exportação)

`sceneExport` cria uma `SceneLight` por instância com `luz`; posição = `R(rotação)·espelho·local + (x, y, z)`; direção pelo eixo local. Ordem de unidades (documentar no
`CONTRATO-CENA §3.6` ao subir o minor `render-scene/1.3`):
- pontual: `I[cd] = Φ[lm] / (4π)`; spot: `I[cd] = Φ[lm] / (2π · (1 − cos(θ_externo/2)))` (cone uniforme); `θ` em radianos;
- área (emissor lambertiano de uma face): `L[cd/m²] = Φ[lm] / (π · A[m²])`; linha: `A = comprimento × espessura de 1 cm`; esfera: `A = 4π r²`;
- cor: Kelvin → RGB linear por aproximação de corpo negro (Planck → sRGB linear, normalizada em luminância 1); `rgb` direto.
- `projetaSombra` → `castShadow`; IES → perfil normalizado com máximo 1 (`light.ies`, v2).

## 4. Interface

| Peça | O que muda |
|---|---|
| Faixa | `Sistemas ▸ Elétrico ▸ Luminária` deixa de ser "em breve" e ativa a ferramenta (colocar na planta/3D como `component`, filtrando a categoria Iluminação) |
| Biblioteca | categoria **Iluminação** com 8 famílias padrão: spot de embutir, plafon, pendente, arandela, luminária de piso, painel LED (retângulo), fita LED (linha), lustre (esfera) |
| Propriedades da instância | seção **Fotometria**: fluxo (lm), temperatura de cor (K) ou cor, ângulo do feixe (spot), sombra (liga/desliga), IES (escolher/religar) |
| Editor de famílias | ferramenta **Fonte de luz** na aba Criar: define `luz`, mostra o cone/forma na vista 3D da família |
| Planta e 3D | símbolo 2D de luminária (círculo com raios) e auxiliar 3D do cone/forma, só no editor (não vai ao render) |
| Idiomas | todos os textos nos 7 idiomas (pt, en, es, de, fr, it, pl) |

## 5. Fatias de execução (fichas)

| Fatia | Escopo | Dono sugerido | Teste |
|---|---|---|---|
| **L1** | tipos `FontedeLuz` na família, esquema + migração (arquivo antigo abre), validação, resolução com parâmetros | D (TS, `packages/model`) | round-trip, migração, fórmulas, valores literais |
| **L2** | conversão `luz` → `SceneLight` (`sceneExport`), contrato `render-scene/1.3`, fixtures e paridade TS×Rust | D + coordenador | números da §3 à mão (4π, cone, π·A), 1 bit muda a luz |
| **L3** | catálogo de 8 famílias de iluminação | M (TS) | cada família resolve, tem luz e malha |
| **L4** | faixa Sistemas ▸ Elétrico ▸ Luminária, Biblioteca, painel de propriedades **Fotometria**, 7 idiomas | M + revisão do coordenador | testes de ribbon/propriedades, `check:ribbon-i18n` |
| **L5** | editor de famílias: ferramenta Fonte de luz; auxiliares 2D/3D | D + coordenador | testes de editor |
| **L6** | IFC (`IfcLightFixture`) e DXF | M | export/import round-trip |

**Ordem:** L1 → L2 (liga o render de luz sintética nos projetos de teste) → L3 → L4 → L5 → L6. L1–L3 entram na pista lateral das ondas 1–3; L4–L6 nas ondas 4–6.
**Riscos:** o editor de famílias tem abas ainda sem painéis (`PROGRESSO.md`); a ferramenta Fonte de luz depende da aba Criar, que está completa. A branch de disciplinas
(`frente/disciplinas`) pode exigir o checklist de elemento novo: aqui **não há elemento novo**, só categoria e bloco de família.
