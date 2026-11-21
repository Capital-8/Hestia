# Parecer independente — F1.4 (canal de cena) e F1.6 (sidecar nativo)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`.
- **Branch declarada:** `feat/render-enscape-like` (lida só de `.git/HEAD`; **não há `git` no `PATH`** deste
  ambiente — `git: comando não encontrado` —, então não foi possível provar a branch por comando, diffar contra a
  base nem garantir “specs intocadas” por `git status`).
- **Data do parecer:** 2026-11-21. Snapshot de leitura: **12:00–12:02** (mtime/md5 no §1.1). **F1.4 ainda editava
  `render-core/src/{delta,scene,validate}.rs` durante esta revisão** (mtimes 11:56–11:59): o parecer vale para o
  snapshot declarado; os arquivos de F1.4 não mudaram depois de 11:59:12.
- **Escopo:** cards **F1.4** e **F1.6** de `docs/render/PLANO-F1.md`; `PROTOCOLO §1.4/§1.5/§2/§3.1–§3.3/§6/§7.1/
  §8/§10`, `ARQUITETURA-RUST §3.2–§3.6/§3.8/§6.4/§9`, `CONTRATO-CENA §3.3/§4/§5/§7`. Código lido:
  `crates/render/render-protocol/src/{blob,limits,scene,envelope}.rs`,
  `crates/render/render-core/src/{cache,delta,scene,validate}.rs`,
  `crates/render/render-service/src/{scene_channel,state,buffer,host,security,auth,session,lifecycle,log,main,params}.rs`
  e `crates/render/render-service/tests/{common,snapshot_blob,delta_order,resync,sidecar}.rs`.
- **Limite de escopo:** não editei código, spec, schema nem fixture; **não fiz commit**. A única escrita é este
  arquivo. Os gates foram executados no workspace `crates/render`.
- **Regra de julgamento:** prevalece o documento dono do assunto (`PLANO-F1 §0`), nunca “o código que já existe”.
  Onde o card e o `PROTOCOLO` divergem, o `PROTOCOLO` vence.

<!-- sec-evidence -->
