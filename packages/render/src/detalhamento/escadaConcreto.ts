/** Concreto do corte longitudinal de um lance: lance, lajes/patamares dos encontros e vigas reais, num contorno só. */
import { union, type Vec2 } from '@hestia/geom';
import { fundoDoLance, perfilDoFundo, perfilDosDegraus, vigaNoCanto, type Encontro, type LanceEscada, type VigaNaLinha } from '@hestia/model';

export interface EncontroNoCorte {
  e: Encontro;
  /** Quanto a armadura avança além da ponta. */
  barras: number;
  /** Até onde a laje/patamar é desenhada, para fora da ponta, e se ela continua além disso. */
  ext: number;
  segue: boolean;
  vigas: VigaNaLinha[];
}

export interface ConcretoDoCorte {
  /** Contornos da união (s, z relativo à base da escada). */
  aneis: Vec2[][];
  /** Vigas em seção, já no mesmo sistema. */
  vigas: { nome: string; secao: string; s0: number; s1: number; z0: number; z1: number }[];
  /** Onde as lajes foram interrompidas. */
  quebras: { s: number; z0: number; z1: number }[];
  minS: number;
  maxS: number;
  minZ: number;
  maxZ: number;
}

const temPlaca = (e: Encontro): boolean => e.tipo === 'patamar' || e.tipo === 'laje';

/** Encontro com a extensão de desenho: o patamar inteiro; da laje, o bastante para mostrar a ancoragem (`barras`). */
export function encontroNoCorte(e: Encontro, barras: number): EncontroNoCorte {
  const n = e.naLinha(0.5);
  const vigas = [n.perto, n.longe].filter((v): v is VigaNaLinha => !!v);
  const unicas = vigas.filter((v, i) => vigas.findIndex((o) => o.id === v.id) === i);
  const fimViga = Math.max(0, ...unicas.map((v) => v.u1));
  if (e.tipo === 'patamar') return { e, barras, ext: n.alcance, segue: false, vigas: unicas };
  if (e.tipo !== 'laje') return { e, barras, ext: 0, segue: false, vigas: unicas };
  const quer = Math.max(barras + 0.2, fimViga + 0.2, 0.45);
  return { e, barras, ext: Math.min(n.alcance, quer), segue: n.alcance > quer + 1e-6, vigas: unicas };
}

/** Topo (degraus) de um lance entre `sA` e `sB`; além da última quina vale o piso de chegada. */
function topoDoTrecho(l: LanceEscada, sA: number, sB: number): Vec2[] {
  const nivel = (s: number): number => (l.liso ? l.za + l.tan * Math.max(0, Math.min(l.L, s)) : l.za + l.espelho * Math.max(0, Math.min(l.n, Math.floor((s - l.s0) / l.passo + 1e-6) + 1)));
  const meio = perfilDosDegraus(l).filter((p) => p.x > sA + 1e-6 && p.x < sB - 1e-6);
  return [{ x: sA, y: nivel(sA) }, ...meio, { x: sB, y: nivel(sB - 2e-6) }];
}

