# Catálogo de suplementos do Hestia / Hestia add-in catalog

Este repositório publica o índice `catalogo.json` lido pelo Hestia na aba **Catálogo** do gerenciador de suplementos.
O aplicativo só lê o índice quando a pessoa abre essa aba; o pacote baixado é conferido pelo tamanho e pelo código
SHA-256 do índice antes de ser aberto pelo instalador.

This repository publishes the `catalogo.json` index read by Hestia in the **Catalog** tab of the add-in manager. The
application reads the index only when that tab is opened; the downloaded package is checked by size and by the
SHA-256 code in the index before the installer opens it.

## Como enviar / How to submit

1. Gere um pacote `.hestiapkg` válido do seu suplemento (com `manifest.json` na raiz).
2. Abra o Hestia › Suplementos › Gerenciador de suplementos › **Catálogo** › **Enviar meu plugin…**.
3. O Hestia valida o pacote com o mesmo validador do instalador, preenche o formulário e gera uma cópia `.zip` do
   pacote. O formulário do repositório não aceita a extensão `.hestiapkg`; arraste a cópia `.zip` para o campo de anexo.
4. Envie o formulário. A verificação automática comenta o resultado na issue com a ficha, as permissões pedidas, os
   usos sensíveis e o SHA-256. O comentário termina com a linha exata `/aprovar <12 primeiros caracteres do SHA-256>`.
5. O catálogo só é publicado quando o dono do repositório comenta `/aprovar <12 primeiros caracteres do SHA-256>`
   (o hash do pacote baixado é conferido de novo na publicação). Para trocar o autor de um id já publicado, o dono
   precisa usar `/aprovar <hash> trocar-autor`; a versão nova precisa ser maior que a publicada.

1. Build a valid `.hestiapkg` package of your add-in (with `manifest.json` at its root).
2. Open Hestia › Add-Ins › Manage add-ins › **Catalog** › **Submit my add-in…**.
3. Hestia validates the package with the same installer validator, fills the form and creates a `.zip` copy of the
   package. The repository form does not accept the `.hestiapkg` extension; drag the `.zip` copy into the attachment
   field.
4. Submit the form. Automatic verification comments the result on the issue with the record, requested permissions,
   sensitive uses and SHA-256. The comment ends with the exact line `/aprovar <first 12 characters of SHA-256>`.
5. The catalog is published only when the repository owner comments `/aprovar <first 12 characters of SHA-256>` (the
   downloaded package hash is checked again on publication). To change the author of an already published id, the
   owner must use `/aprovar <hash> trocar-autor`; the new version must be higher than the published one.

## Regras / Rules

- Licença livre obrigatória: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, MPL-2.0, Unlicense, CC0-1.0,
  Zlib, GPL-2.0-only, GPL-3.0-only, LGPL-2.1-only, LGPL-3.0-only ou AGPL-3.0-only. / Free license required.
- O material precisa ser seu e você autoriza a distribuição pelo catálogo. / The material must be yours and you must
  authorize its distribution through the catalog.
- O pacote segue as regras do Hestia: manifesto 2.0 válido, permissões declaradas, sem executáveis e sem `.wasm` de
  terceiros. / The package follows Hestia rules: valid 2.0 manifest, declared permissions, no executables and no
  third-party `.wasm`.
- Nomes, descrições (PT e EN) e autor são texto simples, sem marcação HTML; cada descrição tem até 200 caracteres. /
  Names, descriptions (PT and EN) and author are plain text, without HTML markup; each description is up to 200
  characters.
- A imagem de capa é PNG, JPEG ou WebP e tem no máximo 500 KB. / The cover image is PNG, JPEG or WebP and at most
  500 KB.
- O verificador nunca executa nem importa o código do pacote; ele recusa caminhos fora da pasta e compressão abusiva.
  / The verifier never runs or imports the package code; it rejects paths outside the folder and abusive compression.
- A ficha publicada guarda o login do GitHub de quem abriu a issue (vindo do evento, nunca do formulário). Atualizar
  um id existente com outro login mostra aviso em destaque na verificação e é recusado na publicação, salvo
  `/aprovar <hash> trocar-autor`. Versão igual ou menor que a publicada é recusada. / The published record stores the
  GitHub login of who opened the issue (from the event, never from the form). Updating an existing id from another
  login shows a prominent warning on verification and is refused on publication unless `/aprovar <hash> trocar-autor`
  is used. A version equal to or lower than the published one is refused.
- A lista `bloqueados.json` (id, versões e motivo) aparece no aplicativo como aviso para quem já tem o suplemento
  instalado; a pessoa decide se desativa ou remove, e nada é apagado automaticamente. / The `bloqueados.json` list
  (id, versions and reason) is shown in the application as a warning to people who already have the add-in installed;
  the person decides whether to disable or remove it, and nothing is deleted automatically.

## Selos / Badges

- **Revisado / Reviewed**: o SHA-256 exato do pacote consta em `reviewed.json`; houve revisão de código registrada. /
  The exact package SHA-256 is in `reviewed.json`; a code review was recorded.
- **Comunidade / Community**: o pacote foi aprovado para distribuição pelo dono do repositório, mas não tem revisão
  de código registrada em `reviewed.json`. O Hestia mostra um aviso extra antes de instalar. / The package was approved
  for distribution by the repository owner, but has no code review recorded in `reviewed.json`. Hestia shows an extra
  warning before installing.

## Arquivos / Files

- `catalogo.json` — índice publicado, com versão de formato (`formatVersion: 1`). / Published index with format version.
- `reviewed.json` — hashes SHA-256 revisados, por `id@versão`. / Reviewed SHA-256 hashes, by `id@version`.
- `bloqueados.json` — suplementos bloqueados (`id`, `versions`, `reason`). / Blocked add-ins.
- `fichas/` — ficha gerada de cada pacote publicado. / Generated record of each published package.
- `pacotes/` — pacotes `.hestiapkg` publicados. / Published `.hestiapkg` packages.
- `imagens/` — imagens de capa publicadas. / Published cover images.
- `scripts/verificar.mjs` — valida o anexo, gera a ficha e o catálogo, e publica os arquivos quando chamado com
  `--publicar`. / Validates the attachment, generates the record and catalog, and publishes files with `--publicar`.
- `.github/workflows/verificar.yml` — comenta o resultado em toda abertura ou edição da issue, com a linha exata de
  aprovação. / Comments the result on every issue open or edit, with the exact approval line.
- `.github/workflows/publicar.yml` — publica somente quando o dono do repositório comenta `/aprovar <hash>` na issue
  (ignora pull requests e textos de comentário/issue só entram por variável de ambiente). /
  Publishes only when the repository owner comments `/aprovar <hash>` on the issue (ignores pull requests and comment/issue
  text only enters through environment variables).
