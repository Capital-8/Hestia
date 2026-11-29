# Frente: pendências técnicas e de qualidade (lotes pequenos)

**Branch base:** `integracao/0.2.7` (sub-branch `qualidade/pendencias-027`). Tudo aqui é pequeno e independente: um commit por item.

## Itens (preferir Haiku; Sonnet só nos marcados)
1. **Ambientes ignoram parede de outro nível com anexo a piso ou telhado** (`wallsCrossingCut` exclui `attachBottomToFloor`/`attachTopToRoof`). Sonnet.
2. **Junção inclinada:** parede vertical mais alta que a parceira inclinada (ex.: 0 a 9 m contra inclinada de 3 a 6 m) não é refeita pela junção inclinada (a análise supõe base comum). Sonnet.
3. **Parceira com perfil de topo** é promovida pela altura máxima: usar a faixa real por trecho ou a mínima no contato (causa provável de pequenas divergências Rust x TS; ver `docs/retomada-juncao-entre-niveis.md`). Sonnet.
4. **Ferramenta de junção e painel Propriedades** só veem o nível dono da parede (`levelFrames`): mostrar parceiras de outros níveis. Haiku com ficha.
5. **Arquivos acima de 420 linhas** (`ViewportCanvas.tsx`, `controller.ts`, `selectTool.ts`, `build.ts`, `infer.ts`, `alignFeatures.ts`, `Properties.tsx`): dividir sem mudar comportamento, um por commit, com os testes existentes. Haiku por arquivo; revisar o diff.
6. **Baselines do `check-units`** que apontam "não tem mais ocorrências; rode --update": atualizar. Haiku.
7. **`audit:i18n`:** ~770 textos suspeitos em ~90 arquivos (relatório informativo): priorizar os de telas novas (Colaborar, gizmo, eixos). Haiku.
8. **`test:i18n`** precisa do Chromium do Playwright (não instalado): só rodar se o dono instalar; documentar.
9. **Lag ao orbitar (não reproduzido):** se voltar, retomar de `docs/investigacao-lag-orbita-3d.md` e `tests/perf/orbita3d*` com a máquina livre; hipóteses: ViewCube e overlay de colaboração reconciliando a cada movimento, `setSize` incondicional por quadro, custo de GPU do estilo realista. Haiku mede; Sonnet corrige.
10. **Mover móvel perto de outros:** o gizmo em dois modos e o seletor de encaixe estão na 0.2.6; coletar o feedback do dono antes de mexer de novo.
