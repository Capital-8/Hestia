import { coletarArmadurasDoProjeto, type DadosArmadurasProjeto } from '@hestia/render';
import type { Project } from '@hestia/model';

/**
 * Cache por identidade do projeto (o store troca a referência a cada edição): a coleta das barras de todos os
 * elementos estruturais é feita uma vez por revisão e compartilhada entre o `ViewportCanvas` e o HUD/legenda.
 */
const cache = new WeakMap<Project, DadosArmadurasProjeto>();

export function dadosArmadurasDoProjeto(project: Project): DadosArmadurasProjeto {
  let dados = cache.get(project);
  if (!dados) {
    dados = coletarArmadurasDoProjeto(project);
    cache.set(project, dados);
  }
  return dados;
}
