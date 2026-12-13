import { pontoPorCota, ponteiroSobrePonto3d, type CotaTemp3D, type PlanoTrabalho3D, type PointerInfo } from '@hestia/tools';
import { create } from 'zustand';
import type { PreviaDoPlano3D } from './tresDPlanoTrabalho.ts';

/*
 * Cotas temporárias do plano de trabalho 3D na interface (0.2.9): a vista publica aqui as cotas do ponto sob o cursor; o overlay
 * as desenha (clicáveis) e, ao digitar um valor, `aplicarCota3d` transforma a edição num ponteiro sintético sobre o ponto novo e
 * entrega à ferramenta/inserção ativa como um clique ("clicar e digitar move o elemento").
 */

interface EstadoCotas3d {
  cotas: readonly CotaTemp3D[];
  plano: PlanoTrabalho3D | null;
}

export const useCotas3d = create<EstadoCotas3d>(() => ({ cotas: [], plano: null }));

const mm = (v: number): number => Math.round(v * 1000);

function iguais(a: readonly CotaTemp3D[], b: readonly CotaTemp3D[]): boolean {
  return a.length === b.length && a.every((c, i) => c.key === b[i]!.key && mm(c.valor) === mm(b[i]!.valor) && mm(c.a[0]) === mm(b[i]!.a[0]) && mm(c.a[1]) === mm(b[i]!.a[1]));
}

/** Publica as cotas do cursor (ou limpa com `null`); só atualiza o estado quando algo mudou (o movimento do mouse é frequente). */
export function publicarCotas3d(prev: PreviaDoPlano3D | null): void {
  const atual = useCotas3d.getState();
  if (!prev) {
    if (atual.cotas.length > 0 || atual.plano) useCotas3d.setState({ cotas: [], plano: null });
    return;
  }
  if (iguais(atual.cotas, prev.cotas) && atual.plano?.nivelId === prev.plano.nivelId && atual.plano?.modo === prev.plano.modo) return;
  useCotas3d.setState({ cotas: prev.cotas, plano: prev.plano });
}

/** Ponteiro sintético para a cota editada: o ponto que deixa a distância igual a `valorM`. Entregue à ferramenta como clique. */
export function ponteiroDaCotaEditada(cota: CotaTemp3D, valorM: number, plano: PlanoTrabalho3D): PointerInfo {
  return ponteiroSobrePonto3d(plano, pontoPorCota(cota, valorM));
}
