/**
 * Uma vista 3D da prancha calculada fora da thread principal: o MESMO recorte (ocultação da vista, terreno perto da
 * obra) e o MESMO enquadramento do caminho síncrono (`vista3dParts`, usado no PDF/DXF), para a tela mostrar o que sai.
 */
import type { ResolvedLevel } from '@hestia/engine';
import type { Id, Project, SheetViewport } from '@hestia/model';
import {
  acrescentarRedes,
  assinaturaCenaVista3d,
  emPranchaDeInstalacoes,
  enquadrarPartsNaJanela,
  projetoDaVista3d,
  redesDaCenaVista3d,
  segmentosDeCenaVista3d,
  segmentosParaParts,
  type CenaVetorial,
  type RedeNoPapel,
  type ViewportParts,
} from '@hestia/render';

export interface ItemVista3d {
  /** Assinatura do projeto inteiro: é a chave do cache do cliente. */
  sig3d: string;
  segs: Float32Array;
  redes: RedeNoPapel[];
  enquadrar: boolean;
}

export type CenaPara = (projeto: Project, isometrico: boolean, sig3d: string, resolvidos?: ReadonlyMap<Id, ResolvedLevel>) => CenaVetorial | null;

export function calcularItemVista3d(p: Project, vp: SheetViewport, cenaPara: CenaPara, resolvidos?: ReadonlyMap<Id, ResolvedLevel>): ItemVista3d {
  const iso = emPranchaDeInstalacoes(p, vp.id);
  const q = projetoDaVista3d(p, vp);
  // Os níveis já resolvidos pelo editor incluem o que a vista oculta: com ocultação, resolve de novo.
  const cena = cenaPara(q, iso, assinaturaCenaVista3d(q, iso), vp.view.kind === '3d' && vp.view.hidden ? undefined : resolvidos);
  return {
    sig3d: assinaturaCenaVista3d(p, iso),
    segs: cena ? segmentosDeCenaVista3d(cena, q, vp) : new Float32Array(0),
    redes: cena ? redesDaCenaVista3d(cena, q, vp) : [],
    // O isométrico das redes já se enquadra e leva textos presos aos pontos: não é reescalado.
    enquadrar: cena !== null && !cena.eixos,
  };
}

export function partesDoItemVista3d(item: Pick<ItemVista3d, 'segs' | 'redes' | 'enquadrar'>, vp: SheetViewport): ViewportParts {
  const partes = acrescentarRedes(segmentosParaParts(item.segs), item.redes, vp);
  return item.enquadrar ? enquadrarPartsNaJanela(partes, vp) : partes;
}
