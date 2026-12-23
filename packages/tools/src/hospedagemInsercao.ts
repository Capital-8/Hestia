import { pointInPolygon } from '@hestia/geom';
import { localizarParedeNoPonto, valorDaFamilia } from '@hestia/engine';
import {
  ceilingPolygon,
  ceilingsOnLevel,
  proximoNivelAcima,
  slabPolygon,
  slabsOnLevel,
  type Component,
  type Familia,
  type HospedeiroDePeca,
  type Id,
  type Project,
} from '@hestia/model';

/*
 * Vínculo de hospedagem de uma peça que está nascendo (0.2.9). A peça de família `parede` encontra a parede sob o ponto;
 * a luminária de teto e o terminal de ar encontram o forro do nível ou a laje do nível de cima. Sem hospedeiro sob o
 * ponto, a peça nasce solta, como antes. Puro: não altera o projeto.
 */
export function hospedeiroDaPecaNoPonto(p: Project, levelId: Id, familia: Familia, c: Pick<Component, 'x' | 'y' | 'rotation'>): HospedeiroDePeca | undefined {
  const ponto = { x: c.x, y: c.y };
  if (familia.hospedagem === 'parede') {
    let achada = localizarParedeNoPonto(p, levelId, ponto);
    // Louça de parede tem a frente em y = 0 e a parede em y = P: quando a frente já ficou longe da parede (encaixe
    // pelo fundo), procura pelo meio da profundidade, que continua perto da face.
    if (!achada && familia.categoria === 'loucas') {
      const pr = valorDaFamilia(familia, undefined, 'P', 0) / 1000;
      if (pr > 0) {
        const meio = { x: c.x - Math.sin(c.rotation) * (pr / 2), y: c.y + Math.cos(c.rotation) * (pr / 2) };
        achada = localizarParedeNoPonto(p, levelId, meio);
      }
    }
    if (achada) return { tipo: 'parede', id: achada.paredeId, lado: achada.lado, aoLongo: achada.posicaoAoLongo, profundidadeMm: 0 };
    if (familia.montagemTeto === undefined) return undefined;
    // Caixa de parede com montagem de teto (ex.: octogonal) sem parede sob o ponto: procura o forro/laje.
  }
  const deTeto = familia.montagemTeto !== undefined || familia.categoria === 'terminal_ar';
  if (!deTeto) return undefined;
  const forro = ceilingsOnLevel(p, levelId).find((cf) => pointInPolygon(ponto, ceilingPolygon(cf)));
  if (forro) return { tipo: 'forro', id: forro.id, face: 'baixo', x: c.x, y: c.y, rotacao: c.rotation, profundidadeMm: 0 };
  const acima = proximoNivelAcima(p, levelId);
  if (acima) {
    const laje = slabsOnLevel(p, acima).find((lj) => pointInPolygon(ponto, slabPolygon(lj)));
    if (laje) return { tipo: 'laje', id: laje.id, face: 'baixo', x: c.x, y: c.y, rotacao: c.rotation, profundidadeMm: 0 };
  }
  return undefined;
}
