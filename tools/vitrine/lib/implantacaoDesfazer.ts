/**
 * Devolve a casa vitrine ao estado anterior à implantação: é a base das variantes (estrutural), que continuam sem rua,
 * jardim e vasos. A visibilidade por vista não é tocada aqui porque a geração das folhas a redefine.
 */
import type { Project } from '@hestia/model';
import { PONTOS_DO_LOTE, PREFIXO_MEIO_FIO, PREFIXO_REGIAO_RUA } from './implantacaoTerreno.ts';
import { PREFIXO_VEGETACAO } from './implantacaoVerde.ts';
import { PV, limparPrancha } from './implantacaoPrancha.ts';

const PREFIXOS = [PREFIXO_REGIAO_RUA, PREFIXO_MEIO_FIO, PREFIXO_VEGETACAO];

/** Muda o projeto no lugar; sem implantação, não faz nada. */
export function desfazerImplantacao(p: Project): Project {
  const ids = Object.keys(p.elements).filter((id) => PREFIXOS.some((x) => id.startsWith(x)));
  if (ids.length === 0) return p;
  for (const id of ids) delete p.elements[id];
  const terreno = p.elements['TER-01'];
  if (terreno?.kind === 'terrain') terreno.pontos = [...PONTOS_DO_LOTE];

  limparPrancha(p);
  const planta = p.planViews?.find((v) => v.id === PV);
  if (planta) delete planta.graphics;
  const anot = planta?.annotations;
  for (const s of anot?.spots ?? []) {
    const alvo = s.z === -1.1 ? { x: 10, y: 37.5 } : s.z === 0.45 ? { x: 10, y: 0.6 } : null;
    if (alvo) Object.assign(s, { target: alvo, at: { x: alvo.x + 1.2, y: alvo.y + 0.8 } });
  }
  anot?.dimensions.push({ id: 'dim_9d96ffa91i', a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, offset: -2.2, mode: 'horizontal' });

  const sul = p.views.find((v) => v.kind === 'elevation' && v.role === 'south');
  if (sul) Object.assign(sul, { a: { x: sul.a.x, y: -4 }, b: { x: sul.b.x, y: -4 }, depth: 39.4 });
  return p;
}
