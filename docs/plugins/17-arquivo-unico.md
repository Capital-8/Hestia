# Plugin de arquivo único (`.js`/`.mjs` → `.hestiapkg`)

Fluxo de autoria mínima para a Onda 4: um único arquivo JavaScript com módulo ES, com o manifesto JSON num comentário
no topo, vira um `.hestiapkg` instalável por um comando. Reutiliza o mesmo validador do app (`validateManifestAny` +
`validarArquivos`) e o mesmo empacotador (`@hestia/io` `createZip`), sem dependências novas. Implementação em
`sdk/arquivoUnico.ts` e CLI em `scripts/suplementos-unico.mts`.

## Formato adotado

O arquivo precisa começar (ignorando BOM/espaços em branco) com um bloco de comentário `/* @hestia-plugin ... */`
contendo o manifesto JSON; o restante do arquivo é o código do plugin (o `entry` do pacote).

```js
/* @hestia-plugin
{
  "id": "com.exemplo.meu",
  "name": "Meu plugin",
  "version": "1.0.0",
  "description": "Conta os elementos do modelo.",
  "author": "Seu nome",
  "license": "MIT",
  "capabilities": ["model.read", "ui.commands", "ui.ribbon"],
  "contributes": {
    "commands": [
      {
        "id": "ola",
        "title": { "pt": "Contar elementos", "en": "Count elements" },
        "run": { "type": "handler", "ref": "ola" }
      }
    ],
    "ribbon": {
      "panels": [
        {
          "id": "principal",
          "title": { "pt": "Meu plugin", "en": "Meu plugin" },
          "items": [{ "command": "ola", "size": "large", "icon": "component" }]
        }
      ]
    }
  }
}
*/
export async function ola(ctx) {
  if (!ctx.model?.read) {
    return { message: { pt: 'Falta a permissão "Ler o modelo".', en: 'The "Read the model" permission is missing.' } };
  }
  const projeto = await ctx.model.read();
  const total = Object.keys(projeto.elements).length;
  return {
    title: { pt: 'Contagem', en: 'Count' },
    message: { pt: `O projeto tem ${total} elemento(s).`, en: `The project has ${total} element(s).` },
  };
}
```

### Variantes aceitas

- Comentário de linha no topo — a primeira linha é `// @hestia-plugin` e as linhas seguintes (também `// ...`) trazem o
  JSON:

  ```js
  // @hestia-plugin
  // { "id": "com.exemplo.linhas", "capabilities": ["model.read"] }
  export async function ola() { return 'ok'; }
  ```

- Bloco com a decoração clássica de `*` no início de cada linha (`/*\n * @hestia-plugin\n * { ... }\n */`).

O marcador `@hestia-plugin` precisa estar na primeira linha não vazia do comentário; o JSON vem depois dele na mesma
linha ou nas linhas seguintes. O código vem depois do fechamento do comentário e não pode ser vazio.

### Campos preenchidos automaticamente

Se ausentes no JSON:

| Campo | Valor assumido |
|---|---|
| `manifestVersion` | `2` |
| `hestiaApi` | `"1.0"` |
| `runtime` | `"script"` |
| `entry` | `"main.js"` |
| `version` | `"1.0.0"` |
| `name` | título derivado do último segmento do `id` (ex.: `com.exemplo.contador-de-portas` → `Contador De Portas`) |

`id`, `capabilities` e `contributes` (quando há contribuições) seguem as regras do manifesto 2.0
([10-referencia-da-api.md](10-referencia-da-api.md)). O arquivo único é sempre um script de módulo ES: por isso os
campos reservados abaixo são recusados se vierem com outro valor:

- `runtime` diferente de `"script"` (para `declarative`/`external`, use o empacotador de pasta);
- `entry` diferente de `"main.js"` (o código do arquivo sempre é salvo como `main.js` no pacote);
- `manifestVersion` diferente de `2`.

O JSON passa pelo `validateManifestAny` do SDK e o resultado é o manifesto normalizado (campos desconhecidos são
descartados, defaults de `limits`/`dataSchema` são preenchidos). Em seguida os arquivos gerados passam por
`validarArquivos`, que também acusa handlers citados no manifesto que não existem no código (`[handler_missing]`).

