# Relatório HTML

Suplemento de exemplo do Hestia (runtime `script`, id `dev.hestia.relatorio-html`) que lê o modelo com
`ctx.model.read()` e gera um **relatório HTML** com:

- total de elementos, níveis (nome, id, elevação em metros);
- contagem de elementos por `kind`.

O arquivo é entregue **pelo seletor do usuário** com `ctx.fs.save(nome, html, 'text/html')` — no navegador usa
File System Access quando disponível e cai para download; no desktop usa o diálogo nativo e escrita atômica. O
script nunca escolhe um caminho do disco e todo o texto vindo do projeto é escapado antes de entrar no HTML.

## Permissões

| Permissão | Por que é necessária |
|---|---|
| `model.read` | ler níveis e elementos (`ctx.model.read()`) |
| `io.file` | salvar o HTML escolhido pelo usuário (`ctx.fs.save`) |
| `ui.commands` e `ui.ribbon` | expõem o comando **Gerar relatório HTML** na busca e na aba Suplementos |

## Como funciona

1. Confere `ctx.model?.read` e `ctx.fs?.save` (concessão parcial pode faltar uma delas) e devolve uma mensagem clara.
2. Lê a cópia imutável do projeto e monta o HTML; `escHtml` evita injeção de HTML a partir de nomes do projeto.
3. `ctx.fs.save('relatorio-<projeto>.html', html, 'text/html')` fatia em blocos de 2 MiB no Worker e usa
   `saveBegin`/`saveChunk`/`saveEnd` no host; se o usuário cancelar no seletor, lança `cancelled` e o handler
   responde "Gravação cancelada".
4. Devolve `{ title, message }` com o nome final do arquivo.

Limites de `ctx.fs`: 512 MiB por arquivo e bloco de até 8 MiB (`save` usa blocos de 2 MiB). Para gerar um arquivo
direto por um exportador (até 64 MiB, sem seletor de destino) veja `plugins-exemplo/exportar-ingetrazo/` e
`plugins-exemplo/csv-paredes/`. Guia completo: `docs/plugins/13-guia-plataforma.md` §3 e §10.2.

## Validar e empacotar

```bash
npm run suplementos:empacotar -- --validar relatorio-html
npm run suplementos:empacotar -- relatorio-html
```

O pacote sai em `plugins-exemplo/dist/relatorio-html.hestiapkg`. No Hestia: **Suplementos > Gerenciar suplementos >
Instalar suplemento (.hestiapkg)** (ou **Instalar de uma pasta**), conceda `model.read`, `io.file`, `ui.commands` e
`ui.ribbon` e use **Gerar relatório HTML**.
