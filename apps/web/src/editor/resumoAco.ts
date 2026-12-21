import { resumoArmaduraProjeto, type ArmaduraResumo, type Project } from '@hestia/model';

/**
 * Cache do resumo de aço por identidade do projeto (o store troca a referência a cada edição): a janela e o HUD
 * reaproveitam o mesmo cálculo enquanto nada muda, sem varrer o projeto a cada render.
 */
const cache = new WeakMap<Project, ArmaduraResumo>();

export function resumoAcoDoProjeto(project: Project): ArmaduraResumo {
  let r = cache.get(project);
  if (!r) {
    r = resumoArmaduraProjeto(project);
    cache.set(project, r);
  }
  return r;
}
