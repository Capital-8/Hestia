# Desvios técnicos da F1.7 (dispatch do serviço)

Registro pedido pela revisão `docs/render/reviews/REVISAO-F1.7.md` (A1/M1). Fica fora de
`docs/render/DESVIOS.md` porque a tarefa de correção proíbe editar `docs/render/**`; o dono da
F1.7 pode mover as linhas para o arquivo canônico.

| ID | Desvio | Por que | Fase / dono |
|---|---|---|---|
| `DV-F17-01` | **Teto de 20/s + debounce de 80 ms de `render.settings.set` não tem remetente em Rust.** `HostSettingsPacer::try_send(change_id, changed_at, now)` implementa a regra e **consome** a mudança (o mesmo `change_id` não é reenviado), mas quem envia settings é o supervisor TS (`apps/web/src/render/supervisor.ts`, F1.8), fora do escopo desta fatia. | O backend aplica o último (correto); o limite é do host (`PROTOCOLO §3.5/§6.1`). A semântica antiga (`may_send` por `changed_at`) reenviava o mesmo objeto a cada 50 ms e foi removida. | F1.8 · SUPERVISOR |
| `DV-F17-02` | **Job do `still` é um placeholder até a F1.11.** Um `render.still.request` com pins/capacidades válidos abre o job (`Dispatch::begin_job`), responde `render.job.accepted` (agora com `id`/`re`), bufferiza deltas e termina no `render.cancel` (`cancelled`), aplicando o buffer no terminal. **Queda de conexão também é terminal** (`End::Closed`/`begin_connection` chamam `Dispatch::abort_job`, `A1-RR`): o job não sobrevive ao socket, então a reconexão não herda `busy` nem recusa o snapshot do resume. | Sem renderer na F1.7, mas o card exige `busy` e o buffer de delta no caminho real; o gancho (`begin_job`/`finish_job`) fica pronto e testado pelo fio. `render.job.progress`/`done` entram na F1.11. Na queda não há peer para receber o `resync` do terminal; se o buffer não aplicar, a cena fica atrás e o próximo delta do host recebe `base_revision_mismatch`, como no `L8`. | F1.11 · RENDER |
| `DV-F17-03` | **`snapshot.overrides` não é o dono do mapa, mas deixa de ser payload morto.** O dono é o `OverrideStore` do `Dispatch`; ao aplicar um snapshot, `Dispatch::adopt_snapshot_overrides` semeia no store os overrides do projeto **sem sobrescrever** o que o host já aplicou (o host vence), e reespelha `SceneState`. | Duas verdades para o mesmo dado (`M2`); `CONTRATO-CENA §3.1/§5.3` mantém o campo no snapshot por compatibilidade e `§3.10` o descreve como override do projeto. | decisão da F1.7 · RENDER |

## Correções da re-revisão (`REVISAO-F1.7 §7`)

- **`A1-RR` (alto):** job não sobrevive à queda do socket. `run_connection` encerra o job no
  `End::Closed` e `Dispatch::begin_connection(scene, now)` chama `abort_job` como cinto de
  segurança. Prova de fio: `sidecar.rs::job_ativo_nao_sobrevive_a_queda_do_socket` (job aberto →
  queda → reconexão → `render.job.accepted` no still novo, sem `busy`).
- **`L6` (baixo):** `render.job.accepted` leva `id = jobId` e `re = id` do pedido quando existe.
- **`L7` (baixo):** `snapshot.overrides` vira consumidor real (`OverrideStore::adopt`); teste
  `settings_invalid.rs::snapshot_semeia_overrides_sem_sobrescrever_o_host`.
- **`L8` (baixo):** falha ao aplicar o buffer no terminal vira `render.job.error` coerente
  (`invalid_scene`/`stale_scene`/`asset_missing`/`scene_limit`) com o `resync` no `detail`, no
  lugar de `cancelled`. Prova de fio: `sidecar.rs::terminal_com_delta_invalido_propaga_erro_no_fio`.
- **`L3`/`L4`/`L9` (baixo):** asserções de precedência dos pins (`busy → cena → câmera →
  settingsRev → settingsHash`), de `re` ausente em erro sem `id`, de `re` em `overrides.state` e
  de `seq` consumido sem `ack` em `camera.mode`/`event.connection`
  (`settings_invalid.rs::precedencia_dos_pins_e_settings_hash`,
  `sidecar.rs::pins_antes_dos_settings_e_notificacoes_do_1_1_nao_recebem_ack`).
- **`A1` (alto) segue `DV-F17-01`:** nenhum remetente de produção foi inventado; o supervisor TS
  (F1.8) continua o dono do envio de settings.

