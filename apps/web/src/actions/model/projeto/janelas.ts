/**
 * Janelas depois dos móveis. Cada cômodo abre primeiro a janela que precisa de luz, no trecho de parede externa sem
 * móvel alto, TV, sofá ou cabeceira; na frente, com a medida cheia. Depois a fachada é lida linha por linha: pano cego
 * comprido ganha mais uma abertura, e as janelas de cima procuram o eixo das de baixo.
 */

import { comprimento, regraJanela, JANELAS_BANHO, JANELAS_MENOR, JANELAS_QUARTO, JANELAS_SALA, type GeometriaPavimento, type JanelaNoTrecho, type TipoJanela, type Trecho } from './geometria.ts';
import { tapaJanela } from './mobilia/alturas.ts';
import { caixaDoMovel, cruza, type Movel } from './mobilia/espaco.ts';
import { areaComodo, r4, type Comodo, type PavimentoPlano, type Ret } from './tipos.ts';

/** Maior trecho de parede externa sem abertura que passa sem tratamento (m). */
export const PANO_CEGO = 2.2;
/** Na parede de sala ou jantar virada para a rua ou para a varanda, o limite do pano cego é menor (m). */
const PANO_CEGO_DA_SALA = 2.2;
const CANTO = 0.25;
const JUNTO_DE_VAO = 0.15;

type Uso = Comodo['uso'];
const COMPRIDAS: ReadonlySet<Uso> = new Set(['sala', 'jantar']);

interface Parede {
  readonly t: Trecho;
  readonly c: Comodo;
  readonly h: boolean;
  /** 0 = céu aberto, 1 = varanda, 2 = garagem. */
  readonly fora: number;
  readonly daRua: boolean;
  livres: [number, number][];
}

/** Janela de cima com o eixo perto da de baixo: as duas ficam no mesmo prumo (m). */
const PRUMO = 0.7;

export interface JanelaPosta extends JanelaNoTrecho {
  /** Centro em coordenadas da planta. */
  readonly x: number;
  readonly y: number;
}

