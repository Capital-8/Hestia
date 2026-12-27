# Cotas por lado — ação contribuída + ação do host

Exemplo de **suplemento de script** que faz os dois lados do canal de ações:

- **publica** uma ação headless no catálogo do host: `com.exemplo:cotas.lado` (`contributes.actions[]`);
- **chama** uma ação do host: `ctx.actions.run('cotas.automaticas', { levelId, lados, offset?, espacamento? })`;
- e oferece um comando de faixa com **diálogo** que mostra o mesmo lote na **prévia obrigatória**.

## Dois caminhos, o mesmo lote

1. **Ação contribuída** — outro agente ou suplemento chama `com.exemplo:cotas.lado` com `levelId`, `lados`, `offset` e
   `espacamento`. O handler `cotasPorLado` chama `cotas.automaticas` e devolve `{ commands }`; quem chamou segue o fluxo de
   ensaio → prévia → Aplicar.
2. **Comando da faixa** — **Cotas por lado...** abre o diálogo `parametros` (lado e afastamento da primeira camada). O
   handler `aplicar` chama o **mesmo** `cotasPorLado` e embrulha o resultado em `{ proposal: { label, commands, note } }`,
   então o usuário vê a prévia e decide. Nada é gravado antes do clique.

Se o nível não tiver paredes/aberturas, o comando devolve uma mensagem comum em vez de uma proposta vazia. O lote entra
como **um** passo de Desfazer.

## Permissões e fluxo

| Permissão | Por quê |
|---|---|
| `model.read` | Ler o projeto (nível padrão) e base de `actions.*`. |
| `actions.docs` | Executar a ação do host `cotas.automaticas` (grupo `docs`). |
| `actions.contribute` | Publicar `cotas.lado` no catálogo como `com.exemplo:cotas.lado`. |
| `ui.commands` / `ui.ribbon` | Publicar o comando e o botão da faixa. |
| `ui.dialogs` | Abrir o diálogo `parametros`. |

O usuário concede um subconjunto. Sem `actions.docs`, a chamada a `cotas.automaticas` falha com
`PermissionDeniedError`; sem `actions.contribute`, a ação não entra no catálogo (e o manifesto nem valida sem
`model.read`). O host revalida os parâmetros pelo JSON Schema de `contributes.actions[].params` antes de executar.

## Empacotar

```
npm run suplementos:empacotar -- plugins-exemplo/cotas-por-lado
```

Saída: `plugins-exemplo/dist/cotas-por-lado.hestiapkg`.
