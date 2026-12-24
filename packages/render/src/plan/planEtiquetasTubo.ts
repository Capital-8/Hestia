import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { wallThicknessOf, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { EtiquetaMep } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import type { LabelOp } from './types.ts';

/*
 * Etiquetas de tubo na planta: o que elas não podem cobrir (paredes e tubos) e a união dos trechos seguidos que repetem o texto.
 */

/** Trecho reto a que cada etiqueta de tubo pertence (o rótulo guardado em cache é o mesmo objeto). */
export const TRECHO_DO_ROTULO = new WeakMap<LabelOp, { a: Vec2; b: Vec2 }>();

/** Vão (m) entre dois trechos da mesma reta que ainda conta como o mesmo ramal (o lugar de um tê ou de uma luva). */
const VAO_DO_RAMAL = 0.5;

/** Segmento `a`–`b` como caixas curtas de meia largura `meia` (trecho inclinado não vira um bloco do tamanho do ambiente). */
function caixasAoLongo(a: readonly [number, number], b: readonly [number, number], meia: number, caixas: CaixaRotulo[]): void {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3));
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [a[0] + ((b[0] - a[0]) * i) / n, a[0] + ((b[0] - a[0]) * (i + 1)) / n];
    const [y0, y1] = [a[1] + ((b[1] - a[1]) * i) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n];
    caixas.push({ minX: Math.min(x0, x1) - meia, minY: Math.min(y0, y1) - meia, maxX: Math.max(x0, x1) + meia, maxY: Math.max(y0, y1) + meia });
  }
}

/** Paredes e o eixo de cada tubo do nível, com a largura desenhada. */
export function caixasDeParedesETubos(p: Project, levelId: string): CaixaRotulo[] {
  const caixas: CaixaRotulo[] = [];
  for (const e of Object.values(p.elements)) {
    if ((e.kind !== 'wall' && e.kind !== 'component') || e.levelId !== levelId) continue;
    if (e.kind === 'wall') {
      const tipo = p.wallTypes[e.typeId];
      caixasAoLongo([e.a.x, e.a.y], [e.b.x, e.b.y], (tipo ? wallThicknessOf(tipo) : 0.15) / 2, caixas);
      continue;
    }
    const categoria = p.componentFamilies?.[e.familyId]?.categoria;
    if (categoria !== 'tubulacao' && categoria !== 'eletroduto') continue;
    const [a, b] = ligacoesDoComponenteNoMundo(resolverComponente(p, e), e);
    if (!a || !b) continue;
    const dn = typeof e.values?.DN === 'number' ? e.values.DN : 50;
    caixasAoLongo([a.posicaoMundo[0], a.posicaoMundo[1]], [b.posicaoMundo[0], b.posicaoMundo[1]], dn / 2000, caixas);
  }
  return caixas;
}

/** Trechos seguidos, alinhados e com o mesmo texto (DN e cota) levam uma etiqueta só: a do trecho mais comprido. */
export function unirTrechosIguais(itens: readonly EtiquetaMep[]): EtiquetaMep[] {
  const fora = new Set<EtiquetaMep>();
  const grupos = new Map<string, EtiquetaMep[]>();
  for (const it of itens) {
    if (!TRECHO_DO_ROTULO.has(it.label)) continue;
    const chave = `${it.label.text}|${it.label.color ?? ''}`;
    const g = grupos.get(chave);
    if (g) g.push(it);
    else grupos.set(chave, [it]);
  }
  for (const grupo of grupos.values()) {
    const comprimento = (it: EtiquetaMep): number => { const t = TRECHO_DO_ROTULO.get(it.label)!; return Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y); };
    const restam = [...grupo].sort((x, y) => comprimento(y) - comprimento(x));
    while (restam.length > 1) {
      const base = restam.shift()!;
      const { a, b } = TRECHO_DO_ROTULO.get(base.label)!;
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-6) continue;
      const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
      const s = (q: Vec2): number => (q.x - a.x) * u.x + (q.y - a.y) * u.y;
      const afastado = (q: Vec2): number => Math.abs((q.x - a.x) * u.y - (q.y - a.y) * u.x);
      let [ini, fim] = [0, L];
      // Cresce o ramal enquanto houver um trecho da mesma reta encostado nas pontas.
      for (let achou = true; achou;) {
        achou = false;
        for (let i = restam.length - 1; i >= 0; i--) {
          const t = TRECHO_DO_ROTULO.get(restam[i]!.label)!;
          if (afastado(t.a) > 0.02 || afastado(t.b) > 0.02) continue;
          const [s0, s1] = [Math.min(s(t.a), s(t.b)), Math.max(s(t.a), s(t.b))];
          if (s0 > fim + VAO_DO_RAMAL || s1 < ini - VAO_DO_RAMAL) continue;
          [ini, fim] = [Math.min(ini, s0), Math.max(fim, s1)];
          fora.add(restam[i]!);
          restam.splice(i, 1);
          achou = true;
        }
      }
    }
  }
  return itens.filter((it) => !fora.has(it));
}

/** Passos (mm de papel) da etiqueta de tubo: primeiro para os lados do trecho, depois cada vez mais longe (fora da parede). */
const PASSOS_TUBO_MM: readonly (readonly [number, number])[] = [1.5, 3, 4.5, 6, 8, 10, 13, 17, 22, 28].flatMap((r) =>
  ([[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => [x * r, y * r] as const),
);

/** Une os trechos repetidos (`unir`: falso quando o usuário escolheu as etiquetas, que então saem em todos os trechos) e diz o que a etiqueta de tubo não pode cobrir nem cruzar. */
export function comoEtiquetasDeTubo(p: Project, levelId: string, escala: number, itens: readonly EtiquetaMep[], unir = true): EtiquetaMep[] {
  if (!itens.some((it) => TRECHO_DO_ROTULO.has(it.label))) return [...itens];
  // Folga de 0,4 mm de papel em volta do traço.
  const folga = (0.4 * escala) / 1000;
  const obstaculos = caixasDeParedesETubos(p, levelId).map((c) => ({ minX: c.minX - folga, minY: c.minY - folga, maxX: c.maxX + folga, maxY: c.maxY + folga }));
  return (unir ? unirTrechosIguais(itens) : [...itens]).map((it) => (TRECHO_DO_ROTULO.has(it.label) ? { ...it, posicionamento: { passos: PASSOS_TUBO_MM, obstaculos, semCruzar: true } } : it));
}