export function concretoDoCorte(l: LanceEscada, ini: EncontroNoCorte, fim: EncontroNoCorte, z0: number, nomes?: ReadonlyMap<string, string>): ConcretoDoCorte {
  const nivelIni = temPlaca(ini.e) || (ini.e.tipo === 'nada' && Number.isFinite(ini.e.zFundo)) ? ini.e.zFundo : null;
  const nivelFim = temPlaca(fim.e) ? fim.e.zFundo : null;
  const rel = (p: Vec2): Vec2 => ({ x: p.x, y: p.y - z0 });
  const pecas: Vec2[][] = [];
  const topo = perfilDosDegraus(l).filter((p) => p.x >= -1e-9);
  // Com viga numa ponta o lance morre nela e a laje segue plana do outro lado.
  const vigaDaSaida = ini.e.tipo === 'laje' ? vigaNoCanto(ini.e.naLinha(0.5)) : null;
  const vigaDaChegada = vigaNoCanto(fim.e.naLinha(0.5));
  const vigaIni = vigaDaSaida ? -vigaDaSaida.u1 : -Infinity;
  // A laje do outro lado é plana já a partir da face encostada no lance: não há cunha sob a viga.
  const planaDe = vigaDaChegada ? l.L + Math.max(0, vigaDaChegada.u0) + 1e-6 : Infinity;
  const planaAte = vigaDaSaida ? -Math.max(0, vigaDaSaida.u0) - 1e-6 : -Infinity;
  pecas.push([...perfilDoFundo(l, 0, l.L, nivelIni, nivelFim, Infinity, vigaIni), ...[...topo].reverse()].map(rel));
  const vigas: ConcretoDoCorte['vigas'] = [];
  const quebras: ConcretoDoCorte['quebras'] = [];
  // Escada reta: o começo do lance do outro lado do patamar aparece, porque a barra da laje entra nele.
  for (const q of [ini, fim]) {
    const viz = q.e.continuo;
    if (!viz) continue;
    const o = viz.lance;
    const trecho = Math.min(o.L, Math.max(0.55, q.barras - viz.vao + 0.15));
    const chega = q.e.lado === 'ini';
    const nivel = q.e.zFundo;
    // O lance que chega só encontra o fundo do patamar adiante da sua ponta: a cunha entra neste corte também.
    const dobra = chega ? o.s0 + (nivel + o.tv - o.za) / o.tan : 0;
    const [sA, sB] = chega ? [o.L - trecho, Math.max(o.L, Math.min(dobra, o.L + viz.vao))] : [0, trecho];
    const desloca = chega ? -viz.vao - o.L : l.L + viz.vao;
    const baixo = perfilDoFundo(o, sA, sB, chega ? null : nivel, chega ? nivel : null);
    pecas.push([...baixo, ...topoDoTrecho(o, sA, sB).reverse()].map((p) => rel({ x: p.x + desloca, y: p.y })));
    const fora = chega ? sA : sB;
    const topo = topoDoTrecho(o, sA, sB);
    const zFora = topo[chega ? 0 : topo.length - 1]!.y;
    quebras.push({ s: fora + desloca, z0: fundoDoLance(o, fora, null, null) - z0, z1: zFora - z0 });
  }
  for (const q of [ini, fim]) {
    const sinal = q.e.lado === 'ini' ? -1 : 1;
    const ponta = q.e.lado === 'ini' ? 0 : l.L;
    if (temPlaca(q.e) && q.ext > 1e-3) {
      const sFora = ponta + sinal * q.ext;
      const sA = Math.min(ponta, sFora);
      const sB = Math.max(ponta, sFora);
      pecas.push([...perfilDoFundo(l, sA, sB, nivelIni, nivelFim, planaDe, planaAte), { x: sB, y: q.e.zTopo }, { x: sA, y: q.e.zTopo }].map(rel));
      if (q.segue) quebras.push({ s: sFora, z0: fundoDoLance(l, sFora, nivelIni, nivelFim, planaDe, planaAte) - z0, z1: q.e.zTopo - z0 });
    }
    for (const v of q.vigas) {
      const a = ponta + sinal * v.u0;
      const b = ponta + sinal * v.u1;
      const r = { nome: nomes?.get(v.id) ?? v.nome, secao: v.secao, s0: Math.min(a, b), s1: Math.max(a, b), z0: v.z0 - z0, z1: v.z1 - z0 };
      vigas.push(r);
      pecas.push([{ x: r.s0, y: r.z0 }, { x: r.s1, y: r.z0 }, { x: r.s1, y: r.z1 }, { x: r.s0, y: r.z1 }]);
    }
  }
  const aneis = union(...pecas.map((r) => [[r]])).flatMap((poly) => poly);
  const todos = pecas.flat();
  return {
    aneis,
    vigas,
    quebras,
    minS: Math.min(...todos.map((p) => p.x)),
    maxS: Math.max(...todos.map((p) => p.x)),
    minZ: Math.min(...todos.map((p) => p.y)),
    maxZ: Math.max(...todos.map((p) => p.y)),
  };
}
