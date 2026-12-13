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

/*
 * Congelamento: as cotas seguem o cursor, então um rótulo fugiria de quem tenta clicá-lo. Quando o cursor para (`ESPERA_MS`) as
 * cotas ficam congeladas naquele ponto: o cursor pode ir até o rótulo (dentro de `RAIO_CONGELADO_PX`) sem que ele se mova; ao se
 * afastar além do raio, ou depois de aplicar/cancelar, as cotas voltam a seguir o cursor. Sobre um rótulo (ou com o campo aberto)
 * elas ficam paradas.
 */
export const ESPERA_MS = 350;
export const RAIO_CONGELADO_PX = 90;

let congelada: { x: number; y: number } | null = null;
let sobreRotulo = false;
let ultimoPonteiroPx: { x: number; y: number } | null = null;
let temporizador: ReturnType<typeof setTimeout> | null = null;

/** O overlay avisa quando o cursor está sobre um rótulo ou com o campo de digitação aberto: as cotas não se movem. */
export function segurarCotas3d(segurar: boolean): void {
  sobreRotulo = segurar;
  if (!segurar) limparCongelamento();
}

function limparCongelamento(): void {
  congelada = null;
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
}

/**
 * Publica as cotas do cursor (ou limpa com `null`); só atualiza o estado quando algo mudou (o movimento do mouse é frequente).
 * `pontoPx` é o cursor em pixels da vista (para o congelamento).
 */
export function publicarCotas3d(prev: PreviaDoPlano3D | null, pontoPx?: { x: number; y: number }): void {
  const atual = useCotas3d.getState();
  if (!prev) {
    limparCongelamento();
    sobreRotulo = false;
    if (atual.cotas.length > 0 || atual.plano) useCotas3d.setState({ cotas: [], plano: null });
    return;
  }
  if (sobreRotulo) return;
  // Outro plano (modo ou nível): as cotas congeladas não valem mais.
  if (congelada && (atual.plano?.modo !== prev.plano.modo || atual.plano?.nivelId !== prev.plano.nivelId)) limparCongelamento();
  if (pontoPx) {
    if (congelada && Math.hypot(pontoPx.x - congelada.x, pontoPx.y - congelada.y) < RAIO_CONGELADO_PX) return;
    congelada = null;
    ultimoPonteiroPx = pontoPx;
    if (temporizador) clearTimeout(temporizador);
    temporizador = setTimeout(() => { congelada = ultimoPonteiroPx; temporizador = null; }, ESPERA_MS);
  }
  if (iguais(atual.cotas, prev.cotas) && atual.plano?.nivelId === prev.plano.nivelId && atual.plano?.modo === prev.plano.modo) return;
  useCotas3d.setState({ cotas: prev.cotas, plano: prev.plano });
}

/** Ponteiro sintético para a cota editada: o ponto que deixa a distância igual a `valorM`. Entregue à ferramenta como clique. */
export function ponteiroDaCotaEditada(cota: CotaTemp3D, valorM: number, plano: PlanoTrabalho3D): PointerInfo {
  return ponteiroSobrePonto3d(plano, pontoPorCota(cota, valorM));
}
