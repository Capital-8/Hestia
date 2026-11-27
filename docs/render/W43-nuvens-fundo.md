# W43 — nuvens montadas em segundo plano + cache de pipelines do Vulkan

**Data:** 2026-11-26 · **Ficha:** W43 · **Medição de origem:** banco de prova (projeto real, RX 580/RADV)
**Estado:** CPU implementada e testada; janela de GPU e medição no banco de prova com o coordenador.

## Problema medido

Depois da W41 (ruído em disco), a 1ª abertura (sem arquivo) publicava o 1º quadro em 0,4 s e
travava **2,7 s** logo depois, quando o job de ruído terminava e o `CloudsGpu` era montado; a 2ª
abertura (ruído quente) levava **2,9 s** no 1º quadro. O custo era a criação síncrona dos pipelines
de compute das nuvens (`render-atmosphere/src/clouds.rs`) + bind groups + texturas + upload de
8,5 MiB, feita no laço da prévia.

## O que mudou

- `render-atmosphere/src/cloud_gpu_job.rs` (novo): `CloudsGpuJob` monta o `CloudsGpu` numa thread
  com `wgpu::Device`/`wgpu::Queue` clonados (handles `Send + Sync`); `poll()` devolve
  **pendente/pronto/falhou** sem bloquear e `wait()` só a captura usa. `plan_cloud_gpu` é a decisão
  pura do quadro (`spawn`/`install`/`wait`) — `wait` **nunca** é verdadeiro na prévia.
- `render-atmosphere/src/clouds.rs`: `CloudsGpu::from_fields_cached` (os pipelines aceitam
  `cache`); `new`/`from_fields` continuam iguais (cache `None`).
- `render-service/src/atmosphere_link.rs`: quando o ruído fica pronto (cache lido na abertura ou
  thread da W41) a prévia dispara o `CloudsGpuJob` em vez de montar no quadro; o job é consultado a
  cada quadro e o passe é instalado quando chega. O **1º quadro da prévia continua sem nuvens**
  (W41) e nenhum quadro espera. O still monta/captura sincronamente (bloqueia só ali, W32). Desligar
  as nuvens descarta um job em andamento.
- `render-raster/src/pipeline_cache.rs` (novo): arquivo
  `$XDG_CACHE_HOME/hestia/render/pipelines/<adaptador>-<driver>.bin` (ou `~/.cache/...`; sem
  variáveis, sem cache). Cabeçalho de 32 B com magic `HESTPC01`, versão 1, hash FNV-1a do par
  `(adaptador, driver)`, tamanho e hash do blob do driver. Gravação atômica `.part` + `rename` no
  `Drop` do dispositivo (fim da sessão); qualquer falha de E/S só desliga o cache.
- `render-raster/src/gpu.rs`: pede `Features::PIPELINE_CACHE` **só** quando o adaptador a oferece e
  cria o `wgpu::PipelineCache` (`fallback: true`) com o blob do adaptador/driver; `pipeline_cache()`
  expõe o handle. Sem a feature, comportamento de hoje.
- Cache usado em: nuvens (`clouds.rs`), céu + tabelas do Bruneton + oclusão do sol + captura do IBL
  (`sky_gpu.rs`/`tables_gpu.rs`), nuvens montadas no still e nas composições da atmosfera
  (céu/névoa/irradiância de `atmosphere_link.rs`). Os demais passes do grafo (raster, pós, GI,
  sombras, DDGI) ainda criam pipelines com `cache: None`; adotar o mesmo handle neles é mecânico e
  não muda contrato.

Ordem canônica de passes, contratos de cena/protocolo e `params.rs` **não mudam**.

## Abertura (prévia)

1. 1º quadro: céu físico sem nuvens, sem upload/compilação (W41).
2. Ruído pronto (cache em disco ou `CloudNoiseJob`) ⇒ `CloudsGpuJob` numa thread (pipelines, bind
   groups, texturas e upload). A prévia publica quadros sem nuvens enquanto o job não chega.
