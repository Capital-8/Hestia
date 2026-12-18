import {
  ambientePlaca,
  dadosPlacaDesenho,
  desenharPlacaPlanta,
  ehFamiliaPlacaParametrica,
  itensLegendaPreventivo,
  vaoDaPortaDaPlaca,
  type Component,
  type Id,
  type Lang,
  type ModoPlantaPlaca,
  type Project,
} from '@hestia/model';
import type { DxfDocEntity } from './dxfDoc.ts';
import type { DxfPoint } from './dxf.ts';

/*
 * Placas de sinalização no DXF da planta: camadas próprias (`PLACAS`, `PLACAS_TEXTO`, `PLACAS_CHAMADA`) em vez da
 * camada genérica de componentes. O desenho é o mesmo da planta (`desenharPlacaPlanta` no modelo): face rebatida ou
 * símbolo com código, fixações, chamada numerada e anotação da placa iluminada.
 */

export const DXF_LAYER_PLACAS = 'PLACAS';
export const DXF_LAYER_PLACAS_TEXTO = 'PLACAS_TEXTO';
export const DXF_LAYER_PLACAS_CHAMADA = 'PLACAS_CHAMADA';

const CAMADAS_PLACA: readonly string[] = [DXF_LAYER_PLACAS, DXF_LAYER_PLACAS_TEXTO, DXF_LAYER_PLACAS_CHAMADA];

export interface OpcoesDxfPlacas {
  /** Denominador da escala da planta (100 = 1:100): o tamanho de papel fixo vira tamanho de modelo. */
  escala?: number;
  modo?: ModoPlantaPlaca;
  hidden?: ReadonlySet<Id>;
  lang?: Lang;
}

/** Cor ACI aproximada de uma cor da face da placa (verde 3, vermelho 1, amarelo 2, demais branco/preto 7). */
function aciDaCor(cor: string): number {
  const c = cor.trim().toLowerCase();
  if (c === '#0b6b3c') return 3;
  if (c === '#c62a24') return 1;
  if (c === '#f2c200') return 2;
  return 7;
}

const ponto = (p: [number, number]): DxfPoint => ({ x: p[0], y: p[1] });
const perto = (a: [number, number], b: [number, number]): boolean => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

/** Entidades DXF das placas do nível (polilinhas e textos nas camadas próprias). Sem placas: lista vazia. */
export function dxfPlacaEntities(p: Project, levelId: Id, opcoes: OpcoesDxfPlacas = {}): DxfDocEntity[] {
  const escala = opcoes.escala !== undefined && opcoes.escala > 0 ? opcoes.escala : 100;
  const lang = opcoes.lang ?? p.lang ?? 'pt';
  const itens = itensLegendaPreventivo(p, { levelId, lang });
  const placasLegenda = itens.filter((i) => i.placa !== undefined);
  if (placasLegenda.length === 0) return [];
  const numeroPorComponente = new Map<Id, number>();
  for (const item of placasLegenda) for (const id of item.componentes) numeroPorComponente.set(id, item.numero);
  const componentes = Object.values(p.elements)
    .filter((e): e is Component => e.kind === 'component' && e.levelId === levelId && !opcoes.hidden?.has(e.id))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: DxfDocEntity[] = [];
  for (const comp of componentes) {
    const familia = p.componentFamilies?.[comp.familyId];
    if (!ehFamiliaPlacaParametrica(familia)) continue;
    const dados = dadosPlacaDesenho(familia!, ambientePlaca(familia!, comp.typeId, comp.values), lang);
    if (!dados) continue;
    const vaoPorta = vaoDaPortaDaPlaca(p, comp);
    const desenho = desenharPlacaPlanta(comp, dados, {
      escala,
      ...(opcoes.modo === undefined ? {} : { modo: opcoes.modo }),
      numero: numeroPorComponente.get(comp.id) ?? 1,
      lang,
      ...(vaoPorta === undefined ? {} : { vaoPortaM: vaoPorta }),
    });
    for (const f of desenho.fills) {
      out.push({ kind: 'polyline', layer: DXF_LAYER_PLACAS, points: f.anel.map(ponto), closed: true, color: aciDaCor(f.cor) });
      for (const furo of f.furos ?? []) out.push({ kind: 'polyline', layer: DXF_LAYER_PLACAS, points: furo.map(ponto), closed: true, color: aciDaCor(f.cor) });
    }
    const raioModelo = (desenho.chamada.raioMm * escala) / 1000;
    for (const s of desenho.strokes) {
      const noCirculo = s.pts.length >= 20 && s.pts.every((pt) => Math.hypot(pt[0] - desenho.chamada.centro[0], pt[1] - desenho.chamada.centro[1]) <= raioModelo + 1e-6);
      const chamada = noCirculo || (s.pts.length === 2 && (perto(s.pts[0]!, desenho.chamada.ancora) || perto(s.pts[1]!, desenho.chamada.ancora)));
      out.push({ kind: 'polyline', layer: chamada ? DXF_LAYER_PLACAS_CHAMADA : DXF_LAYER_PLACAS, points: s.pts.map(ponto), closed: s.fechado, color: aciDaCor(s.cor) });
    }
    for (const t of desenho.texts) {
      const daChamada = perto(t.at, desenho.chamada.centro) || (desenho.chamada.textoIluminada !== undefined && perto(t.at, desenho.chamada.textoIluminada.at));
      out.push({
        kind: 'text',
        layer: daChamada ? DXF_LAYER_PLACAS_CHAMADA : DXF_LAYER_PLACAS_TEXTO,
        at: ponto(t.at),
        height: (t.fonteMm * escala) / 1000,
        text: t.texto,
        rotation: t.rotacao ?? 0,
        ...(t.centro ? { centered: true } : {}),
        color: aciDaCor(t.cor),
      });
    }
  }
  return out;
}

/** Camadas próprias usadas pelas entidades das placas (para a tabela LAYER). */
export function dxfPlacaCamadas(entities: readonly DxfDocEntity[]): string[] {
  return CAMADAS_PLACA.filter((layer) => entities.some((e) => e.layer === layer));
}