export function comporJanelas(pav: PavimentoPlano, g: Pick<GeometriaPavimento, 'trechos' | 'portas'>, moveis: readonly Movel[], vaoEscada: Ret | undefined, baixo: readonly JanelaPosta[]): JanelaPosta[] {
  const usoDe = new Map(pav.comodos.map((c) => [c.chave, c.uso] as const));
  const fechados = pav.comodos.filter((c) => c.uso !== 'varanda' && c.uso !== 'garagem');
  const rua = Math.min(...fechados.flatMap((c) => c.rets.map((r) => r.y0)));
    // Móvel dos dois lados da parede: o da varanda também fica na frente do vidro.
  const cegos = moveis.filter(tapaJanela).map((m) => ({ m, r: caixaDoMovel(m) }));
  const paredes: Parede[] = [];
  for (const t of g.trechos) {
    if (t.tipo !== 'externa') continue;
    const h = Math.abs(t.a.y - t.b.y) < 1e-6;
    for (const c of fechados) {
      if (t.entre[0] !== c.chave && t.entre[1] !== c.chave) continue;
      const outro = t.entre[0] === c.chave ? t.entre[1] : t.entre[0];
      const uso = usoDe.get(outro);
      const fora = outro === 'exterior' ? 0 : uso === 'varanda' ? 1 : uso === 'garagem' ? 2 : -1;
      if (fora < 0) continue;
      const L = comprimento(t);
      const origem = h ? t.a.x : t.a.y;
      const faixa: Ret = h ? { x0: t.a.x, x1: t.b.x, y0: t.a.y - 0.36, y1: t.a.y + 0.36 } : { y0: t.a.y, y1: t.b.y, x0: t.a.x - 0.36, x1: t.a.x + 0.36 };
      // Parede curta de serviço tem de caber a porta e a janela: cantos e folgas mínimos.
      const apertada = c.uso === 'servico';
      const canto = apertada ? 0.1 : CANTO;
      const junto = apertada ? 0.11 : JUNTO_DE_VAO;
      const cortes: [number, number][] = [
        ...g.portas.filter((p) => p.trecho === t).map((p): [number, number] => [p.posicao - p.largura / 2 - junto, p.posicao + p.largura / 2 + junto]),
        ...cegos.filter(({ r }) => cruza(r, faixa)).map(({ r }): [number, number] => (h ? [r.x0 - origem - 0.04, r.x1 - origem + 0.04] : [r.y0 - origem - 0.04, r.y1 - origem + 0.04])),
        // Escada encostada na parede: os degraus cruzariam o vão; a parede da circulação para a varanda ainda
        // recebe janela, que é a luz do hall sobre a escada.
        ...(vaoEscada && cruza(vaoEscada, faixa, 0.02) && !(c.uso === 'circulacao' && fora === 1)
          ? [(h ? [vaoEscada.x0 - origem - 0.1, vaoEscada.x1 - origem + 0.1] : [vaoEscada.y0 - origem - 0.1, vaoEscada.y1 - origem + 0.1]) as [number, number]]
          : []),
      ].sort((a, b) => a[0] - b[0]);
      const livres: [number, number][] = [];
      let cursor = canto;
      for (const [a, b] of [...cortes, [L - canto, L] as [number, number]]) {
        if (a - cursor >= 0.6) livres.push([cursor, a]);
        cursor = Math.max(cursor, b);
      }
      paredes.push({ t, c, h, fora, daRua: h && Math.abs(t.a.y - rua) < 0.05, livres });
    }
  }

  const janelas: JanelaPosta[] = [];
  /** Eixos que valem a pena seguir: cuba da cozinha, mesa de trabalho, janela do pavimento de baixo. */
  const eixos = (w: Parede): number[] => {
    const origem = w.h ? w.t.a.x : w.t.a.y;
    const deMoveis = moveis
      .filter((m) => m.ambiente === w.c.chave && ['fam_base_pia', 'fam_escrivaninha', 'fam_mesa_escritorio_gavetas'].includes(m.familia))
      .filter((m) => Math.abs((w.h ? m.y : m.x) - (w.h ? w.t.a.y : w.t.a.x)) < 0.75)
      .map((m) => (w.h ? m.x : m.y) - origem);
    return [...eixosDeBaixo(w), ...deMoveis];
  };
  /** Eixos das janelas de baixo viradas para o mesmo lado, mesmo em plano um pouco recuado. */
  const eixosDeBaixo = (w: Parede): number[] => {
    const origem = w.h ? w.t.a.x : w.t.a.y;
    const plano = (j: JanelaPosta): number => Math.abs((w.h ? j.y : j.x) - (w.h ? w.t.a.y : w.t.a.x));
    return baixo.filter((j) => plano(j) < (w.daRua ? 1.6 : 0.1) && (Math.abs(j.trecho.a.y - j.trecho.b.y) < 1e-6) === w.h).map((j) => (w.h ? j.x : j.y) - origem);
  };
  const abrir = (w: Parede, vao: [number, number], tipo: TipoJanela, alvo?: number): void => {
    const [a, b] = [vao[0] + tipo.largura / 2, vao[1] - tipo.largura / 2];
    let s = alvo ?? (vao[0] + vao[1]) / 2;
    const origem = w.h ? w.t.a.x : w.t.a.y;
    // Na rua, a de cima vai ao eixo exato da de baixo que caiba no vão, mesmo longe do meio.
    const doPrumo = w.daRua ? eixosDeBaixo(w).filter((v) => v >= a - 1e-6 && v <= b + 1e-6 && !janelas.some((j) => j.trecho === w.t && Math.abs((w.h ? j.x : j.y) - origem - v) < tipo.largura)).sort((x, y) => Math.abs(x - s) - Math.abs(y - s))[0] : undefined;
    if (doPrumo !== undefined && (alvo === undefined || Math.abs(doPrumo - s) < PRUMO * 2)) s = doPrumo;
    else if (alvo === undefined) {
      const e = eixos(w).find((v) => Math.abs(v - s) < PRUMO * 2 && v >= a - 0.25 && v <= b + 0.25);
      if (e !== undefined) s = e;
    }
    s = Math.max(a, Math.min(b, s));
    janelas.push({ trecho: w.t, ambiente: w.c.chave, tipoId: tipo.id, largura: tipo.largura, area: tipo.area, posicao: r4(s), x: w.h ? w.t.a.x + s : w.t.a.x, y: w.h ? w.t.a.y : w.t.a.y + s });
    const [i, f] = [s - tipo.largura / 2 - 0.45, s + tipo.largura / 2 + 0.45];
    w.livres = w.livres.flatMap(([p, q]): [number, number][] => (q <= i || p >= f ? [[p, q]] : ([[p, i], [f, q]] as [number, number][]).filter(([u, v]) => v - u >= 0.6)));
  };
  const medidas = (uso: Uso): readonly TipoJanela[] => (COMPRIDAS.has(uso) ? JANELAS_SALA : uso === 'quarto' || uso === 'escritorio' ? JANELAS_QUARTO : uso === 'cozinha' ? JANELAS_QUARTO.slice(1) : uso === 'banho' || uso === 'lavabo' ? JANELAS_BANHO : JANELAS_MENOR);

  for (const c of fechados) {
    const regra = regraJanela(c.uso, areaComodo(c));
    if (!regra) continue;
    let area = 0;
    for (let n = 0; n < regra.max && area < regra.alvo - 0.01; n++) {
      const vagas = paredes
        .filter((w) => w.c === c && (w.fora < 2 || c.uso === 'lavabo'))
        .flatMap((w) => w.livres.map((vao) => ({ w, vao, cabe: vao[1] - vao[0] })))
        .filter((v) => v.cabe >= (n === 0 ? 0.6 : 1.2))
        .sort(
          (x, y) =>
            // O lavabo na frente abre para a rua, mesmo que seja pela varanda: é o vão da fachada de entrada.
            (c.uso === 'lavabo' ? Number(y.w.daRua || y.w.fora === 1) - Number(x.w.daRua || x.w.fora === 1) : 0) ||
            x.w.fora - y.w.fora ||
            (n === 0 && (COMPRIDAS.has(c.uso) || c.uso === 'quarto' || c.uso === 'escritorio') ? Number(y.w.daRua && y.cabe >= 1.2) - Number(x.w.daRua && x.cabe >= 1.2) : 0) ||
            // Banheiro que ficou na frente abre para a rua: a fachada não fica com um pano cego.
            (c.uso === 'banho' ? Number(y.w.daRua) - Number(x.w.daRua) : 0) ||
            Math.min(y.cabe, 3) - Math.min(x.cabe, 3),
        );
      const v = vagas[0];
      if (!v) break;
      const cabem = regra.tipos.filter((t) => t.largura <= v.cabe + 1e-6);
      if (!cabem.length) break;
      // Na rua a janela tem a medida cheia; nas outras faces, a menor que completa a luz.
      const falta = regra.alvo - area;
      const tipo = v.w.daRua && c.uso !== 'banho' && c.uso !== 'lavabo' ? cabem[0]! : ([...cabem].reverse().find((t) => t.area >= falta - 0.01) ?? cabem[0]!);
      abrir(v.w, v.vao, tipo);
      area += tipo.area;
    }
  }

  // Leitura da fachada: em cada linha contínua, o maior trecho sem abertura.
  const linhas = new Map<string, Parede[]>();
  for (const w of paredes) {
    if (w.fora === 2) continue;
    const chave = `${w.h}|${(w.h ? w.t.a.y : w.t.a.x).toFixed(1)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
    linhas.set(chave, [...(linhas.get(chave) ?? []), w]);
  }
  for (const ws of linhas.values()) {
    for (let vez = 0; vez < 6; vez++) {
      const pos = (w: Parede): [number, number] => (w.h ? [w.t.a.x, w.t.b.x] : [w.t.a.y, w.t.b.y]);
      const ini = Math.min(...ws.map((w) => pos(w)[0]));
      const fim = Math.max(...ws.map((w) => pos(w)[1]));
      const vaos = [
        ...janelas.filter((j) => ws.some((w) => w.t === j.trecho)).map((j) => ({ s: Math.abs(j.trecho.a.y - j.trecho.b.y) < 1e-6 ? j.x : j.y, l: j.largura })),
        ...g.portas.filter((p) => ws.some((w) => w.t === p.trecho)).map((p) => ({ s: (Math.abs(p.trecho.a.y - p.trecho.b.y) < 1e-6 ? p.trecho.a.x : p.trecho.a.y) + p.posicao, l: p.largura })),
      ].sort((a, b) => a.s - b.s);
      const panos: [number, number][] = [];
      let cursor = ini;
      for (const v of [...vaos, { s: fim, l: 0 }]) {
        panos.push([cursor, v.s - v.l / 2]);
        cursor = v.s + v.l / 2;
      }
      const limite = ws.some((w) => w.h && (w.daRua || (w.fora === 1 && COMPRIDAS.has(w.c.uso)))) ? PANO_CEGO_DA_SALA : PANO_CEGO;
      const pano = panos.filter(([a, b]) => b - a > limite).sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
      let abriu = false;
      for (const [a, b] of pano) {
        const meio = (a + b) / 2;
        const op = ws
          .flatMap((w) => w.livres.map((vao) => ({ w, vao, s: Math.max(vao[0] + 0.4, Math.min(vao[1] - 0.4, meio - pos(w)[0])) })))
          .map((o) => ({ ...o, d: Math.abs(o.s + pos(o.w)[0] - meio) }))
          .filter((o) => o.d < (b - a) / 2 - 0.6 && o.w.c.uso !== 'despensa' && !(o.w.fora === 1 && (o.w.c.uso === 'banho' || o.w.c.uso === 'lavabo')))
          .sort((p, q) => p.d - q.d)[0];
        if (!op) continue;
        const cabe = op.vao[1] - op.vao[0];
        // Na rua não entra quadradinho solto em sala ou quarto: ou uma janela de verdade, ou nada.
        const molhado = op.w.c.uso === 'banho' || op.w.c.uso === 'lavabo';
        // Frente sem janela nenhuma é pior que uma pequena.
        const temNaRua = janelas.some((j) => ws.some((w) => w.daRua && w.t === j.trecho));
        const tipo = medidas(op.w.c.uso).find((t) => t.largura <= Math.min(cabe, op.w.daRua ? 2 : 1.5) + 1e-6 && (!op.w.daRua || molhado || t.largura >= 1.2 || !temNaRua));
        if (!tipo) continue;
        abrir(op.w, op.vao, tipo, op.s);
        abriu = true;
        break;
      }
      if (!abriu) break;
    }
  }
  return janelas;
}

/** Metros de fachada em panos cegos além do limite, por pavimento (paredes para céu aberto e varanda). */
export function panosCegos(g: Pick<GeometriaPavimento, 'trechos' | 'portas'>, janelas: readonly JanelaPosta[], usoDe: ReadonlyMap<string, Uso>): number {
  const linhas = new Map<string, Trecho[]>();
  for (const t of g.trechos) {
    if (t.tipo !== 'externa' || t.entre.some((e) => usoDe.get(e) === 'garagem')) continue;
    const h = Math.abs(t.a.y - t.b.y) < 1e-6;
    const chave = `${h}|${(h ? t.a.y : t.a.x).toFixed(1)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
    linhas.set(chave, [...(linhas.get(chave) ?? []), t]);
  }
  let total = 0;
  for (const ts of linhas.values()) {
    const h = Math.abs(ts[0]!.a.y - ts[0]!.b.y) < 1e-6;
    const eixo = h ? 'x' : 'y';
    const pontos = [
      ...janelas.filter((j) => ts.includes(j.trecho)).map((j) => ({ s: j.trecho.a[eixo] + j.posicao, l: j.largura })),
      ...g.portas.filter((p) => ts.includes(p.trecho)).map((p) => ({ s: p.trecho.a[eixo] + p.posicao, l: p.largura })),
    ];
    // Emendas da mesma linha separadas por um recuo contam como panos diferentes.
    const partes = ts.map((t): [number, number] => [t.a[eixo], t.b[eixo]]).sort((a, b) => a[0] - b[0]);
    const juntas: [number, number][] = [];
    for (const p of partes) {
      const u = juntas[juntas.length - 1];
      if (u && p[0] - u[1] < 0.05) u[1] = Math.max(u[1], p[1]);
      else juntas.push([...p]);
    }
    for (const [ini, fim] of juntas) {
      let cursor = ini;
      for (const v of [...pontos.filter((q) => q.s > ini && q.s < fim).sort((a, b) => a.s - b.s), { s: fim, l: 0 }]) {
        total += Math.max(0, v.s - v.l / 2 - cursor - PANO_CEGO);
        cursor = v.s + v.l / 2;
      }
    }
  }
  return total;
}
