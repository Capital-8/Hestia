# W20a — ligação do céu GPU, nuvens e névoa ao frame graph

**Data:** 2026-11-24 · **Ficha:** W20a · **Nós:** `sky-atmosphere` (+ sub-passos internos de
`direct-lighting-materials` e do HDR antes dos pós). `PASS_ORDER` e
`docs/render/render-frame-graph.json` **não mudaram** (18 ids).

## O que ficou ligado

| Peça | Onde roda | Quando |
|---|---|---|
| `SkyGpu` (tabelas Bruneton em compute, geradas uma vez) | dentro do nó `sky-atmosphere` | sempre que a ligação existe; fallback ao gradiente analítico se o preflight (naga/limites) falhar |
| `CloudsGpu` (`L = céu·T + radiância`) | compute full-res do nó do céu | `atmosphere.clouds.density > 0` |
| Sombra de nuvem 1×1 | multiplica o termo solar direto do `fs_direct` (grupo 2, binding 5) | com nuvens; textura branca neutra sem elas |
| `FogGpu` (`cena·T + L`) | compute + composição ping-pong sobre o HDR | `atmosphere.fog.density > 0`, antes de TAA/bloom/grade/tonemap |

A irradiância média 1×1 do céu passa a vir do compute do `SkyGpu` (convertida para a interface do
`screen.wgsl`); a hora do dia **não** regenera as tabelas (a direção do sol é uniforme por quadro).

## Unidades e neutralidade

O céu/nuvens/névoa saem em cd/m² físicos; o raster usa `LIGHT_TO_RASTER_SCALE` (7,5e-5, a mesma
das luzes artificiais). A conversão acontece uma vez na composição; a irradiância usa `escala/π`.
Com nuvens e névoa desligadas, nenhum compute de nuvem/névoa roda, nenhuma textura delas é criada
e o termo solar é multiplicado por 1,0 exato (sombra branca). O céu físico **muda** a imagem em
relação ao gradiente analítico (esperado); a aceitação é o ΔE do teste de GPU já existente.

## Passos por preset (`SCHEMAS §3.2`)

| Preset | nuvem | luz | névoa |
|---|---:|---:|---:|
| draft | 24 | 4 | 8 |
| balanced (`medium`) | 48 | 8 | 16 |
| high | 96 | 12 | 32 |
| ultra/capture | 160 | 16 | 64 |

O still (`run_capture_frame`) força os passos máximos independentemente do preset do plano.

## Como medir o custo (GPU, janela de qualidade)

1. `~/hestia-tools/pesado.sh cargo test -p render-service --test atmosphere_gpu -- --ignored --test-threads=1`
   valida a ligação contra a CPU (céu, nuvens no preset `high` e névoa).
2. `examples/frame_bench` (1080p, preset `balanced`, `atmosphere.clouds.density = 0` vs `0.4`)
   com timestamp queries do coordenador: alvo ≤ 2 ms extras por quadro para céu+nuvens+névoa.
   O custo por peça é céu (2 fetch de LUT + disco), nuvens (48×8 amostras full-res no balanced) e
   névoa (16 passos full-res). Meia-resolução da névoa fica como ajuste se o orçamento apertar.

## Testes de CPU

- `atmosphere_link` (lib): tabela de passos por preset, densidade 0 desliga nuvens/névoa, plano
  determinístico (3 execuções), chave de cache estável entre horas, escala `1/π`.
- `tests/atmosphere_naga.rs`: naga dos três shaders novos + `screen.wgsl` lê a sombra no grupo 2
  binding 5 sem grupo novo; uniforme `vec4` = 16 B; `HDR_F16_MAX` literal.
- `tests/atmosphere_gpu.rs` (ignorado): céu vs `bruneton_cpu`, nuvens vs `clouds_cpu::march`
  (high, semente 0) e névoa vs `fog_cpu::fog_sample`.

## Riscos

- A sombra de nuvem do módulo é **1×1** (ponto do chão sob a câmera): aplicada ao sol de toda a
  cena. Um mapa de sombra de nuvem é frente futura.
- O disco solar físico estoura o `Rgba16Float`; é limitado a 65 504 na composição.
- `sky.raw` é `Rgba32Float` full-res (16 B/px) e as nuvens `Rgba32Float` 2× (66 MB a 1080p); a
  contabilidade de VRAM do grafo inclui essas texturas.
