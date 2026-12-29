import type { CorpoResolvido, PecaResolvida } from '@hestia/engine';
import { parteDoItem, type Familia, type ParteMovel } from '@hestia/model';
import type { SobrevooParte3D, SondaClique3D } from '@hestia/render';
import type { Dict } from '../../editor/i18n.ts';
import { camadaDaParte } from './camadas.ts';
import { tipoCriador } from './criadorMoveis.ts';
import { nomeDaParte } from './partesMovel.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Clique e mouse em cima de uma PARTE do móvel no 3D (0.3.0). Clicar num pé seleciona todos os pés; passar o mouse mostra o
 * nome e realça. Vale para estofados, assentos, camas e mesas; na marcenaria/caixaria o clique segue a decisão de seleção da
 * marcenaria (peça, espaço ou fachada). Sem DOM: o que muda vai para o store, e o `Familia3D` só desenha.
 */

type Traduzir = (k: keyof Dict, a?: Record<string, string | number>) => string;

/** O item (corpo ou peça) mais próximo no clique: corpo quando o móvel tem corpos (é o que o 3D desenha), senão a peça. */
function itemDoClique(sonda: SondaClique3D, corpos: readonly CorpoResolvido[], pecas: readonly PecaResolvida[]): { tipo: 'corpo' | 'peca'; id: string } | null {
  if (corpos.length > 0) {
    const corpo = sonda.indiceCorpo == null ? undefined : corpos[sonda.indiceCorpo];
    // As partes de um móvel com corpos são os corpos: a peça de lista de corte que fica na frente não rouba o clique.
    return corpo !== undefined ? { tipo: 'corpo', id: corpo.id } : null;
  }
  const peca = sonda.indicePeca === null ? undefined : pecas[sonda.indicePeca];
  return peca === undefined ? null : { tipo: 'peca', id: peca.id };
}

/** Marcenaria/caixaria: o clique resolve peça, espaço ou fachada pela decisão da marcenaria, não pelo grupo de partes. */
export function ehMarcenariaOuCaixaria(familia: Pick<Familia, 'criadorTipo' | 'categoria' | 'caixaria'>): boolean {
  if (familia.caixaria !== undefined) return true;
  const tipo = tipoCriador(familia.criadorTipo);
  if (tipo !== undefined) return tipo.grupo === 'marcenaria' || tipo.categoria === 'marcenaria';
  return familia.categoria === 'marcenaria';
}

/** Clique no 3D: seleciona a parte e leva a faixa para a aba dela. Devolve `true` quando tratou o clique. */
export function tratarSondaParte(sonda: SondaClique3D, partes: readonly ParteMovel[], corpos: readonly CorpoResolvido[], pecas: readonly PecaResolvida[]): boolean {
  const st = useFamilia.getState();
  if (st.modo3d !== 'selecionar' || sonda.somar) return false;
  if (ehMarcenariaOuCaixaria(st.familia())) return false;
  const item = itemDoClique(sonda, corpos, pecas);
  if (item === null) return false;
  const parte = parteDoItem(partes, item.tipo, item.id);
  if (parte === undefined) return false;
  // A camada primeiro: o painel nunca vê a parte nova com a aba antiga (ele cairia na primeira parte da aba antiga).
  const camada = camadaDaParte(st.familia().criadorTipo, parte.categoria);
  if (camada !== null && st.camadaAtiva !== camada) st.selecionarCamada(camada);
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
  const nome = parte.itens.length > 1 ? t('par_hover_varios', { nome: nomeDaParte(parte, t), n: parte.itens.length }) : nomeDaParte(parte, t) === '' ? item.nome : (parte.separada ? parte.nome : nomeDaParte(parte, t));
  const x = sobrevoo.clientX - container.left;
  const y = sobrevoo.clientY - container.top;
  const atual = st.parteMovelHover;
  if (atual !== null && atual.parteId === parte.id && atual.itemId === item.id && Math.abs(atual.x - x) < 3 && Math.abs(atual.y - y) < 3) return;
  useFamilia.setState({ parteMovelHover: { parteId: parte.id, itemId: item.id, nome, x, y } });
}
