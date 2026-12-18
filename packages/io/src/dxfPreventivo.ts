import {
  caixaDoComponente,
  resolverComponente,
} from '@hestia/engine';
import {
  dadosAnotacaoEmergencia,
  desenharChamadaPreventivo,
  ehFamiliaPreventivoComChamada,
  itensLegendaPreventivo,
  textoAnotacaoEmergencia,
  type Component,
  type Id,
  type Lang,
  type Project,
} from '@hestia/model';
import type { DxfDocEntity } from './dxfDoc.ts';
import type { DxfPoint } from './dxf.ts';

/*
 * Itens do preventivo de incêndio no DXF da planta (extintores, hidrantes, detectores, alarme e iluminação de
 * emergência): a chamada numerada (círculo, número e traço) e a anotação NI/P/H do bloco de emergência, nas camadas
 * próprias `INCENDIO_CHAMADA` e `INCENDIO_TEXTO`. O número é o mesmo da legenda única e das placas.
 */

export const DXF_LAYER_INCENDIO = 'INCENDIO';
export const DXF_LAYER_INCENDIO_TEXTO = 'INCENDIO_TEXTO';
export const DXF_LAYER_INCENDIO_CHAMADA = 'INCENDIO_CHAMADA';

const CAMADAS_INCENDIO: readonly string[] = [DXF_LAYER_INCENDIO, DXF_LAYER_INCENDIO_TEXTO, DXF_LAYER_INCENDIO_CHAMADA];

export interface OpcoesDxfPreventivo {
  escala?: number;
  hidden?: ReadonlySet<Id>;
  lang?: Lang;
}

const ponto = (p: [number, number]): DxfPoint => ({ x: p[0], y: p[1] });

/** Entidades DXF da chamada numerada e da anotação dos itens do preventivo do nível. */
export function dxfPreventivoEntities(p: Project, levelId: Id, opcoes: OpcoesDxfPreventivo = {}): DxfDocEntity[] {
  const escala = opcoes.escala !== undefined && opcoes.escala > 0 ? opcoes.escala : 100;
  const lang = opcoes.lang ?? p.lang ?? 'pt';
  const itens = itensLegendaPreventivo(p, { levelId, lang });
  const numeroPorComponente = new Map<Id, number>();
  for (const item of itens) if (item.placa === undefined) for (const id of item.componentes) numeroPorComponente.set(id, item.numero);
  const componentes = Object.values(p.elements)
    .filter((e): e is Component => e.kind === 'component' && e.levelId === levelId && !opcoes.hidden?.has(e.id) && ehFamiliaPreventivoComChamada(e.familyId))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: DxfDocEntity[] = [];
  for (const comp of componentes) {
    const numero = numeroPorComponente.get(comp.id);
    if (numero === undefined) continue;
    const res = resolverComponente(p, comp);
    const caixa = caixaDoComponente(p, comp, res);
    const ancora: [number, number] = caixa
      ? [(caixa.min[0] + caixa.max[0]) / 2, (caixa.min[1] + caixa.max[1]) / 2]
      : [comp.x, comp.y];
    const dadosEmerg = dadosAnotacaoEmergencia(p.componentFamilies?.[comp.familyId], res.env, lang);
    const anotacao = dadosEmerg && dadosEmerg.mostrar ? textoAnotacaoEmergencia(dadosEmerg, lang) : null;
    const des = desenharChamadaPreventivo(comp, { ancora, escala, numero, lang, anotacao });
    for (const f of des.fills) {
      out.push({ kind: 'polyline', layer: DXF_LAYER_INCENDIO_CHAMADA, points: f.anel.map(ponto), closed: true, color: 7 });
    }
    for (const s of des.strokes) {
      out.push({ kind: 'polyline', layer: DXF_LAYER_INCENDIO_CHAMADA, points: s.pts.map(ponto), closed: s.fechado, color: 7 });
    }
    for (const t of des.texts) {
      const daAnotacao = des.textoAnotacao !== undefined && t.at[0] === des.textoAnotacao.at[0] && t.at[1] === des.textoAnotacao.at[1];
      out.push({
        kind: 'text',
        layer: daAnotacao ? DXF_LAYER_INCENDIO_TEXTO : DXF_LAYER_INCENDIO_CHAMADA,
        at: ponto(t.at),
        height: (t.fonteMm * escala) / 1000,
        text: t.texto,
        rotation: 0,
        ...(t.centro ? { centered: true } : {}),
        color: 7,
      });
    }
  }
  return out;
}

/** Camadas próprias usadas pelas entidades do preventivo (para a tabela LAYER). */
export function dxfPreventivoCamadas(entities: readonly DxfDocEntity[]): string[] {
  return CAMADAS_INCENDIO.filter((layer) => entities.some((e) => e.layer === layer));
}