3. Job pronto ⇒ instala; o fade de 0,5 s da W41 continua valendo quando a 1ª geração fecha.
4. Falha da thread ⇒ o passe não instala; a prévia recomeça a carga do ruído no quadro seguinte
   (excepcional, nunca trava).

## Determinismo

O arquivo de pipelines só acelera compilação — não muda bytes de saída. O cache de ruído (W41)
continua guardando os bytes exatos da geração. Um arquivo de outro adaptador/driver é recusado pelo
hash do cabeçalho (nunca chega ao driver). A montagem em thread não influencia a cena: ao instalar,
o `CloudsGpu` é idêntico ao criado no caminho síncrono.

## Testes de CPU (valores literais)

`cargo test -p render-raster --lib` — `pipeline_cache`:

- cabeçalho: magic `HESTPC01`, versão 1, 32 B, offsets 8/12/20/24, payload de 4 B;
- nome do arquivo: `AMD Radeon RX 580 (RADV POLARIS10)` + `radv` → `amd-radeon-rx-580-radv-polaris10-radv.bin`;
  `NVIDIA GeForce RTX 4070` + `NVIDIA 550.54.14` → `nvidia-geforce-rtx-4070-nvidia-550-54-14.bin`;
  vazio → `desconhecido-desconhecido.bin`; `llvmpipe (LLVM 18.1)` + `Mesa` → `llvmpipe-llvm-18-1-mesa.bin`;
- pasta: `/var/cache/ana/hestia/render/pipelines`, `/home/ana/.cache/hestia/render/pipelines`, vazio/relativo cai
  no HOME, sem ambiente ⇒ `None`;
- recusa outro adaptador/driver (`OtherDevice`), truncado (`have = 20`, `need = 32`; payload `15/16`), magic
  (`XESTPC01`), versão 2 ≠ 1 e payload corrompido; gravação atômica sem `.part`, arquivo alheio intacto e
  leitura de volta com os mesmos bytes; E/S sob arquivo devolve `Io` sem pânico.

`cargo test -p render-atmosphere --lib` — `cloud_gpu_job`:

- estados do canal: sem envio → pendente; envio de `42` → pronto; canal fechado → falhou; `wait` devolve `7`;
- `plan_cloud_gpu`: prévia com job pendente ⇒ `{spawn:false, install:false, wait:false}`; still com job pendente ⇒
  `wait:true`; ruído pronto sem job ⇒ `{spawn:true}`; job pronto ⇒ `{install:true}`; falha na prévia ⇒ nada
  (recomeça), no still ⇒ espera.

## Conferência na GPU (coordenador)

- **1ª abertura (sem cache de ruído)** e **2ª abertura (ruído quente)**: 1º quadro ≤ 1 s nas duas e
  **nenhum intervalo > 100 ms** depois (o pico de 2,7 s da montagem não pode existir).
- `cargo test -p render-service --test atmosphere_naga` valida o WGSL na CPU.
- Visual: nuvens entram com o fade de 0,5 s já validado na W41, sem "pop"; still sai com nuvens
  completas; nenhum quadro preto.
- Conferir que `~/.cache/hestia/render/pipelines/<adaptador>-<driver>.bin` aparece ao fechar a
  sessão; apagar o arquivo, trocar o adaptador (llvmpipe) e corromper o cabeçalho não podem derrubar
  a sessão (só perdem a aceleração).

## Decisões deixadas em aberto (3 linhas)

1. O cache de pipelines cobre nuvens, céu e as composições da atmosfera (construídas no mesmo ponto);
   os outros passes ficam documentados acima para uma frente mecânica posterior.
2. O arquivo é gravado no `Drop` do `PipelineCacheStore` (fim da sessão), o único ponto com todos os
   pipelines compilados; não há gravação por quadro.
3. Falha da thread de montagem recomeça do ruído em vez de montar no quadro da prévia — preserva a
   regra de nunca bloquear; o still tem o caminho síncrono de reserva.
