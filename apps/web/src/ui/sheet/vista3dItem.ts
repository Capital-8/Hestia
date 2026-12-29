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

/** Linhas pelo motor por pavimento (só vista comum); null manda calcular a cena inteira. */
export type PorPartes = (projeto: Project, vp: SheetViewport, resolvidos?: ReadonlyMap<Id, ResolvedLevel>) => Float32Array | null;

export function calcularItemVista3d(p: Project, vp: SheetViewport, cenaPara: CenaPara, resolvidos?: ReadonlyMap<Id, ResolvedLevel>, porPartes?: PorPartes): ItemVista3d {
  const iso = emPranchaDeInstalacoes(p, vp.id);
  const q = projetoDaVista3d(p, vp);
  // Os níveis já resolvidos pelo editor incluem o que a vista oculta: com ocultação, resolve de novo.
  const niveis = vp.view.kind === '3d' && vp.view.hidden ? undefined : resolvidos;
  // Vista que oculta elementos é outro projeto: passar pelo motor trocaria as partes dele a cada vista.
  const oculta = vp.view.kind === '3d' && vp.view.hidden !== undefined;
  // Com caixa de corte a cena é a cortada: o motor por pavimento não se aplica.
  const segs = iso || oculta || q.view3d?.caixaCorte?.ativa || !porPartes ? null : porPartes(q, vp, niveis);
  if (segs) return { sig3d: assinaturaCenaVista3d(p, iso), segs, redes: [], enquadrar: true };
  const cena = cenaPara(q, iso, assinaturaCenaVista3d(q, iso), niveis);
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
