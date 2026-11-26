# W41 — abertura da prévia em ≤ 1 s com nuvens (cache de ruído + 1º quadro sem bloquear)

**Data:** 2026-11-26 · **Ficha:** W41 · **Medição de origem:** banco de prova W38 (projeto real)
**Estado:** CPU implementada e testada; janela de GPU e medição no banco de prova com o coordenador.

## Problema medido

No banco de prova W38, com o projeto real, o **1º quadro da prévia levava 5,4 s com nuvens** e
0,35 s sem nuvens. O custo estava em dois pontos do caminho síncrono do primeiro quadro:

1. `cloud_noise_cpu::production_fields()` gera a forma 128³ + detalhe 32³ + curl 128² (~1,8 s de
   CPU, ~8 MiB) dentro de `CloudsGpu::new`, chamado por `AtmosphereLink::ensure_clouds` no
   `encode_sky` do primeiro quadro;
2. o cache por direção (1024² octaédrico, 4 passadas de acumulação) só começa depois disso.

## O que mudou

- `render-atmosphere/src/cloud_noise_cache.rs` (novo): formato do arquivo, hashes, leitura,
  gravação atômica, pasta XDG e a thread de carga/geração (`CloudNoiseJob`).
- `render-atmosphere/src/cloud_noise.rs`: `CloudNoise::from_fields` (produção) mantém `new` para
  ferramentas/testes.
- `render-atmosphere/src/clouds.rs`: `CloudsGpu::from_fields` recebe os volumes prontos.
- `render-service/src/atmosphere_link.rs`: na abertura lê o cache em disco (abertura morna) ou
  dispara a thread (abertura fria); a prévia **não espera** o ruído e publica o céu sem nuvens; o
  still espera como antes (W32); fade de entrada de 0,5 s quando a primeira geração fecha.
- `render-service/src/shaders/atmosphere_sky_compose.wgsl`: `cloud_fade` no uniforme (144 B) —
  `mix(céu, céu·T + L, fade)`.
- `render-service/src/preview_render.rs`: teto de convergência da prévia de 180 → 300 quadros com a
  mesma chave (o ruído agora gasta ~1,8 s em paralelo; o fade precisa de ~30 quadros).
- `render-service/tests/atmosphere_naga.rs`: span do `ComposeFrame` 128 → 144 B (campo aditivo).
- `render-service/tests/atmosphere_gpu.rs`: o teste de prévia chama `prepare_clouds` antes do laço
  (o ruído agora é assíncrono); só muda o preparo, não o critério.
- `docs/render/W41-abertura.md` (este arquivo).

Ordem canônica de passes, contratos de cena/protocolo e `params.rs` **não mudam**.

## Cache em disco

Pasta: `$XDG_CACHE_HOME/hestia/render/cloud-noise/` (se `XDG_CACHE_HOME` for absoluto e não
vazio) ou `$HOME/.cache/hestia/render/cloud-noise/`; sem nenhum dos dois, gera sem cache.
Arquivo único `cloud-noise.bin` com os três volumes na ordem forma → detalhe → curl.

Cabeçalho de 56 B, tudo little-endian:

| Offset | Bytes | Campo |
|---|---|---|
| 0 | 8 | magic `HESTCN01` |
| 8 | 4 | versão (`CACHE_VERSION = 1`) |
| 12 | 4 | lado da forma (128) |
| 16 | 4 | lado do detalhe (32) |
| 20 | 4 | lado do curl (128) |
| 24 | 8 | hash FNV-1a dos parâmetros (tamanhos, sementes, frequências, pesos, contraste, oitavas, curl) |
| 32 | 8 | hash FNV-1a do gerador (fonte de `cloud_noise_cpu.rs`; é o "shader de geração" desta implementação) |
| 40 | 8 | bytes do payload (8 552 448) |
| 48 | 8 | hash FNV-1a do payload |

Leitura recusa magic/versão/tamanhos/hashes diferentes, arquivo truncado e payload corrompido.
Versão/hash diferente ou arquivo ilegível ⇒ **regenera e sobrescreve** com
`cloud-noise.bin.part` + `rename` (atômico). Em qualquer erro a única remoção é o `.part` da
própria pasta; nada fora dela é tocado e o processo nunca cai por E/S.

## Abertura (prévia)

