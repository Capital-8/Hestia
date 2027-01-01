import { componentesDaFamilia } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { carregarNoProjeto, nomeLivreNoProjeto, type ResultadoCarregamento } from './carregarNoProjeto.ts';
import { familiaComLuzResolvida } from './familiaLuz.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import { idsDeFamiliaEmUso, proximoIdDeUsuario, registrarIdAberto } from './idsFamilia.ts';

/*
 * Pontes do editor de famílias com o projeto aberto: avisos de uso e o carregamento da família em edição.
 */

/** Quantos módulos do projeto aberto usam a família `id`. */
export function usosNoProjeto(id: string): number {
  return componentesDaFamilia(editor.store.project, id).length;
}

/** Carrega no projeto a família em edição, com o id que ela tem. */
export function carregarFamiliaEmEdicao(opcoes?: { substituir?: boolean }): ResultadoCarregamento {
  return carregarNoProjeto(editor.store, familiaComLuzResolvida(useFamilia.getState().familia(), resolucaoCorrente().env), opcoes);
}

/**
 * Carrega a família em edição como outra: id novo e, se o nome já existe no projeto, um sufixo. A família do projeto com o
 * id antigo e os módulos dela ficam intactos. No editor a troca de id e nome é um passo de desfazer (`rotulo`), para os
 * próximos carregamentos e salvamentos irem para a nova. Se o projeto recusar, o editor não muda.
 */
export function carregarComoNova(rotulo: string): ResultadoCarregamento {
  const estado = useFamilia.getState();
  const id = proximoIdDeUsuario(idsDeFamiliaEmUso());
  const nome = nomeLivreNoProjeto(editor.store, estado.familia().nome);
  const familia = familiaComLuzResolvida(estado.familia(), resolucaoCorrente().env);
  const r = carregarNoProjeto(editor.store, { ...familia, id, nome });
  if (!r.ok) return r;
  registrarIdAberto(id);
  estado.executar(rotulo, (f) => {
    f.id = id;
    f.nome = nome;
    return null;
  });
  return r;
}
