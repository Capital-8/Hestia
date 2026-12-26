import { ligacaoNoMundo, resolverComponente, tipoDoNoEletrico } from '@hestia/engine';
import { isComponent, type Id, type Project } from '@hestia/model';
import { encostoNoQuadro } from './planEletrodutoUnifilar.ts';
import type { PontoEletrico } from './planFiacaoPontos.ts';
import type { PlanTheme, StrokeOp } from './types.ts';

/*
 * Eletroduto LIGADO ao quadro cuja ponta para a um palmo do símbolo (o símbolo é menor que o corpo do quadro): o desenho é
 * completado até o símbolo, com a largura do tubo. Só o desenho; a geometria não muda.
 */
export function encostosDosLigadosAoQuadro(
  p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, quadros: readonly PontoEletrico['caixa'][], theme: Pick<PlanTheme, 'ink'>,
): StrokeOp[] {
  const out: StrokeOp[] = [];
  if (quadros.length === 0) return out;
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || c.levelId !== levelId || hidden?.has(c.id) || !c.ligacoes) continue;
    const noQuadro = Object.values(c.ligacoes).some((l) => {
      const q = p.elements[l.componenteId];
      return isComponent(q) && tipoDoNoEletrico(p, q) === 'quadro';
    });
    if (!noQuadro || tipoDoNoEletrico(p, c) !== 'eletroduto') continue;
    for (const porta of resolverComponente(p, c).ligacoes ?? []) {
      const outro = p.elements[c.ligacoes[porta.id]?.componenteId ?? ''];
      if (!isComponent(outro) || hidden?.has(outro.id) || tipoDoNoEletrico(p, outro) !== 'quadro') continue;
      const [x, y] = ligacaoNoMundo(porta, c).posicaoMundo;
      const ponta = { x: x!, y: y! };
      const alvo = encostoNoQuadro(ponta, quadros);
      if (!alvo) continue;
      const meia = (Number(c.values?.DN) || 20) / 2000;
      const l = Math.hypot(alvo.x - ponta.x, alvo.y - ponta.y);
      const [nx, ny] = [-((alvo.y - ponta.y) / l) * meia, ((alvo.x - ponta.x) / l) * meia];
      for (const lado of [1, -1]) {
        out.push({ pts: [{ x: ponta.x + nx * lado, y: ponta.y + ny * lado }, { x: alvo.x + nx * lado, y: alvo.y + ny * lado }], closed: false, widthPx: 1, color: theme.ink, alpha: 1 });
      }
    }
  }
  return out;
}
