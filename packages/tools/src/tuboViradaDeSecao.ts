import { ladoDeCima, portasNoMundo, temLadoDeCima, type RegrasConexao } from '@hestia/engine';
import { isComponent } from '@hestia/model';
import type { PlanoCadeia, EntradaRota } from './tuboRota.ts';
import { extremosDoTubo, type PontoTubo } from './tuboGeometria.ts';
import { recuosDoJoelho } from './tuboPrumada.ts';

/*
 * Calha, leito e duto retangular não viram para o lado dentro de uma subida ou descida (a seção teria de torcer). Quando o
 * traçado muda a cota e o rumo de uma vez, a curva em planta entra num trecho curto fora da subida:
 *  - subida criada agora: vira primeiro (curva em planta, trecho curto no rumo novo) e sobe depois; o ponto clicado se mantém.
 *  - subida que já existe: segue o rumo antigo num trecho curto lá em cima, vira em planta e segue; o fim desloca esse trecho.
 */

type V2 = [number, number];
/** Folga (m) do trecho curto entre a curva de planta e a vertical. */
const FOLGA = 0.06;

const rumo = (a: readonly number[], b: readonly number[]): V2 | null => {
  const d: V2 = [(b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0)];
  const n = Math.hypot(d[0], d[1]);
  return n > 1e-3 ? [d[0] / n, d[1] / n] : null;
};
const emPe = (a: PontoTubo, b: PontoTubo): boolean => rumo(a.xyz, b.xyz) === null && Math.abs(b.xyz[2] - a.xyz[2]) > 1e-3;
const mais = (p: PontoTubo, d: V2, s: number): PontoTubo => ({ xyz: [p.xyz[0] + d[0] * s, p.xyz[1] + d[1] * s, p.xyz[2]], alvo: null });

/** Rumo em planta com que o traçado chega ao primeiro ponto, pelo trecho já existente; `subida` se ele é o topo (ou pé) de uma vertical. */
function chegada(e: EntradaRota, a: PontoTubo): { h: V2; subida: boolean } | null {
  const c = a.alvo ? e.projeto.elements[a.alvo.componentId] : undefined;
  if (!c || !isComponent(c)) return null;
  // Ligado numa peça (curva de um canto): a boca dela já diz o rumo.
  const ext = extremosDoTubo(e.projeto, c);
  if (!ext || !temLadoDeCima(c.familyId)) {
    const boca = portasNoMundo(e.projeto, c).find((l) => l.id === a.alvo?.ligacaoId);
    const d = boca ? rumo([0, 0, 0], [boca.direcaoMundo[0], boca.direcaoMundo[1], 0]) : null;
    return d ? { h: d, subida: false } : null;
  }
  const dist = (p: readonly number[]): number => Math.hypot(p[0]! - a.xyz[0], p[1]! - a.xyz[1], p[2]! - a.xyz[2]);
  const [perto, longe] = dist(ext.a) <= dist(ext.b) ? [ext.a, ext.b] : [ext.b, ext.a];
  const h = rumo(longe, perto);
  if (h) return { h, subida: false };
  const n = ladoDeCima(c);
  const k = perto[2]! > longe[2]! ? -1 : 1;
  const lado = rumo([0, 0, 0], [n[0] * k, n[1] * k, 0]);
  return lado ? { h: lado, subida: true } : null;
}

export function virarForaDaSubida(e: EntradaRota, plano: PlanoCadeia, avisos: string[]): PlanoCadeia {
  if (!e.regras || !temLadoDeCima(e.ctx.familia.id, e.ctx.secaoDuto)) return plano;
  const pts = [...plano.pts];
  const dns = [...plano.dns];
  const inicio = chegada(e, pts[0]!);
  let h = inicio?.h ?? null;
  // Índice do primeiro ponto da subida pendente; -1 = a subida é a que já existe antes de `pts[0]`.
  let subida: number | null = inicio?.subida ? -1 : null;
  const [r0, r1] = recuosDoJoelho(e.projeto, e.regras as RegrasConexao, e.dn, [0, 0, 0], [1, 0, 0], [1, 1, 0]);
  const s = 2 * Math.max(r0, r1) + FOLGA;
  for (let k = 0; k + 1 < pts.length; k++) {
    const de = pts[k]!;
    const para = pts[k + 1]!;
    if (emPe(de, para)) { subida ??= k; continue; }
    const d = rumo(de.xyz, para.xyz);
    if (!d) continue;
    const vira = h !== null && subida !== null && d[0] * h[0] + d[1] * h[1] < 0.99 && d[0] * h[0] + d[1] * h[1] > -0.9;
    const comprimento = Math.hypot(para.xyz[0] - de.xyz[0], para.xyz[1] - de.xyz[1]);
    if (vira && subida !== null && subida >= 0 && comprimento > s + 0.01) {
      // Vira no pé da subida: a vertical anda `s` no rumo novo.
      const movidos = pts.slice(subida, k + 1).map((p) => mais(p, d, s));
      pts.splice(subida + 1, k - subida, ...movidos);
      dns.splice(subida, 0, dns[subida]!);
      k += 1;
      avisos.push('A curva em planta entrou antes da subida: a seção não vira para o lado na vertical.');
    } else if (vira && subida === -1) {
      const curto = mais(de, h!, s);
      pts.splice(k + 1, 1, curto, mais(para, h!, s));
      dns.splice(k, 0, dns[k]!);
      k += 1;
      avisos.push(`A seção não vira para o lado na vertical: o trecho segue ${Math.round(s * 1000)} mm no rumo antigo antes da curva.`);
    }
    h = d;
    subida = null;
  }
  return { pts, dns };
}
