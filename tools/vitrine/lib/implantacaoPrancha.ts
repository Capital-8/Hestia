/**
 * Ajustes da documentação para a implantação: rótulos e cotas de nível da rua na planta de implantação, janela da
 * viewport descendo para mostrar o passeio e a rua (mesma escala) e vegetação fora de fachadas e cortes.
 */
import type { Command, Project } from '@hestia/model';
import { PREFIXO_MEIO_FIO } from './implantacaoTerreno.ts';
import { textoDaArea } from './areaUtil.ts';
import { IDS_EXTERNOS } from './implantacaoVerde.ts';

export const PV = 'pv_implantacao';
const PREFIXO = 'rua-';

/** Tira as anotações que este módulo cria (antes de recriar). */
export function limparPrancha(p: Project): void {
  const a = p.planViews?.find((v) => v.id === PV)?.annotations;
  if (!a) return;
  a.texts = a.texts.filter((t) => !t.id.startsWith(PREFIXO));
  a.spots = (a.spots ?? []).filter((s) => !s.id.startsWith(PREFIXO));
  a.detailLines = a.detailLines.filter((l) => !l.id.startsWith(PREFIXO));
}

export function comandosPrancha(p: Project): Command[] {
  const out: Command[] = [];
  const texto = (id: string, x: number, y: number, text: string, leader?: { x: number; y: number }[]): void => {
    out.push({ type: 'addText', levelId: 'lv_0', planId: PV, text: { id: `${PREFIXO}${id}`, at: { x, y }, text, height: 2.5, rotation: 0, ...(leader ? { leader } : {}) } } as unknown as Command);
  };
  // RUA e PASSEIO na mesma prumada; o rebaixo com linha de chamada.
  texto('passeio', 14.6, -1.0, 'PASSEIO');
  texto('pista', 14.6, -4.6, 'RUA');
  texto('rebaixo', 2.2, -4.3, 'MEIO-FIO REBAIXADO', [{ x: 3.4, y: -2.85 }, { x: 3.4, y: -4.0 }]);
  const nivel = (id: string, x: number, y: number, z: number): void => {
    out.push({ type: 'addSpot', levelId: 'lv_0', planId: PV, item: { id: `${PREFIXO}${id}`, kind: 'elevation', target: { x, y }, at: { x: x + 1.2, y: y - 0.7 }, showLeader: true, z } } as unknown as Command);
  };
  nivel('eixo', 17.0, -6, 0.31);
  nivel('sarjeta', 12.0, -2.9, 0.25);

  // A frente já está cotada no próprio lote ("frente 20,00 m") e a cota do fundo dá a mesma medida: sai a cota da frente.
  const anot = p.planViews?.find((v) => v.id === PV)?.annotations;
  const frente = anot?.dimensions.find((d) => d.a.x === 0 && d.a.y === 0 && d.b.x === 20 && d.b.y === 0);
  if (frente) out.push({ type: 'removeDimension', levelId: 'lv_0', planId: PV, id: frente.id } as unknown as Command);
  // Cota de nível do jardim inferior fora do maciço dos fundos.
  const jardim = anot?.spots?.find((s) => s.z === -1.1);
  if (jardim) out.push({ type: 'updateSpot', levelId: 'lv_0', planId: PV, id: jardim.id, patch: { target: { x: 5.5, y: 36.2 }, at: { x: 6.7, y: 35.4 } } } as unknown as Command);

  // Cota de nível do acesso longe do marcador do corte AA.
  const acesso = anot?.spots?.find((s) => s.z !== undefined && Math.abs(s.z - 0.45) < 0.01 && !s.id.startsWith(PREFIXO));
  if (acesso) out.push({ type: 'updateSpot', levelId: 'lv_0', planId: PV, id: acesso.id, patch: { target: { x: 6.4, y: 0.8 }, at: { x: 7.6, y: 1.6 } } } as unknown as Command);

  // Sem as linhas de vista das fachadas (ficam os marcadores): não atravessam a rua nem as divisas.
  out.push({ type: 'setPlanGraphics', planId: PV, patch: { elevationLines: false } } as unknown as Command);
  // As peças em rampa do meio-fio levariam seta e percentual por cima da linha: saem desta vista, e o contorno delas
  // entra como linha de detalhe.
  [[1.4, 1.9], [10.3, 10.8]].forEach(([x0, x1], i) => {
    [-2.75, -2.9].forEach((y, j) => {
      out.push({ type: 'addDetailLine', levelId: 'lv_0', planId: PV, item: { id: `${PREFIXO}mf-${i}${j}`, a: { x: x0!, y }, b: { x: x1!, y } } } as unknown as Command);
    });
  });
  out.push({ type: 'setViewHidden', target: { kind: 'plan', levelId: 'lv_0', planId: PV }, hidden: { categories: ['component', 'room', 'footing', 'beam'], elements: ['MF-T1', 'MF-T2'] } } as unknown as Command);

  // Peças do meio-fio: fora das fachadas (em vista elas cruzam a base da casa); nos cortes continuam.
  const meioFio = Object.keys(p.elements).filter((id) => id.startsWith(PREFIXO_MEIO_FIO));

  // Plantas baixas sem o paisagismo externo (os vasos ficam); fachadas e cortes sem vegetação.
  const terreo = p.levels.find((l) => l.id === 'lv_0')?.hidden ?? {};
  out.push({ type: 'setViewHidden', target: { kind: 'plan', levelId: 'lv_0' }, hidden: {
    ...terreo, categories: [...new Set([...(terreo.categories ?? []), 'lot', 'site'])], elements: [...new Set([...(terreo.elements ?? []), ...IDS_EXTERNOS, ...meioFio])],
  } } as unknown as Command);
  for (const v of p.views) {
    const h = v.hidden ?? {};
    const categories = [...new Set([...(h.categories ?? []), 'vegetacao'])];
    const elements = v.kind === 'elevation' ? [...new Set([...(h.elements ?? []), ...meioFio])] : h.elements;
    out.push({ type: 'setViewHidden', target: { kind: 'section', viewId: v.id }, hidden: { ...h, categories, ...(elements ? { elements } : {}) } } as unknown as Command);
  }
  // A linha (e o marcador) da fachada sul passa para o meio da pista, longe do rebaixo e dos textos.
  const sul = p.views.find((v) => v.kind === 'elevation' && v.role === 'south');
  if (sul) out.push({ type: 'updateView', id: sul.id, patch: { a: { x: sul.a.x, y: -6.9 }, b: { x: sul.b.x, y: -6.9 }, depth: 42.3 } } as unknown as Command);

  // A capa já gravada no modelo passa a citar a área calculada dos ambientes.
  const capa = p.sheets?.find((s) => s.number === 'A-00');
  for (const v of capa?.viewports ?? []) {
    if (v.view.kind !== 'freeText' || !/cerca de \d+ m² de área útil/.test(v.view.text)) continue;
    const view = { ...v.view, text: v.view.text.replace(/cerca de \d+ m² de área útil/, textoDaArea(p)) };
    out.push({ type: 'updateViewport', sheetId: capa!.id, id: v.id, patch: { view } } as unknown as Command);
  }

  const prancha = p.sheets?.find((s) => s.number === 'A-01');
  const vp = prancha?.viewports.find((v) => v.view.kind === 'plan' && v.view.planId === PV);
  if (prancha && vp) {
    // 1:100: do passeio oposto (e 1 m de folga até o título) à cota do fundo do lote.
    out.push({ type: 'updateViewport', sheetId: prancha.id, id: vp.id, patch: { at: { x: vp.at.x, y: 27 }, size: { w: vp.size.w, h: 545 }, anchor: { x: 186, y: 299.5 }, anchorModel: { x: 10.1, y: 14.75 } } } as unknown as Command);
  }
  return out;
}
