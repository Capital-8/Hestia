# Correção: separar portas por cor na lista

**O erro:** quando as peças têm chapa definida, duas portas iguais de cores diferentes viram uma linha só na lista de peças, com a cor da primeira.

**A correção:** uma linha em `packages/engine/src/componentes/listaPecas.ts`, que põe o material na conta do agrupamento. Não foi aplicada porque mexe no motor.

**De onde parte:** foi feita e testada sobre `feat/criador-correcoes`, commit `a00c3d6b1`. O encaixe também foi conferido na `main` (`130bc6684`) e em `feat/biblioteca-integrada` (`72808fccd`), sem rodar os testes nesses dois.

Para aplicar, da raiz do repositório:

```
git apply docs/propostas/criador-avancado/correcao-separar-por-cor/separar-por-cor.patch
```

Depois rode os testes de `packages/engine/src/componentes`.
