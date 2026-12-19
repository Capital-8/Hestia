# Armaduras na interface (diálogos de tipo)

Seção nativa **Armadura** nos diálogos **Editar tipo** dos elementos estruturais, sem depender de plugin. O dado
persistido é o mesmo contrato de `@hestia/model` (`ArmaduraDef` em `packages/model/src/armadura.ts`; ver também
`docs/plugins/19-estrutura-armaduras.md`):

- `ColumnType.armadura`
- `BeamType.armadura`
- `FootingType.armadura`
- `WallType.estrutural` + `WallType.armadura`
- `FloorType.estrutural` + `FloorType.armadura`
- `SlabType.estrutural` + `SlabType.armadura`

## Onde fica

- Componente reutilizável: `apps/web/src/ui/SecaoArmadura.tsx` + `apps/web/src/ui/secacaoArmadura.css`.
- Diálogos:
  - `ColumnTypeDialog.tsx`, `BeamTypeDialog.tsx`, `FootingTypeDialog.tsx`: a seção aparece depois dos campos
    existentes (pilar, viga e sapata já são estruturais por natureza).
  - `WallTypeDialog.tsx` (aba **Estrutura**), `FloorTypeDialog.tsx` e `SlabTypeDialog.tsx`: a seção aparece quando a
    caixa **Elemento estrutural** (`estrutural`) está marcada; sem a marcação, um texto curto explica como ativá-la.
- Textos: bloco `arm_*` em `apps/web/src/editor/i18n/areas/structural.ts` (pt, en, es, de, fr, it, pl).

## Como usar

1. Abra **Editar tipo** do elemento.
2. Clique em um **modelo pronto** (`+ …`) ou em **+ Adicionar** para criar uma regra inicial.
3. Em cada cartão, ajuste papel, direção, face, bitola (mm), recobrimento (mm) e distribuição:
   - **Espaçamento** (cm) ou **Quantidade** (barras), alternados pelo seletor segmentado;
   - o resumo no topo do cartão acompanha a edição (ex.: `Longitudinal vertical · Ø12,5 · 4 barras · ambas as faces`).
4. O rodapé da seção mostra a contagem de regras e o material usado (`aço CA-50` por padrão).
5. **Aplicar** / **OK** ficam desabilitados enquanto `validarArmadura` apontar algum problema; os erros aparecem no
   cartão da regra e valores fora de faixa são avisados no campo.

### Modelos prontos

| Tipo | Modelos |
| --- | --- |
| Pilar | Longitudinal vertical (Ø12,5 · 4 barras · ambas as faces), Estribo horizontal (Ø5 · c/15 cm) |
| Viga | Longitudinal superior (Ø10 · 2 barras), Longitudinal inferior (Ø10 · 2 barras), Estribos (Ø5 · c/15 cm) |
| Parede | Malha vertical/horizontal faces A e B (Ø8 · c/15 cm), Conector entre faces (Ø6 · c/30 cm), Barra de borda (Ø10 · 2 barras) |
| Piso / Laje | Malha inferior/superior X e Y (Ø8 · c/15 cm) |
| Sapata | Malha inferior X e Y (Ø10 · c/15 cm), Arranque do pilar (Ø12,5 · 4 barras) |

Os limites são os de `ARMADURA_LIMITS` (até 32 regras por tipo, bitola 4–40 mm, espaçamento 5–50 cm, recobrimento
10–100 mm, quantidade 1–1000). Tipos já existentes sem `armadura` continuam abrindo e salvando sem criar a chave; ao
remover todas as regras de um tipo, a chave `armadura` também é omitida.

## Limitações atuais

- **Zonas** (`zonas`), **material por regra**, **id** e **observação** não têm editor próprio nesta seção: continuam
  editáveis pelo modelo/plugin ou por comandos que gravem o tipo.
- Não há editor de barras individuais nesta seção (a geração/quantitativos ficam em `gerarArmaduraEstrutural` /
  `resumoArmaduraProjeto` no modelo); a visualização 3D das barras geradas fica na aba Estrutura (ver
  `21-visualizar-armaduras.md`).
- Em paredes, pisos e lajes a geração ignora `armadura` enquanto `estrutural` não estiver marcado; as regras são
  preservadas ao desmarcar, mas a seção fica oculta.
- A seção não substitui o dimensionamento normativo: os modelos são valores iniciais editáveis.
