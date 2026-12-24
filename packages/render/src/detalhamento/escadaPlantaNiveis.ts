/** Níveis e nomes dos patamares na planta da escada (e da rampa), em lugar livre. */
import type { Vec2 } from '@hestia/geom';
import { encontroDoLance, type LanceEscada, type Project, type Stair, type VizinhosEscada } from '@hestia/model';
import { cotaDeNivel, cruzaCaixa, textoCotaDecimal, tracosDesenhados, type Segmento } from './escadaDesdobrada.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import { nivelDaPonta } from './escadaRecorte.ts';
import type { Pincel } from './pincel.ts';
import { tx } from './textos.ts';
import type { OpcoesDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
type NoPlano = (q: Vec2) => Vec2;

/** Patamar com o círculo dividido (nome e espessura) e o nível dele; os níveis de saída e de chegada. */
export function niveis(
  p: Pincel,
  project: Project,
  stair: Stair,
  lances: readonly LanceEscada[],
  patamares: readonly { ci: number; poly: Vec2[] }[],
  plano: NoPlano,
  lang: NonNullable<OpcoesDetalhe['lang']>,
  distribuicoes: readonly Segmento[],
  viz: VizinhosEscada,
): Nivel[] {
  const saida: Nivel[] = [];
  const espessura = project.stairTypes[stair.typeId]?.landingThickness || lances[0]?.esp || 0.15;
  for (const q of patamares) {
    const h = `h=${textoCotaDecimal(espessura, lang)}`;
    const r = p.m(Math.max(larguraTextoMm(h, E.texto.notaMm) / 2 + 1.2, 4.5));
    // Na rampa o nível do patamar vai logo abaixo do círculo: o lugar do círculo já reserva o dele.
    const sob = lances[0]?.liso ? p.m(8) : 0;
    const c = lugarLivre(p, q.poly.map(plano), r, distribuicoes, sob);
    p.linha('cota', p.pontosArco(c, r, 0, 360, 40));
    p.seg('cota', { x: c.x - r, y: c.y }, { x: c.x + r, y: c.y });
    p.texto({ x: c.x, y: c.y + p.m(1) }, `${tx(lang, lances[0]?.liso ? 'lanceSiglaRampa' : 'lanceSigla')}${q.ci + 1}`, { center: true, fontMm: E.texto.notaMm });
    p.texto({ x: c.x, y: c.y - p.m(E.texto.notaMm * 0.8 + 0.6) }, h, { center: true, fontMm: E.texto.notaMm });
    const antes = lances.filter((l) => l.ci < q.ci).pop();
    const anel = q.poly.map(plano);
    const perto = [2, 6, 10].flatMap((d) => [0, -10, 10, -18, 18].flatMap((dx) => [{ x: c.x + p.m(dx), y: c.y + r + p.m(d) }, { x: c.x + p.m(dx), y: c.y - r - p.m(d + 4) }]));
    const embaixo = sob ? [{ x: c.x - p.m(2), y: c.y - r - p.m(6.5) }] : [];
    if (antes) saida.push({ texto: textoCotaDecimal(antes.zb, lang), candidatos: [...embaixo, ...perto.filter((v) => dentro(v, anel)), ...perto] });
  }
  const primeiro = lances[0];
  const ultimo = lances[lances.length - 1];
  const tipo = project.stairTypes[stair.typeId];
  for (const [l, s, sentido, lado] of [[primeiro, 0, -1, 'ini'], [ultimo, ultimo?.L ?? 0, 1, 'fim']] as const) {
    if (!l || !tipo) continue;
    const z = nivelDaPonta(encontroDoLance(stair, tipo, lances, viz, l, lado), l);
    // Do lado de fora da ponta primeiro; depois para dentro do lance.
    const candidatos = [0.25, 0.4, 0.6, 0.85, -0.3, -0.55, -0.8].flatMap((d) => [0.3, 0.55, 0.8, 0.1, 0.95].map((f) => plano(l.ponto(s + sentido * d, f))));
    saida.push({ texto: textoCotaDecimal(z, lang), candidatos });
  }
  return saida;
}

export interface Nivel {
  texto: string;
  candidatos: Vec2[];
}

const dentro = (q: Vec2, anel: readonly Vec2[]): boolean =>
  anel.reduce((n, a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    return a.y > q.y !== b.y > q.y && q.x < a.x + ((q.y - a.y) * (b.x - a.x)) / (b.y - a.y) ? !n : n;
  }, false);

export function nivelEmLugarLivre(p: Pincel, candidatos: readonly Vec2[], texto: string, apoios: readonly Vec2[][]): void {
  const linhas = tracosDesenhados(p);
  const largura = p.m(2.4 + larguraTextoMm(texto, E.texto.notaMm));
  const altura = p.m(2.4 + E.texto.notaMm + 1);
  const livre = (q: Vec2): boolean => {
    const c = { x0: q.x - p.m(1.6), y0: q.y - p.m(0.3), x1: q.x + largura, y1: q.y + altura };
    return !linhas.some((s) => cruzaCaixa(s, c)) && !p.colideTexto(c, p.m(0.3)) && !apoios.some((a) => dentro(q, a));
  };
  const q = candidatos.find(livre) ?? candidatos[0]!;
  cotaDeNivel(p, q.x, q.y, texto);
}

/** Ponto do patamar mais longe das barras já desenhadas, para o círculo não cair sobre elas. */
function lugarLivre(p: Pincel, poly: readonly Vec2[], r: number, distribuicoes: readonly Segmento[], sob: number): Vec2 {
  const meio = { x: poly.reduce((s, v) => s + v.x, 0) / poly.length, y: poly.reduce((s, v) => s + v.y, 0) / poly.length };
  const barras = p.lista().strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').flatMap((s) => s.pts.slice(1).map((b, i) => [s.pts[i]!, b] as const));
  const ate = (c: Vec2): number =>
    Math.min(
      Infinity,
      ...[...barras, ...distribuicoes].map(([a, b]) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(c.x - a.x - dx * t, c.y - a.y - dy * t);
      }),
    );
  // Com algo embaixo do círculo, o ponto dele também precisa estar livre e dentro do patamar.
  const folga = (c: Vec2): number => {
    if (!sob) return ate(c);
    const baixo = { x: c.x, y: c.y - r - sob / 2 };
    return dentro({ x: c.x, y: c.y - r - sob }, poly) && dentro({ x: c.x, y: c.y + r }, poly) ? Math.min(ate(c), ate(baixo) + r - sob / 2) : 0;
  };
  // Do meio para os cantos, em passos, só dentro do patamar.
  const candidatos = [meio, ...[0.5, 0.3, 0.7, 0.85].flatMap((t) => poly.flatMap((v, i) => {
    const w = poly[(i + 1) % poly.length]!;
    return [v, { x: (v.x + w.x) / 2, y: (v.y + w.y) / 2 }].map((q) => ({ x: meio.x + (q.x - meio.x) * t, y: meio.y + (q.y - meio.y) * t }));
  }))];
  return candidatos.find((c) => folga(c) > r + p.m(4)) ?? candidatos.find((c) => folga(c) > r + p.m(1)) ?? candidatos.sort((a, b) => folga(b) - folga(a))[0]!;
}
