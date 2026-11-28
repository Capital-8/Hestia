# W72 — controles do painel Render sem travar

Medição só de CPU, sem GPU/app: sessão real (`RenderSessionStore`) com backend dublê, 50 passos de
deslizador de exposição a 16 ms (60 Hz de ponteiro) e o commit ao soltar. Teste:
`apps/web/src/render/integracao/controlesSemTravar.test.ts` (contadores de `metricasRender.ts`);
classificação no Rust: `crates/render/render-service/src/settings_class.rs` e
`preview_render.rs`.

## Causa (verificada no código)

- **(a) confirmada em parte.** Cada evento de deslizador chama `previaSettings` → `definirSettings`
  → `render.settings.set`. No backend, `settingsRev` entrava na chave de geometria da prévia
  (`PreviewKey`), então cada passo contava como interação: ½ resolução em 16 ms e 1,0 em 1 050 ms,
  cada troca recriando alvos de tela, TAA e denoise da sombra (`FrameGraph::resize`). As LUTs do
  céu (`aquecer_tabelas`) e o DDGI só dependem dos campos físicos (hora/data/nuvens/qualidade), não
  de exposição/bloom — por isso a classificação separa uniforme de rebuild.
- **(b) confirmada no commit.** Qualquer mudança de projeto (inclusive `Project.render`) disparava
  `agendarCena` → `montarCenaDoProjeto` + `scene.snapshot`. O cache da cena agora compara o projeto
  ignorando `render`; mudança só de painel não remonta nem reenvia geometria.
- **(c) não se aplica ao deslizador.** `Slider` manda `onPreview` durante o gesto (sem gravar no
  projeto) e `onCommit` uma vez ao soltar; o arraste inteiro já é um único passo de desfazer.

## Números (50 passos + commit)

| Métrica | Antes (caminho anterior) | Depois |
| --- | ---: | ---: |
| `render.settings.set` (abertura + arraste + commit) | 52 | 11 (9 do arraste + 1 commit + 1 abertura) |
| `montarCenaDoProjeto` (remontagens) | 1 (commit) | 0 |
| `scene.snapshot`/`scene.delta` reenviados | 1 | 0 |
| Reconstruções caras da prévia (resize de alvos/TAA/denoise) | 2 | 0 |
| Classificação do backend em 50 passos uniformes | sem classificação (todo `settingsRev` virava interação) | 0 rebuilds / 50 uniformes |
| Passos de desfazer do arraste | 1 | 1 |

Valores literais dos testes: 9 prévias enviadas e 49 coalescidas no front; `resizes = 2` antes e
`trocas = 0` depois no `PreviewRenderer`; `uniform_count = 50`, `rebuild_count = 0` no
`SettingsState`. A coluna "antes" vem do caminho de código anterior (envio direto a cada evento e
`settingsRev` na chave) mais o teste de regressão que reproduz a chave antiga.

## O que o dono confere no app/GPU

Arrastar hora/data, exposição, bloom, nuvens e qualidade de sombra em 1920×1080: a prévia deve
responder a ~10 Hz sem congelar a janela; soltar grava o valor final e um Ctrl+Z volta o gesto
inteiro. Hora/data/nuvens/qualidade de sombra/preset ainda pedem trabalho caro, mas amortizado
(fora do laço da prévia), mantendo o último quadro.
