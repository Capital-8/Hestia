import type { Ring, Vec2 } from '@hestia/geom';
import type { SectionBeyond } from '@hestia/engine';

/** Chave de um segmento (sem sentido) a 0,1 mm, para achar a divisa que duas faixas da mesma camada compartilham. */
const chaveDoSegmento = (a: Vec2, b: Vec2): string => {
  const f = (q: Vec2): string => `${Math.round(q.x * 1e4)},${Math.round(q.y * 1e4)}`;
  const ka = f(a), kb = f(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
};

/**
 * Emendas de facetas: numa parede curva (e inclinada) a face vista além do corte vem em uma faixa por faceta do arco, e a divisa
 * entre duas faixas da MESMA parede e camada é só a emenda da triangulação do arco, não uma aresta real. Devolve, por faixa, as
 * chaves dos segmentos que ela divide com outra faixa da mesma parede e camada (o contorno real de cada uma fica intacto).
 */
export function emendasDeFacetas(beyond: readonly SectionBeyond[]): Map<SectionBeyond, Set<string>> {
  const dono = new Map<string, Set<SectionBeyond>>();
  for (const b of beyond) {
    if (b.wallId === undefined) continue;
    const grupo = `${b.wallId}|${b.layerIndex}|${b.materialId}|`;
    for (const ring of b.polygons.flat()) {
      for (let i = 0; i < ring.length; i++) {
        const k = grupo + chaveDoSegmento(ring[i]!, ring[(i + 1) % ring.length]!);
        (dono.get(k) ?? dono.set(k, new Set()).get(k)!).add(b);
      }
    }
  }
  const out = new Map<SectionBeyond, Set<string>>();
  for (const [k, bs] of dono) {
    if (bs.size < 2) continue;
    for (const b of bs) (out.get(b) ?? out.set(b, new Set()).get(b)!).add(k);
  }
  return out;
}

/** O anel como traços: com `emendas`, os segmentos que são emenda de faceta saem, e o resto vira polilinhas abertas. */
export function tracosSemEmendas(ring: Ring, grupo: string, emendas: ReadonlySet<string> | undefined): Array<{ pts: Ring; closed: boolean }> {
  if (!emendas || ring.length < 3) return [{ pts: ring, closed: true }];
  const n = ring.length;
  const emenda = (i: number): boolean => emendas.has(grupo + chaveDoSegmento(ring[i]!, ring[(i + 1) % n]!));
  if (!Array.from({ length: n }, (_, i) => i).some(emenda)) return [{ pts: ring, closed: true }];
  const out: Array<{ pts: Ring; closed: boolean }> = [];
  let corrente: Ring = [];
  // Começa num segmento que é emenda, para não partir uma sequência de segmentos reais no meio.
  const ini = Array.from({ length: n }, (_, i) => i).find(emenda)!;
  for (let m = 1; m <= n; m++) {
    const i = (ini + m) % n;
    if (emenda(i)) { if (corrente.length > 1) out.push({ pts: corrente, closed: false }); corrente = []; continue; }
    if (corrente.length === 0) corrente.push(ring[i]!);
    corrente.push(ring[(i + 1) % n]!);
  }
  if (corrente.length > 1) out.push({ pts: corrente, closed: false });
  return out;
}
