# CSV de paredes

Suplemento de **script** com dois exportadores e um importador, sem botão na faixa.

- **Exportar**: menu **Arquivo > Exportar**. *Paredes em CSV (suplemento)* é gerado por código; *Paredes em CSV (modelo
  declarativo)* sai do `template` do manifesto. Os dois gravam `id;x1;y1;x2;y2`, em metros.
- **Importar**: menu **Arquivo**, seção de importação, *Paredes de um CSV*. Aceita `x1;y1;x2;y2` ou `id;x1;y1;x2;y2`,
  separados por `;` ou `,`. O Hestia mostra a prévia antes de criar, e a importação é um único passo de Desfazer.
- Permissões: `model.read`, `model.write`, `io.import` e `io.export`.
