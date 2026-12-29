import { view3dViewOf, view3dViewsOf, type CaixaCorte, type Project, type SheetViewport } from '@hestia/model';
import type { ResolvedLevel } from '@hestia/engine';
import { ModelScene, type VetoresDaCena } from '../model3d/scene3d.ts';
import { facesCortadas } from './corpos.ts';
import { cortarEixos, cortarVetores } from './vetores.ts';

/** A caixa de corte da vista 3D posta na prancha (tela, PDF e DXF). */

const ativaDe = (c: CaixaCorte | undefined): CaixaCorte | null => (c?.ativa === true ? c : null);

/** Passo (m) da hachura do solo na vista em prancha: bem aberta, para não pesar mais que a construção. */
const PASSO_SOLO_PRANCHA = 0.6;

/** Parte das assinaturas de cache que depende das caixas: a da vista e as das vistas salvas (vazia sem nenhuma). */
export function assinaturaDasCaixas(p: Project): string {
  const vistas = view3dViewsOf(p);
  const salvas = (Array.isArray(vistas) ? vistas : []).flatMap((v) => (ativaDe(v.settings.caixaCorte) ? [[v.id, v.settings.caixaCorte]] : []));
  const propria = ativaDe(p.view3d?.caixaCorte);
  return propria || salvas.length ? JSON.stringify([propria, salvas]) : '';
}

const porVista = new WeakMap<Project, Map<string, Project>>();

/** Projeto com a caixa da vista do viewport no lugar da do 3D padrão (vista salva tem a sua). */
export function projetoComCaixaDaVista(p: Project, vp: SheetViewport): Project {
  if (vp.view.kind !== '3d' || !vp.view.viewId) return p;
  const caixa = ativaDe(view3dViewOf(p, vp.view.viewId)?.settings.caixaCorte);
  if (!caixa && !ativaDe(p.view3d?.caixaCorte)) return p;
  let mapa = porVista.get(p);
  if (!mapa) porVista.set(p, (mapa = new Map()));
  const chave = JSON.stringify(caixa);
  let q = mapa.get(chave);
  if (!q) {
    const view3d = { ...(p.view3d as Project['view3d']) } as NonNullable<Project['view3d']>;
    if (caixa) view3d.caixaCorte = caixa;
    else delete view3d.caixaCorte;
    mapa.set(chave, (q = { ...p, view3d }));
  }
  return q;
}

/**
 * Vetores cortados: monta a cena toda em geometria (sem instâncias), corta e preenche as faces. Só a vista com caixa
 * ligada passa por aqui; o resultado fica no cache das cenas vetoriais.
 */
export function vetoresCortados(p: Project, levels: ResolvedLevel[], caixa: CaixaCorte): VetoresDaCena {
  const cena = new ModelScene({ semVegetacao: true, instanciar: false });
  try {
    cena.update(p, levels, { dark: false, edges: true, shadows: false });
    const inteiros = cena.exportarVetores();
    return cortarVetores(inteiros, caixa, facesCortadas(cena.scene, p, caixa, { papel: '#ffffff', passoDoSolo: PASSO_SOLO_PRANCHA }));
  } finally {
    cena.dispose();
  }
}

export { cortarEixos };