1. `AtmosphereLink::new` tenta ler o cache **na thread principal** (8,5 MB, dezenas de ms). Se o
   arquivo existe e confere, os volumes ficam prontos sem gerar; senão uma thread carrega/gera e
   grava o cache para a próxima abertura.
2. Enquanto o resultado não chega, `ensure_clouds` não cria o passe de nuvens: a prévia publica o
   céu físico sem nuvens. `cloud_settling()` continua verdadeiro, então o gate de 60 Hz segue
   renderizando até tudo convergir (sem travar a publicação do 1º quadro). Mesmo com o cache já
   lido, o passe só é instalado **a partir do 2º quadro**: upload das texturas e compilação dos
   pipelines de nuvens nunca caem no 1º quadro, que já saiu por `tick` antes do 2º.
3. Quando o ruído chega, o passe é criado (upload de 8,5 MB) e o cache por direção começa a fechar;
   as texturas neutras (radiância 0, transmitância 1) não aparecem.
4. Quando a primeira geração do cache fecha, o fade de entrada é armado:
   `cloud_open_fade(t) = clamp(t / 0,5 s, 0, 1)`, linear. Em ≤ 0,5 s as nuvens estão plenas.

O still não passa pelo fade (`fade = 1,0`) e continua esperando ruído + cache fecharem, como na
W32 — a captura nunca sai com nuvens pela metade.

## Determinismo

O arquivo guarda os bytes exatos que `CloudNoiseFields::generate()` produz (FNV do payload e
comparação byte a byte no teste de CPU). Carregado ou gerado, a GPU recebe os mesmos bytes e a
referência em CPU lê os mesmos volumes; a captura não muda de resultado entre a 1ª e a 2ª abertura.

## Testes de CPU (valores literais)

`cargo test -p render-atmosphere --lib` (122 testes, 0 falhas):

- cabeçalho: magic `HESTCN01`, versão 1, 56 B, lados 128/32/128, payload 8 552 448 B, offsets fixos;
- gravação atômica: nenhum `.part` sobra, arquivo alheio na pasta fica intacto, sobrescrita atômica;
- carga × geração: hashes e bytes idênticos (`8 552 448` B);
- recusa: truncado (`have = 100`, `need = 8 552 448`), versão 2 ≠ 1, magic, tamanhos `[64, 32, 128]`,
  hash de parâmetros velho e payload corrompido;
- pasta: `/var/cache/user/…`, `/home/ana/.cache/…`, vazio/relativo cai no HOME, sem ambiente ⇒ `None`;
- falha de E/S (caminho sob arquivo) devolve `Io` sem pânico.

`cargo test -p render-service --lib` (214 testes, 0 falhas) inclui o fade: `0,125 s → 0,25`,
`0,25 s → 0,5`, `0,5 s → 1,0`, `≥ 0,5 s → 1,0`, `≤ 0 → 0`, still sempre `1,0`; uniforme 144 B.
O teste do teto do gate passa a fixar 300 quadros (W32 + W41).

## Decisões deixadas em aberto (3 linhas)

1. Arquivo único `cloud-noise.bin` na pasta (sem nome por hash): o cabeçalho já carrega
   versão/hashes e a regeneração atômica substitui o antigo — menos lixo e um só caminho de leitura.
2. O "shader de geração" desta implementação **é o módulo Rust** `cloud_noise_cpu.rs`; o hash cobre
   a fonte inteira (inclusive testes), então qualquer mudança nela invalida o cache — conservador
   de propósito.
3. `XDG_CACHE_HOME` só vale se absoluto (exigência da especificação XDG); valor relativo cai em
   `~/.cache` para nunca gravar dentro do worktree.

## Conferência na GPU (coordenador)

- 1ª abertura (sem cache): 1º quadro ≤ 1,5 s; 2ª abertura (cache quente): 1º quadro ≤ 1 s — medir
  no `banco_previa` (W38) com o projeto real, nuvens ligadas.
- Conferir visualmente o fade de ≤ 0,5 s (sem "pop") e o still com nuvens completas.
- Conferir que o arquivo aparece em `~/.cache/hestia/render/cloud-noise/` depois da 1ª abertura e
  que apagar/invalidar o arquivo volta a gerar sem derrubar a sessão.
- `cargo test -p render-service --test atmosphere_naga` valida o WGSL da composição na CPU.
