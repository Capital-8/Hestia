/** Linhas que dividem a laje: eixos das vigas, pontas levadas ao encontro e o fechamento do vão nos cantos. */
import { intersectLines, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { add, dot, mul, pontoDentro, pontoMaisProximoContorno, pontoMaisProximoPolilinha, sub } from './lajePaineisGeometria.ts';
import type { VigaInfo } from './lajePaineisVigas.ts';

interface Reta {
  info: VigaInfo;
  a: Vec2;
  u: Vec2;
  len: number;
}

function reta(info: VigaInfo): Reta {
  const a = info.eixo[0]!;
  const d = sub(info.eixo[info.eixo.length - 1]!, a);
  const len = Math.hypot(d.x, d.y);
  return { info, a, u: { x: d.x / len, y: d.y / len }, len };
}

/** Distâncias, a partir de `origem` na direção `u`, até cada aresta dos anéis e cada eixo das outras vigas. */
function alvos(origem: Vec2, u: Vec2, rings: readonly (readonly Vec2[])[], retas: readonly Reta[], propria: Reta): Array<{ t: number; viga: boolean }> {
  const saida: Array<{ t: number; viga: boolean }> = [];
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const p = r[i]!;
      const d = sub(r[(i + 1) % r.length]!, p);
      const hit = intersectLines(origem, u, p, d);
      if (hit && hit.u >= -1e-6 && hit.u <= 1 + 1e-6) saida.push({ t: hit.t, viga: false });
    }
  }
  for (const o of retas) {
    if (o === propria) continue;
    const hit = intersectLines(origem, u, o.a, o.u);
    if (hit && hit.u >= -o.info.halfWidth - 0.05 && hit.u <= o.len + o.info.halfWidth + 0.05) saida.push({ t: hit.t, viga: true });
  }
  return saida;
}

/**
 * Eixos das vigas que entram na malha. A ponta só anda sobre a própria reta (nunca sai do eixo) até o contorno ou a
 * viga que ela quase toca; o que sobrar solto é descartado pela malha.
 */
export function linhasDasVigas(vigas: readonly VigaInfo[], rings: readonly (readonly Vec2[])[]): Vec2[][] {
  const retas = vigas.filter((v) => !v.beam.sag).map(reta);
  const maior = vigas.reduce((m, v) => Math.max(m, v.halfWidth), 0);
  const linhas = retas.map((r) => {
    const tol = Math.max(0.15, r.info.halfWidth + 0.1, maior + 0.05);
    const estica = (origem: Vec2, u: Vec2): Vec2 => {
      let t = 0;
      for (const alvo of alvos(origem, u, rings, retas, r)) if (alvo.t > t && alvo.t <= tol) t = alvo.t;
      return add(origem, mul(u, t));
    };
    return [estica(r.a, mul(r.u, -1)), estica(add(r.a, mul(r.u, r.len)), r.u)];
  });
  for (const info of vigas) {
    if (!info.beam.sag) continue;
    const pl = info.eixo.map((q) => ({ x: q.x, y: q.y }));
    const tol = Math.max(0.15, info.halfWidth + 0.1, maior + 0.05);
    for (const i of [0, pl.length - 1]) {
      let melhor = pontoMaisProximoContorno(pl[i]!, rings);
      for (const o of vigas) {
        if (o === info) continue;
        const c = pontoMaisProximoPolilinha(pl[i]!, o.eixo);
        if (c.d < melhor.d) melhor = c;
      }
      if (melhor.d <= tol) pl[i] = melhor.pt;
    }
    linhas.push(pl);
  }
  return linhas;
}

/**
 * Vão sem viga num dos lados: onde duas vigas terminam num canto em L, há laje além das duas e a continuação de uma
 * delas chega a outra viga, essa continuação separa o cômodo do balanço. O balanço que só dá a volta no canto, sem
 * fechar vão nenhum, continua sendo um painel só.
 */
export function linhasDeVao(vigas: readonly VigaInfo[], poly: MultiPolygon): Vec2[][] {
  const retas = vigas.filter((v) => !v.beam.sag).map(reta);
  const rings = poly.flatMap((p) => p);
  const saida: Vec2[][] = [];
  const terminaEm = (r: Reta, t: number): boolean => Math.abs(t) <= 0.2 || Math.abs(t - r.len) <= 0.2;
  for (let i = 0; i < retas.length; i++) {
    const a = retas[i]!;
    for (let j = i + 1; j < retas.length; j++) {
      const b = retas[j]!;
      if (Math.abs(a.u.x * b.u.y - a.u.y * b.u.x) < 0.15) continue;
      const hit = intersectLines(a.a, a.u, b.a, b.u);
      if (!hit || !terminaEm(a, hit.t) || !terminaEm(b, hit.u)) continue;
      const canto = hit.point;
      const raio = (r: Reta, outra: Reta): { fim: Vec2; viga: boolean } | null => {
        const meio = add(r.a, mul(r.u, r.len / 2));
        const u = dot(sub(canto, meio), r.u) >= 0 ? r.u : mul(r.u, -1);
        const adiante = add(canto, mul(u, outra.info.halfWidth + 0.02));
        if (!pontoDentro(poly, adiante)) return null;
        // Já existe viga seguindo nessa direção: não é canto.
        if (retas.some((o) => o !== r && pontoMaisProximoPolilinha(adiante, o.info.eixo).d <= 0.03)) return null;
        let melhor: { t: number; viga: boolean } | null = null;
        for (const alvo of alvos(canto, u, rings, retas, r)) {
          if (alvo.t > outra.info.halfWidth + 1e-3 && (!melhor || alvo.t < melhor.t)) melhor = alvo;
        }
        return melhor ? { viga: melhor.viga, fim: add(canto, mul(u, melhor.t)) } : null;
      };
      const ra = raio(a, b);
      const rb = raio(b, a);
      if (ra && rb && ra.viga !== rb.viga) saida.push([canto, ra.viga ? ra.fim : rb.fim]);
    }
  }
  return saida;
}
