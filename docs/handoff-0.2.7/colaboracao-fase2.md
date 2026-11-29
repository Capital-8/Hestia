# Frente: colaboração em tempo real, fase 2

**Branch base:** `integracao/0.2.7` (sub-branch `colaborar/fase2-027`). Porta 4840.
**Leia:** `docs/retomada-colaborar-p2p.md`, `docs/retomada-2026-11-19.md` e `apps/web/src/collab/*` (`session.ts`, `p2p.ts`, `webrtc*.ts`, `transport.ts`, `tokens.ts`), `desktop/src-tauri/src/collab.rs`.

## Estado (entregue na 0.2.6, marcado como experimental)
WebSocket (rede local, IP e porta, relay `wss://` opcional), servidor WebSocket embutido no desktop (porta 41730), convite P2P por código de oferta/resposta (WebRTC, STUN público), sala de espera, papéis editor/visualizador, bloqueio por elemento, desfazer por autor, presença. Testes com transportes simulados.

## Pendências
1. **Teste real com 2 computadores** (P2P por código e por relay). Sem isso o P2P é só teórico. Preparar um roteiro passo a passo para o dono.
2. **Rust do desktop** (`collab.rs`, `biblioteca.rs`): nunca compilou nesta máquina; confirmar no CI e corrigir.
3. **Relay mínimo:** servidor WebSocket que só repassa mensagens (sem guardar projeto), em Node ou Rust, com README e um exemplo de implantação; o campo `wss://` já existe na interface. Defina limites (tamanho de quadro, taxa, salas).
4. **Reconexão e offline:** hoje exige conexão; definir o comportamento ao cair e voltar.
5. **Segurança:** revisar tokens (assinatura é determinística e síncrona), expiração de convites, revogação, e o que o relay vê.
6. **Desempenho:** o overlay de presença assina o `previewTick` mesmo com a colaboração desligada; separar componente externo (só o modo) do corpo.

## Divisão de modelos
Roteiro de teste, README do relay, textos e testes com casos definidos: Haiku. Reconexão, relay e revisão de segurança: Sonnet.
