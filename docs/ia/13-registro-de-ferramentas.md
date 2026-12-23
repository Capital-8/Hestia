# Registro único de ações por ferramenta (trava de acompanhamento)

Cada ferramenta de desenho (`ToolId` de `@hestia/tools`), cada comando de atalho da faixa e cada `Element['kind']` do
modelo precisa declarar a ação correspondente no mapa único `apps/web/src/actions/registroUnico.ts`. O chat interno e o
MCP leem o mesmo catálogo (`registry.list()`), então a ação aparece para os dois sem editar prompt nem ponte.

## Como registrar a ação de uma ferramenta nova

1. **Crie a ação no registro** (`apps/web/src/actions/registry.ts` ou no módulo da área) como `ActionDef` headless:
   `id`, `group`, `title` (pt/en), `description` (pt/en), `note` (pt/en — quando usar e o que conferir), `params`,
   `mutates` e `run`.
2. **Declare a ferramenta em `ACOES_POR_FERRAMENTA`**, no verbo certo (`criar`, `consultar`, `alterar`, `apagar`).
   Use `ped(...)` para os que já têm `elementos.listar`/`elemento.apagar`, ou `MEP(...)` para os de instalações.
3. **Se a ferramenta cria ou edita um tipo do modelo**, atualize também `ACOES_POR_TIPO_ELEMENTO`.
4. **Se for comando de atalho que não é ferramenta**, registre em `ACOES_POR_COMANDO_FAIXA`.
5. **Se ainda não houver ação**, não deixe em silêncio: acrescente uma entrada em `EXCECOES_REGISTRO` com `tipo`
   (`ferramenta`, `elemento` ou `comando`), `id` e um `motivo` explícito. Quando a ação for criada, tire a exceção —
   o teste reprova exceção que já tem ação.
6. **Nota de uso**: toda `ActionDef` precisa de `note` {pt, en} curta (quando usar, o que conferir). O registro também
   publica a nota em `schema.describe` (chat e MCP), como fonte única para o Arquiteto.
7. **Famílias, peças e materiais** entram pelo catálogo único da biblioteca (`familia.listar`, `familia.inserir`,
   `componente.inserir`, `peca.listar`, `material.listar`, `material.inserir`), sem código por item; o teste
   `biblioteca.test.ts` percorre todas as famílias e tenta inserir uma instância de cada.
8. **Rode os testes**: `apps/web/src/actions/registroUnico.test.ts` reprova ferramenta, comando ou tipo sem ação fora
   da exceção, exceção que já ganhou ação e ação citada que não existe no catálogo. O checklist de elemento novo
   continua em `docs/disciplinas/06-checklist-novo-elemento.md`.
