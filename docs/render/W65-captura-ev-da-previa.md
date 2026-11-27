# W65 — captura com o EV exibido pela prévia

**Estado:** implementado em CPU (sem GPU nesta frente). **Ficha:** W65 (2026-11-27). **Contrato:** só aditivo
(nenhum campo de fio mudou; o EV viaja no mesmo caminho interno do instantâneo de nuvens da W31).

## Causa

A captura media o EV da auto-exposição na **primeira** amostra (`ExposureFrame::Still { frozen_ev: None }`,
`fresh = 1`, sem histórico). A prévia exibe o EV já adaptado e medido em quadros convergidos (TAA/DDGI/SSR e,
na captura, sombra RT + preset `capture` mudam o HDR). Esse primeiro quadro não convergido mede outro
`log2_mean`; o EV congelado a partir dele fica até ~0,25 EV acima do exibido, o que escurece a captura
(~5,5 % em sRGB num cinza de 0,18; a cena real de interior medida pelo dono deu 124,8 → 105,1/255).

## Correção

- `FrameGraph::preview_exposure_ev()` guarda o último EV que a **prévia** aplicou (lido do mesmo
  `exposure` result que o tonemap usa, síncrono ou pelo anel W33c). No caminho assíncrono ele é a última
  amostra pronta (latência de ~1–2 quadros do W33c); com a prévia convergida, é o mesmo EV exibido — a
  alternativa seria bloquear o clique esperando a GPU, que a W32/W33c evitam de propósito.
- `PreviewRenderer::exposure_ev()` → `session` → `ActiveJob::start_with_preview(request, …, clouds, ev)` →
  `GpuStillRenderer::new_with_exposure_ev` → `set_capture_exposure_ev`.
- `begin_capture` congela esse EV antes da 1ª amostra (`capture_frozen_ev`: pedido > prévia; modo manual não
  congela; NaN/inf ignorados). Sem prévia nem pedido, a captura segue medindo a 1ª amostra (comportamento
  anterior). No mesmo grafo (exemplo `cena_still`), o fallback é o último EV da prévia.
- `capture_sample` nunca troca o EV congelado pelo medido do quadro (`next_capture_ev`).
- A failed `exposure` compute segue rodando (contrato de passes), mas a cópia para o uniform do tonemap é
  pulada, como já acontecia com `frozen_ev = Some(..)`.

## Portão (GPU — coordenador)

`examples/cena_still` na cena real: `captura.png` com luminância média a **±3 %** de `previa.png`
(base 124,8/255 na cena1). O EV impresso de prévia e captura deve ser o mesmo (`−1,34` é literal de teste,
não da cena). Efeitos (TAA/GI/SSR/RT) continuam convergindo pela acumulação da captura; a parte visual de
nitidez é da W62, que **não** foi tocada aqui.

## Testes CPU

- `frame_graph::tests::ev_da_captura_vem_da_previa_e_manual_nao_congela` — precedência pedido > prévia,
  manual, NaN/inf, e o congelado não é sobrescrito.
- `frame_graph::tests::captura_com_ev_da_previa_fica_a_tres_por_cento_da_previa` — literais independentes:
  prévia (HDR 0,18) EV **−1,34** ⇒ sRGB **0,7515057** (191,63/255); 1ª amostra 0,25 EV mais clara
  (0,21405728) ⇒ EV **−1,09** ⇒ **0,7100188** (181,05/255), **5,52 %** fora; com o EV da prévia, desvio 0.

## Conflito com a W62

A W62 (em andamento) mexe nos mesmos arquivos (`frame_graph.rs`, `job/still.rs`, `capture_refine.rs`). Esta
frente só acrescenta campos/funções com prefixo W65 e não altera os caminhos estocásticos da captura; o
merge precisa manter tanto `FrameOptions::capture` (W62) quanto `capture_exposure_ev`/`preview_exposure_ev`
(W65). Nenhum arquivo da W62 foi criado ou editado aqui.
