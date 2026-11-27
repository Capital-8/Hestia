# W46 — ciclo de vida da view Render (abrir, trocar de vista, fechar, reabrir)

**Data:** 2026-11-26 · **Ficha:** W46 · **Estado:** CPU coberta por testes; modo `--ciclo` compilado,
execução no banco de prova fica com o coordenador (precisa de GPU).

## Cenários cobertos no TS (`apps/web/src/render/integracao/cicloRender.test.ts`)

A sessão (`RenderSessionStore`) e o supervisor (`SupervisorRender`) são os reais; só as bordas são
dublês (`PortaRender`, conector, `JanelaEventos`) e o relógio é manual. Os contadores são literais:
processos vivos/gerações, conexões, assinaturas ativas e ouvintes de `pagehide`/`beforeunload`.

| Caso | O que prova |
| --- | --- |
| C1 | abrir → 1º quadro → outra vista → voltar: mesma sessão (1 spawn, 1 conexão), câmera preservada, volta a `preview` |
| C2 | fechar a aba e reabrir: sessão reaproveitada, processo novo, **1** sidecar vivo, 1º quadro chega |
| C3 | 20 trocas de vista + 20 fechar/reabrir: 21 spawns, 21 conexões, 21 assinaturas totais, 0 ouvintes/timers vazados |
| C4a | trocar de projeto com o render aberto: a view fecha, o processo morre e reabrir volta a desenhar |
| C4b | fechar durante `Preparando…` e reabrir antes do encerramento: a corrida não deixa a view presa em `preparing` |

## Bug encontrado e corrigido

`RenderSessionBase.preparar()` anulava `this.primeiraFrame` incondicionalmente ao fim do preparo.
Se a view fosse fechada durante `Preparando…` e reaberta na mesma volta (C4b), o preparo antigo
terminava depois do novo e zerava o sinal **novo**; o `preview` do 1º quadro chegava, mas o sinal
já não existia e a UI ficava em `Preparando…`. Agora só anula se o sinal ainda for o daquele
preparo (`if (this.primeiraFrame === sinal) this.primeiraFrame = null`), em
`apps/web/src/render/session/storeBase.ts`.

## Banco de prova (`banco_previa --ciclo N`)

Alterna processo novo (cena completa) e reconexão no MESMO processo com `hello.resume` (sem
reenviar cena/settings); a reconexão fecha com `bye`, como o app ao fechar a aba. Mede o tempo até
o 1º quadro em cada ciclo e sai com código ≠ 0 se algum passar de 10 s.

```
cargo run --release -p render-service --example banco_previa -- <pasta exportada> --ciclo 10 [--saida ciclo.json]
```

## Fora do escopo / riscos

- Não roda GPU aqui; o coordenador confirma no banco de prova que todos os ciclos recebem quadro.
- Nenhuma mudança em ordem de passes, contrato de cena/protocolo ou `params.rs`.
