import type { CorpoResolvido, PecaResolvida } from '@hestia/engine';
import { parteDoItem, type ParteMovel } from '@hestia/model';
import type { SobrevooParte3D, SondaClique3D } from '@hestia/render';
import type { Dict } from '../../editor/i18n.ts';
import { abaDaCategoria, camadaDaAba } from './camadas.ts';
import { nomeDaParte } from './partesMovel.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Clique e mouse em cima de uma PARTE do móvel no 3D (0.3.0). Clicar num pé seleciona todos os pés; passar o mouse mostra o
 * nome e realça. Móveis de caixaria (marcenaria) seguem o fluxo antigo de peça/espaço/fachada no clique, mas também mostram
 * o nome ao passar o mouse. Sem DOM: o que muda vai para o store, e o `Familia3D` só desenha.
 */

type Traduzir = (k: keyof Dict, a?: Record<string, string | number>) => string;

/** O item (corpo ou peça) mais próximo no clique: corpo quando o móvel tem corpos (é o que o 3D desenha), senão a peça. */
function itemDoClique(sonda: SondaClique3D, corpos: readonly CorpoResolvido[], pecas: readonly PecaResolvida[]): { tipo: 'corpo' | 'peca'; id: string } | null {
  if (corpos.length > 0) {
    const corpo = sonda.indiceCorpo == null ? undefined : corpos[sonda.indiceCorpo];
    const maisPertoQuePeca = sonda.distanciaPeca == null || (sonda.distanciaCorpo ?? Number.POSITIVE_INFINITY) <= sonda.distanciaPeca;
    return corpo !== undefined && maisPertoQuePeca ? { tipo: 'corpo', id: corpo.id } : null;
  }
  const peca = sonda.indicePeca === null ? undefined : pecas[sonda.indicePeca];
  return peca === undefined ? null : { tipo: 'peca', id: peca.id };
}

/** Clique no 3D: seleciona a parte e leva a faixa para a aba dela. Devolve `true` quando tratou o clique. */
export function tratarSondaParte(sonda: SondaClique3D, partes: readonly ParteMovel[], corpos: readonly CorpoResolvido[], pecas: readonly PecaResolvida[]): boolean {
  const st = useFamilia.getState();
  console.log('DBG entrou', st.modo3d, st.familia().caixaria !== undefined, sonda.somar);
  if (st.modo3d !== 'selecionar' || st.familia().caixaria !== undefined || sonda.somar) return false;
  const item = itemDoClique(sonda, corpos, pecas);
  console.log('DBG sonda', JSON.stringify({ ic: sonda.indiceCorpo, dc: sonda.distanciaCorpo, ip: sonda.indicePeca, dp: sonda.distanciaPeca, item }));
  if (item === null) return false;
  const parte = parteDoItem(partes, item.tipo, item.id);
  if (parte === undefined) return false;
  // A aba primeiro: o painel nunca vê a parte nova com a aba antiga (ele cairia na primeira parte da aba antiga).
  const aba = abaDaCategoria(st.familia().criadorTipo, parte.categoria);
  if (aba !== null && st.camadaAtiva !== camadaDaAba(aba)) st.selecionarCamada(camadaDaAba(aba));
  st.selecionarParteMovel(parte.id, item);
  return true;
}

/** Mouse em cima: guarda a parte (ou o item, na marcenaria) e o nome para o realce e a etiqueta. */
export function tratarSobrevooParte(
  sobrevoo: SobrevooParte3D | null,
  partes: readonly ParteMovel[],
  corpos: readonly CorpoResolvido[],
  pecas: readonly PecaResolvida[],
  container: { left: number; top: number },
  t: Traduzir,
): void {
  const st = useFamilia.getState();
  const limpar = (): void => { if (st.parteMovelHover !== null) useFamilia.setState({ parteMovelHover: null }); };
  if (sobrevoo === null) { limpar(); return; }
  const corpo = sobrevoo.indiceCorpo === null ? undefined : corpos[sobrevoo.indiceCorpo];
  const peca = sobrevoo.indicePeca === null ? undefined : pecas[sobrevoo.indicePeca];
  const item = corpo !== undefined ? { tipo: 'corpo' as const, id: corpo.id, nome: corpo.nome } : peca !== undefined ? { tipo: 'peca' as const, id: peca.id, nome: peca.nome } : null;
  const parte = item === null ? undefined : parteDoItem(partes, item.tipo, item.id);
  if (item === null || parte === undefined) { limpar(); return; }
  const caixaria = st.familia().caixaria !== undefined;
  const nome = caixaria ? item.nome : parte.itens.length > 1 ? t('par_hover_varios', { nome: nomeDaParte(parte, t), n: parte.itens.length }) : nomeDaParte(parte, t) === '' ? item.nome : (parte.separada ? parte.nome : nomeDaParte(parte, t));
  const x = sobrevoo.clientX - container.left;
  const y = sobrevoo.clientY - container.top;
  const atual = st.parteMovelHover;
  if (atual !== null && atual.parteId === parte.id && atual.itemId === item.id && Math.abs(atual.x - x) < 3 && Math.abs(atual.y - y) < 3) return;
  useFamilia.setState({ parteMovelHover: { parteId: parte.id, itemId: item.id, nome, x, y } });
}
