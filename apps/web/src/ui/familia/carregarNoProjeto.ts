import { componentesDaFamilia, dependenciasDaFamilia, familiaDaBiblioteca, validarFamilia, type Familia, type ProjectStore } from '@hestia/model';

/*
 * "Carregar no projeto" do editor de famílias: valida com o mesmo validador da interface e grava a família no projeto
 * aberto num único passo de desfazer. A cópia entra no projeto; o histórico do editor continua intacto.
 *
 * Conflito de id: se o projeto já tem uma família com o mesmo id e conteúdo DIFERENTE, a gravação é recusada (o
 * resultado traz `conflito` com quantos módulos a usam) até que quem chama repita com `substituir: true`.
 */

export type ResultadoCarregamento =
  | { ok: true; familia: Familia }
  | { ok: false; erro: string; conflito?: { usados: number } };

/** Motivo (em português) pelo qual a família não pode ser carregada, ou null. Só erros; avisos não bloqueiam. */
export function validarParaCarregar(familia: Familia): string | null {
  const erro = validarFamilia(familia).find((p) => p.nivel === 'erro');
  return erro ? `Não foi possível carregar “${familia.nome}”: ${erro.mensagem} (${erro.onde}).` : null;
}

/** Dependências (módulos aninhados) da família que o projeto ainda não tem e que a biblioteca base oferece. */
export function faltantes(store: ProjectStore, familia: Familia): Familia[] {
  const doProjeto = (id: string): Familia | undefined => store.project.componentFamilies?.[id];
  return dependenciasDaFamilia(familia, (id) => doProjeto(id) ?? familiaDaBiblioteca(id)).filter((d) => doProjeto(d.id) === undefined);
}

/** Valida e grava a família no projeto aberto. Recusa com a mensagem quando a validação encontra erro. */
export function carregarNoProjeto(store: ProjectStore, familia: Familia, opcoes?: { substituir?: boolean }): ResultadoCarregamento {
  const erro = validarParaCarregar(familia);
  if (erro) return { ok: false, erro };
  const atual = store.project.componentFamilies?.[familia.id];
  if (atual !== undefined && !opcoes?.substituir && JSON.stringify(atual) !== JSON.stringify(familia)) {
    const usados = componentesDaFamilia(store.project, familia.id).length;
    return {
      ok: false,
      erro: `Já existe no projeto uma família diferente com este id (${usados} módulos a usam). Carregar de novo a substitui.`,
      conflito: { usados },
    };
  }
  const copia = structuredClone(familia);
  try {
    store.transaction('Carregar família no projeto', () => {
      // Módulos aninhados que o projeto ainda não tem (vêm da biblioteca) entram antes, senão a resolução acusa "não encontrada".
      for (const dep of faltantes(store, copia)) store.exec({ type: 'upsertFamily', family: structuredClone(dep) });
      store.exec({ type: 'upsertFamily', family: copia });
    });
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Operação recusada.' };
  }
  return { ok: true, familia: copia };
}

/** Nome sem repetir o de outra família do projeto: livre fica como está; repetido ganha " (nova)", " (nova 2)"... */
export function nomeLivreNoProjeto(store: ProjectStore, nome: string): string {
  const usados = new Set(Object.values(store.project.componentFamilies ?? {}).map((f) => f.nome));
  if (!usados.has(nome)) return nome;
  const base = nome.replace(/ \(nova(?: \d+)?\)$/, '');
  let livre = `${base} (nova)`;
  for (let n = 2; usados.has(livre); n += 1) livre = `${base} (nova ${n})`;
  return livre;
}
