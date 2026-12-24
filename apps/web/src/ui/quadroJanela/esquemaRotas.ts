import type { TerminalEsquema } from './esquemaTipos.ts';

/*
 * Traçado dos fios no desenho: canaletas horizontais entre as fileiras e dutos verticais nas laterais. Cada fio (ou
 * cada nó comum, como o pente que sai de um mesmo borne) ganha a própria pista, sem correr por cima de outro.
 */

export const PASSO_PISTA = 9;
const MARGEM_PISTA = 12;
const ALTURA_CANAL_MIN = 26;
const DUTO_MIN = 22;

export interface FioParaRotear { id: string; a: TerminalEsquema; b: TerminalEsquema }

export interface PlanoDeRotas {
  /** Altura de cada canaleta. */
  alturaCanal: number[];
  dutoEsquerdo: number;
  dutoDireito: number;
  /** Pontos do fio, dados o topo de cada canaleta e as bordas da área central. */
  pontos: (fio: FioParaRotear, topoCanal: readonly number[], xEsq: number, xDir: number, deslocX: number) => Array<[number, number]>;
}

interface Pedido { chave: string; grupo: number; ini: number; fim: number }

/** Distribui pedidos em pistas: mesmo nó na mesma pista; pistas reaproveitadas só sem sobrepor. */
function distribuir(pedidos: readonly Pedido[], folga: number): { pista: Map<string, number>; total: number } {
  const unidos = new Map<string, Pedido>();
  for (const p of pedidos) {
    const u = unidos.get(p.chave);
    if (!u) unidos.set(p.chave, { ...p });
    else {
      u.ini = Math.min(u.ini, p.ini);
      u.fim = Math.max(u.fim, p.fim);
      u.grupo = Math.min(u.grupo, p.grupo);
    }
  }
  const pista = new Map<string, number>();
  let total = 0;
  const grupos = [...new Set([...unidos.values()].map((p) => p.grupo))].sort((a, b) => a - b);
  for (const g of grupos) {
    const fins: number[] = [];
    const doGrupo = [...unidos.values()].filter((p) => p.grupo === g).sort((a, b) => a.ini - b.ini || a.fim - b.fim || a.chave.localeCompare(b.chave));
    for (const p of doGrupo) {
      let i = fins.findIndex((fim) => fim + folga < p.ini);
      if (i < 0) { i = fins.length; fins.push(p.fim); } else fins[i] = p.fim;
      pista.set(p.chave, total + i);
    }
    total += fins.length;
  }
  return { pista, total };
}

export function planejarRotas(fios: readonly FioParaRotear[], canais: number, larguraCentral: number): PlanoDeRotas {
  const grau = new Map<string, number>();
  for (const f of fios) for (const id of [f.a.id, f.b.id]) grau.set(id, (grau.get(id) ?? 0) + 1);
  const noDe = (f: FioParaRotear): string => {
    const ga = grau.get(f.a.id) ?? 0;
    const gb = grau.get(f.b.id) ?? 0;
    if (ga < 2 && gb < 2) return f.id;
    return ga >= gb ? f.a.id : f.b.id;
  };
  const ladoDe = (f: FioParaRotear): 'e' | 'd' => ((f.a.x + f.b.x) / 2 < larguraCentral / 2 ? 'e' : 'd');

  const porCanal: Pedido[][] = Array.from({ length: canais }, () => []);
  const porDuto: Record<'e' | 'd', Pedido[]> = { e: [], d: [] };
  const vemDeCima = (t: TerminalEsquema): boolean => t.face === 'baixo';
  for (const f of fios) {
    const chave = noDe(f);
    if (f.a.canal === f.b.canal) {
      const grupo = vemDeCima(f.a) && vemDeCima(f.b) ? 0 : !vemDeCima(f.a) && !vemDeCima(f.b) ? 2 : 1;
      porCanal[f.a.canal]!.push({ chave, grupo, ini: Math.min(f.a.x, f.b.x), fim: Math.max(f.a.x, f.b.x) });
      continue;
    }
    const lado = ladoDe(f);
    for (const t of [f.a, f.b]) {
      porCanal[t.canal]!.push({ chave: `${chave}|${lado}`, grupo: vemDeCima(t) ? 0 : 2, ini: lado === 'e' ? 0 : t.x, fim: lado === 'e' ? t.x : larguraCentral });
    }
    porDuto[lado].push({ chave: `${chave}|${lado}`, grupo: 0, ini: Math.min(f.a.canal, f.b.canal), fim: Math.max(f.a.canal, f.b.canal) });
  }

  const canaisProntos = porCanal.map((p) => distribuir(p, 14));
  const dutoE = distribuir(porDuto.e, 0.5);
  const dutoD = distribuir(porDuto.d, 0.5);

  return {
    alturaCanal: canaisProntos.map((c) => Math.max(ALTURA_CANAL_MIN, c.total * PASSO_PISTA + 2 * MARGEM_PISTA)),
    dutoEsquerdo: DUTO_MIN + dutoE.total * PASSO_PISTA,
    dutoDireito: DUTO_MIN + dutoD.total * PASSO_PISTA,
    pontos: (f, topoCanal, xEsq, xDir, deslocX) => {
      const chave = noDe(f);
      const a: [number, number] = [f.a.x + deslocX, f.a.y];
      const b: [number, number] = [f.b.x + deslocX, f.b.y];
      const yDaPista = (canal: number, k: string): number => topoCanal[canal]! + MARGEM_PISTA + (canaisProntos[canal]!.pista.get(k) ?? 0) * PASSO_PISTA;
      if (f.a.canal === f.b.canal) {
        const y = yDaPista(f.a.canal, chave);
        return [a, [a[0], y], [b[0], y], b];
      }
      const lado = ladoDe(f);
      const k = `${chave}|${lado}`;
      const pista = (lado === 'e' ? dutoE : dutoD).pista.get(k) ?? 0;
      const x = lado === 'e' ? xEsq - 11 - pista * PASSO_PISTA : xDir + 11 + pista * PASSO_PISTA;
      const ya = yDaPista(f.a.canal, k);
      const yb = yDaPista(f.b.canal, k);
      return [a, [a[0], ya], [x, ya], [x, yb], [b[0], yb], b];
    },
  };
}

/** Caminho SVG com cantos arredondados. */
export function caminhoArredondado(pontos: ReadonlyArray<readonly [number, number]>, raio = 5): string {
  const p = pontos.filter((pt, i) => i === 0 || Math.hypot(pt[0] - pontos[i - 1]![0], pt[1] - pontos[i - 1]![1]) > 0.01);
  if (p.length < 2) return '';
  const n = (v: number): string => String(Math.round(v * 10) / 10);
  let d = `M ${n(p[0]![0])} ${n(p[0]![1])}`;
  for (let i = 1; i < p.length - 1; i += 1) {
    const [ax, ay] = p[i - 1]!;
    const [bx, by] = p[i]!;
    const [cx, cy] = p[i + 1]!;
    const l1 = Math.hypot(bx - ax, by - ay);
    const l2 = Math.hypot(cx - bx, cy - by);
    const r = Math.min(raio, l1 / 2, l2 / 2);
    d += ` L ${n(bx - ((bx - ax) / l1) * r)} ${n(by - ((by - ay) / l1) * r)}`;
    d += ` Q ${n(bx)} ${n(by)} ${n(bx + ((cx - bx) / l2) * r)} ${n(by + ((cy - by) / l2) * r)}`;
  }
  const u = p[p.length - 1]!;
  return `${d} L ${n(u[0])} ${n(u[1])}`;
}
