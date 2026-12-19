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

## Como usar (editor interativo)

1. Abra **Editar tipo** do elemento. A seção **Armadura** mostra o **desenho-esquema interativo** à esquerda e o
   editor compacto à direita (em telas estreitas empilha):
   - **prévia**: pilar com as quatro faces `A/B/C/D`, cantos e camadas; viga com fibras superior/inferior, camadas e
     laterais de pele; parede com malhas A/B, conectores, bordas e aberturas; piso/laje/sapata com faces
     inferior/superior, malhas X/Y e arranque (sapata);
   - **clicar numa barra/desenho** seleciona a regra correspondente e abre os campos dela (as demais regras ficam em
     cartões de uma linha);
   - **rótulos de face** no desenho e botões de face abaixo da prévia trocam a face da regra selecionada
     (pilar: `A`, `B`, `C`, `D`, `cantos`, `ambas`; viga longitudinal: superior/inferior/ambas; viga pele:
     laterais/lateral A/lateral B; parede: A/B/ambas; piso/laje/sapata: inferior/superior/ambas);
   - **camadas** (`1`, `2`, `3`…) aparecem abaixo da prévia para regras de longitudinal/malha/pele e também no
     **Avançado**; o desenho desloca as barras conforme a camada.
2. Clique em um **modelo pronto** (cartão com miniatura do desenho) ou em **+ Adicionar** para criar uma regra
   inicial. O modelo é aplicado como cópia independente.
3. No cartão ativo (campos compactos):
   - **Papel**, **Direção**, **Face** (as opções mudam conforme o papel — ex.: `pele` oferece as laterais da viga);
   - **Bitola**: chips de 5, 6,3, 8, 10, 12,5, 16, 20, 25 e 32 mm + campo numérico para outro valor;
   - **Distribuição**: seletor segmentado **Espaçamento**/**Quantidade**, campo com botões **− / +** e atalhos de
     espaçamento (10/15/20/30 cm);
   - **Recobrimento** (mm);
   - **Avançado** (recolhível): **Gancho** (automático/reta/90/135/180°), **Aço** (CA-50/CA-60), **Camada** (índice
     0 = mais externa) e **Folga entre camadas** (mm, padrão 10).
4. O resumo no topo de cada cartão acompanha a edição (ex.: `Longitudinal vertical · Ø12,5 · 4 barras · face A`). O
   rodapé da prévia mostra a contagem de regras e o material usado (`aço CA-50` por padrão).
5. **Aplicar** / **OK** ficam desabilitados enquanto `validarArmadura` apontar algum problema; os erros aparecem no
   cartão da regra e resumidos sob a prévia; valores fora de faixa são avisados no campo.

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

- **Zonas** (`zonas`), **id** e **observação** ainda não têm editor próprio nesta seção: continuam editáveis pelo
  modelo/plugin ou por comandos que gravem o tipo. Material, gancho, camada e folga já são editáveis.
- A prévia é **esquemática** (proporções didáticas, sem cotas/dimensões reais do tipo): serve para escolher faces,
  camadas e bitolas; a geometria/quantitativos oficiais ficam em `gerarArmaduraEstrutural`/`resumoArmaduraProjeto` e a
  visualização 3D/2D real na aba Estrutura (ver `21-visualizar-armaduras.md` e `22-armaduras-cortes.md`).
- Em paredes, pisos e lajes a geração ignora `armadura` enquanto `estrutural` não estiver marcado; as regras são
  preservadas ao desmarcar, mas a seção fica oculta.
- A seção não substitui o dimensionamento normativo: os modelos são valores iniciais editáveis.