### Saída do empacotamento

O pacote contém exatamente dois arquivos:

- `manifest.json` — manifesto 2.0 normalizado e validado;
- `main.js` — o código após o bloco de comentário.

O ZIP é gerado com data fixa (`1980-01-01T00:00:00Z`), então a mesma fonte produz sempre os mesmos bytes.

## SDK (`sdk/arquivoUnico.ts`)

Módulo puro, sem `node:fs` — funciona também em navegador/Worker:

```ts
import {
  lerPluginArquivoUnico,
  arquivosDoPluginUnico,
  empacotarPluginUnico,
  ArquivoUnicoError,
} from './sdk/arquivoUnico.ts';

const { manifest, codigo } = lerPluginArquivoUnico(fonte); // lança ArquivoUnicoError legível
const arquivos = arquivosDoPluginUnico(fonte);             // ZipEntryData[] (manifest.json + main.js)
const bytes = empacotarPluginUnico(fonte);                 // Uint8Array do .hestiapkg
```

Erros lançados (`ArquivoUnicoError`) explicam em português o que corrigir: bloco ausente/sem fechamento, JSON
inválido, manifesto que não é objeto, campo reservado errado, manifesto recusado pelo validador (com o código técnico
entre colchetes, ex.: `[unknown_capability]`), código ausente, import/export estático de caminho relativo
(`./`/`../`, que não teria como resolver dentro do pacote de um arquivo só) e handler citado inexistente.

## Comando de validação/empacotamento

O `package.json` não ganhou um atalho novo (para não misturar mudanças de scripts do repositório); use `vite-node`
diretamente:

```bash
# só valida (não grava nada); sai com código 1 e mensagens legíveis se houver erro
npx vite-node scripts/suplementos-unico.mts -- meu-plugin.js --validar

# grava padrão: <pasta do arquivo>/dist/<id>.hestiapkg
npx vite-node scripts/suplementos-unico.mts -- meu-plugin.js

# grava em outro caminho (a pasta é criada se não existir)
npx vite-node scripts/suplementos-unico.mts -- meu-plugin.js --saida dist/meu-plugin.hestiapkg
```

O resumo impresso traz `id`, `versão`, `capabilities`, arquivos e tamanho do pacote; `--validar` informa que o pacote
não foi gravado. Opções desconhecidas, arquivo inexistente e erros de formato saem com código `1`.

## Testar sem abrir o app

O pacote gerado é aceito pelo testkit (`sdk/testkit.ts`) e pelo leitor de pacote (`openPackage`):

```ts
import { arquivosDoPluginUnico } from '../../sdk/arquivoUnico.ts';
import { carregarArquivos, criarTeste } from '../../sdk/testkit.ts';

const sup = carregarArquivos(arquivosDoPluginUnico(fonte));
const t = await criarTeste(sup, { grants: ['model.read', 'ui.commands'] });
await t.call('ola');
t.fechar();
```

O teste `tests/arquivoUnico.test.ts` cobre parse, erros, pacote aceito por `openPackage`/`validateManifestAny`, execução
real do handler no testkit e smoke tests do CLI.

## Limitações

- Só gera `manifest.json` + `main.js`: não inclui `README.md`, assets (`.wasm`, HTML/CSS/imagens de painel webview) nem
  outros módulos. Para pacotes com assets/README ou `external`/`declarative`, use o fluxo de pasta
  (`npm run suplementos:novo` + `npm run suplementos:empacotar`, [13-guia-plataforma.md](13-guia-plataforma.md) §11).
- Imports estáticos de caminho relativo são recusados; imports dinâmicos/relativos também não têm como ser resolvidos
  no pacote de um arquivo só. O código roda no Worker sem DOM/rede/armazenamento, com as mesmas regras de permissões,
  `eval`/`new Function` proibidos e limites do manifesto 2.0.
- Sem assinatura (como qualquer `.hestiapkg` hoje): o aviso padrão de pacote sem assinatura continua aparecendo na
  instalação. O CLI omite apenas o aviso esperado de ausência de README.
- Validação de sintaxe/execução completa do JavaScript não é feita no empacotador; quem pega erro de módulo é o
  carregador/Worker (ou o testkit).
