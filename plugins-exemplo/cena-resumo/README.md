# Resumo da cena

Suplemento de exemplo do Hestia (runtime `script`, id `dev.hestia.cena-resumo`) que lê a **cena tesselada**
com `ctx.scene.read()` e mostra contagens:

- entidades por `kind` (inclusive `generic` de IFC/MEP);
- entidades com e sem malha (`mesh: null` em agrupadores);
- total de vértices e triângulos;
- materiais e texturas presentes na cena.

Este exemplo **não lê o modelo paramétrico** e **não altera o projeto**.

## Permissões

| Permissão | Por que é necessária |
|---|---|
| `scene.read` | habilita `ctx.scene.read()` (cópia congelada da cena tesselada) |
| `ui.commands` e `ui.ribbon` | expõem o comando **Resumir cena** na busca e um botão na aba Suplementos |

## Como funciona

`ctx.scene.read()` devolve `{ projectId, projectName, entities[], materials[], textures[] }`. O script percorre
`entities`, conta por `kind`, soma `positions.length / 3` e `indices.length / 3` quando `mesh` existe, e devolve
`{ title, message }` com textos `{ pt, en }` (exibidos na caixa de resultado). O resultado é só uma cópia: o script
nunca recebe o projeto mutável.

Para exportar a cena para arquivo, veja `plugins-exemplo/exportar-ingetrazo/` (exportador com `scene` + `io.export`)
e `plugins-exemplo/relatorio-html/` (`ctx.fs.save`). Guia completo: `docs/plugins/13-guia-plataforma.md` §2 e §10.2.

## Validar e empacotar

```bash
npm run suplementos:empacotar -- --validar cena-resumo
npm run suplementos:empacotar -- cena-resumo
```

O pacote sai em `plugins-exemplo/dist/cena-resumo.hestiapkg`. Para instalar no Hestia: **Suplementos > Gerenciar
suplementos > Instalar suplemento (.hestiapkg)** ou **Instalar de uma pasta**, conceda `scene.read`, `ui.commands` e
`ui.ribbon` e use **Resumir cena**.
