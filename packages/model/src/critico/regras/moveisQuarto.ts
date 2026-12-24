/**
 * Móveis do quarto como um arquiteto os confere: cabeceira em parede sem vão, um criado de cada lado encostado na
 * cama, passagem nos lados e no pé, e armário com folga na frente e caminho desde a porta. Só valem com móveis postos.
 */

import { pointInPolygon, type Vec2 } from '@hestia/geom';
import { arestasDoAnel, distanciaAoSegmento, penetracao } from '../geometriaMoveis.ts';
import { distSeg } from '../geometria.ts';
import { TETO_REPROVADO } from '../notaArquitetonica.ts';
import type { AberturaAnalisavel, Ambiente, MovelResumo, PavimentoAnalisavel, ProblemaCritico, Regra } from '../tipos.ts';
import { m1, nomeDe, porPavimento, problema } from './util.ts';

/** Passagem livre nos lados e no pé da cama e na frente do armário (m). */
export const PASSAGEM_QUARTO = 0.6;
/** Largura a partir da qual a cama é de casal e pede os dois lados livres e dois criados (m). */
const CAMA_DE_CASAL = 1.2;
const FOLGA_CRIADO = 0.05;
const CRIADO_DA_CABECEIRA = 0.45;
const ENCOSTADA = 0.08;
const CELULA = 0.05;

const reprovar = (p: ProblemaCritico): ProblemaCritico => ({ ...p, tetoNota: TETO_REPROVADO });
const obstrui = (m: MovelResumo): boolean => m.categoria !== 'luminaria' && m.categoria !== 'ponto_tecnico' && m.z < 1 && (m.altura === null || m.altura > 0.15);
const temMovel = (categoria: MovelResumo['categoria']) => (c: { planta: { pavimentos: PavimentoAnalisavel[] } }): boolean =>
  c.planta.pavimentos.some((p) => p.moveis.some((m) => m.categoria === categoria));

const escalar = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;

/** Caixa do móvel no referencial da própria frente: `u` sai da cabeceira (ou do fundo), `v` atravessa. */
function eixos(m: MovelResumo): { u: Vec2; v: Vec2; u0: number; u1: number; v0: number; v1: number; em: (u: number, v: number) => Vec2 } | null {
  if (!m.frente) return null;
  const u = m.frente;
  const v = { x: -u.y, y: u.x };
  const us = m.retangulo.map((q) => escalar(q, u));
  const vs = m.retangulo.map((q) => escalar(q, v));
  return {
    u,
    v,
    u0: Math.min(...us),
    u1: Math.max(...us),
    v0: Math.min(...vs),
    v1: Math.max(...vs),
    em: (a, b) => ({ x: u.x * a + v.x * b, y: u.y * a + v.y * b }),
  };
}

const doAmbiente = (pav: PavimentoAnalisavel, m: MovelResumo): Ambiente | undefined => pav.ambientes.find((a) => a.id === m.ambienteId);
const abertasPara = (pav: PavimentoAnalisavel, amb: Ambiente): AberturaAnalisavel[] => pav.aberturas.filter((o) => amb.aberturaIds.includes(o.id));

/** Menor distância livre das amostras, na direção dada, até parede ou móvel (os de `ignorar` não contam). */
function livre(pav: PavimentoAnalisavel, amb: Ambiente, m: MovelResumo, amostras: Vec2[], direcao: Vec2, ignorar: (o: MovelResumo) => boolean): number {
  const segs: Array<[Vec2, Vec2]> = [...amb.poligono.flatMap((anel) => arestasDoAnel(anel))];
  for (const o of pav.moveis) {
    if (o.id === m.id || o.ambienteId !== amb.id || !obstrui(o) || ignorar(o)) continue;
    segs.push(...arestasDoAnel(o.retangulo));
  }
  return Math.min(...amostras.map((p) => distanciaAoSegmento(p, direcao, segs)));
}

export const CAMA_CABECEIRA: Regra = {
  id: 'mob.cabeceira',
  familia: 'mobiliario',
  titulo: 'Cabeceira fora de parede cheia',
  nivelPadrao: 'importante',
  aplica: temMovel('cama'),
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.moveis.flatMap((m) => {
        if (m.categoria !== 'cama') return [];
        const amb = doAmbiente(pav, m);
        const e = eixos(m);
        if (!amb || !e) return [];
        const costas = { x: -e.u.x, y: -e.u.y };
        const amostras = [0.1, 0.5, 0.9].map((t) => e.em(e.u0 + 0.002, e.v0 + (e.v1 - e.v0) * t));
        const solta = livre(pav, amb, m, amostras, costas, () => true) > ENCOSTADA;
        const noVao = abertasPara(pav, amb).some((o) => {
          if (Math.abs(escalar(o.centro, e.u) - e.u0) > o.espessuraParede / 2 + 0.15 || Math.abs(escalar(o.u, e.v)) < 0.9) return false;
          const c = escalar(o.centro, e.v);
          return c + o.largura / 2 > e.v0 + 0.02 && c - o.largura / 2 < e.v1 - 0.02;
        });
        if (!solta && !noVao) return [];
        return [
          reprovar(
            problema(CAMA_CABECEIRA, pav, {
              ambienteIds: [amb.id],
              elementoIds: [m.id],
              mensagem: solta ? `A cabeceira da cama em ${nomeDe(amb)} não encosta numa parede.` : `A cabeceira da cama em ${nomeDe(amb)} fica sob janela ou em vão de porta.`,
              sugestao: 'Encostar a cabeceira num trecho de parede sem vão da largura da cama.',
            }),
          ),
        ];
      }),
    );
  },
};

export const CAMA_CRIADOS: Regra = {
  id: 'mob.criados',
  familia: 'mobiliario',
  titulo: 'Cama de casal sem um criado de cada lado',
  nivelPadrao: 'importante',
  aplica: temMovel('cama'),
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.moveis.flatMap((m) => {
        if (m.categoria !== 'cama') return [];
        const amb = doAmbiente(pav, m);
        const e = eixos(m);
        if (!amb || !e || e.v1 - e.v0 < CAMA_DE_CASAL) return [];
        const criados = pav.moveis.filter((o) => o.categoria === 'criado_mudo' && o.ambienteId === amb.id);
        const lado = (s: -1 | 1): boolean =>
          criados.some((o) => {
            const vs = o.retangulo.map((q) => escalar(q, e.v));
            const folga = s < 0 ? e.v0 - Math.max(...vs) : Math.min(...vs) - e.v1;
            return folga >= -0.01 && folga <= FOLGA_CRIADO && Math.abs(escalar(o.centro, e.u) - e.u0) <= CRIADO_DA_CABECEIRA;
          });
        const faltam = Number(!lado(-1)) + Number(!lado(1));
        if (faltam === 0) return [];
        return [
          reprovar(
            problema(CAMA_CRIADOS, pav, {
              ambienteIds: [amb.id],
              elementoIds: [m.id],
              medido: 2 - faltam,
              recomendado: 2,
              mensagem: `${nomeDe(amb)}: falta criado encostado na cama ${faltam === 2 ? 'nos dois lados' : 'de um lado'}, junto da cabeceira.`,
              sugestao: 'Pôr um criado de cada lado, encostado na cama e na linha da cabeceira.',
            }),
          ),
        ];
      }),
    );
  },
};

export const CAMA_PASSAGEM: Regra = {
  id: 'mob.passagem_cama',
  familia: 'mobiliario',
  titulo: 'Cama sem passagem nos lados ou no pé',
  nivelPadrao: 'importante',
  aplica: temMovel('cama'),
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.moveis.flatMap((m) => {
        if (m.categoria !== 'cama') return [];
        const amb = doAmbiente(pav, m);
        const e = eixos(m);
        if (!amb || !e) return [];
        const criado = (o: MovelResumo): boolean => o.categoria === 'criado_mudo';
        const comp = e.u1 - e.u0;
        const lados = ([-1, 1] as const).map((s) => {
          const amostras = [0.45, 0.65, 0.9].map((t) => e.em(e.u0 + comp * t, s < 0 ? e.v0 + 0.002 : e.v1 - 0.002));
          return livre(pav, amb, m, amostras, { x: e.v.x * s, y: e.v.y * s }, criado);
        });
        const pe = livre(pav, amb, m, [0.15, 0.5, 0.85].map((t) => e.em(e.u1 - 0.002, e.v0 + (e.v1 - e.v0) * t)), e.u, criado);
        const lateral = e.v1 - e.v0 < CAMA_DE_CASAL ? Math.max(...lados) : Math.min(...lados);
        const menor = Math.min(lateral, pe);
        if (menor >= PASSAGEM_QUARTO - 0.01) return [];
        return [
          reprovar(
            problema(CAMA_PASSAGEM, pav, {
              ambienteIds: [amb.id],
              elementoIds: [m.id],
              medido: menor,
              recomendado: PASSAGEM_QUARTO,
              mensagem: `${nomeDe(amb)}: sobra ${m1(menor)} ${pe < lateral ? 'no pé' : 'ao lado'} da cama.`,
              sugestao: 'Abrir pelo menos 60 cm nos lados e no pé da cama.',
            }),
          ),
        ];
      }),
    );
  },
};

/** Chega-se da porta até a frente do armário por um caminho com a largura da passagem? */
function temRota(pav: PavimentoAnalisavel, amb: Ambiente, frente: (p: Vec2) => boolean): boolean {
  const portas = abertasPara(pav, amb).filter((o) => o.tipo === 'porta');
  if (portas.length === 0) return true;
  const meia = PASSAGEM_QUARTO / 2;
  const pontos = amb.poligono[0]!;
  const x0 = Math.min(...pontos.map((q) => q.x));
  const y0 = Math.min(...pontos.map((q) => q.y));
  const nx = Math.ceil((Math.max(...pontos.map((q) => q.x)) - x0) / CELULA);
  const ny = Math.ceil((Math.max(...pontos.map((q) => q.y)) - y0) / CELULA);
  if (nx * ny > 250_000) return true;
  const paredes = amb.poligono.flatMap((anel) => arestasDoAnel(anel));
  const moveis = pav.moveis.filter((o) => o.ambienteId === amb.id && obstrui(o));
  const lados = moveis.map((o) => arestasDoAnel(o.retangulo));
  const centro = (i: number, j: number): Vec2 => ({ x: x0 + (i + 0.5) * CELULA, y: y0 + (j + 0.5) * CELULA });
  const passa = (p: Vec2): boolean =>
    pointInPolygon(p, amb.poligono) &&
    paredes.every(([a, b]) => distSeg(p, a, b) >= meia - CELULA / 2) &&
    moveis.every((o, k) => !pointInPolygon(p, [o.retangulo]) && lados[k]!.every(([a, b]) => distSeg(p, a, b) >= meia - CELULA / 2));
  const vistos = new Uint8Array(nx * ny);
  const fila: number[] = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const p = centro(i, j);
      // Ponto de partida: logo para dentro de uma porta.
      if (!portas.some((o) => Math.hypot(p.x - o.centro.x, p.y - o.centro.y) <= o.espessuraParede / 2 + meia + 0.15) || !passa(p)) continue;
      vistos[j * nx + i] = 1;
      fila.push(j * nx + i);
    }
  }
  while (fila.length > 0) {
    const c = fila.pop()!;
    const i = c % nx;
    const j = (c - i) / nx;
    if (frente(centro(i, j))) return true;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as const) {
      if (a < 0 || b < 0 || a >= nx || b >= ny || vistos[b * nx + a]) continue;
      vistos[b * nx + a] = 1;
      if (passa(centro(a, b))) fila.push(b * nx + a);
    }
  }
  return false;
}

export const ARMARIO_ACESSO: Regra = {
  id: 'mob.armario_frente',
  familia: 'mobiliario',
  titulo: 'Armário sem folga na frente ou sem caminho até ele',
  nivelPadrao: 'importante',
  aplica: temMovel('guarda_roupa'),
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.moveis.flatMap((m) => {
        if (m.categoria !== 'guarda_roupa') return [];
        const amb = doAmbiente(pav, m);
        const e = eixos(m);
        if (!amb || !e) return [];
        // Margem nas bordas: o móvel encostado na parede pode entrar nela alguns centímetros.
        const zona = [e.em(e.u1 + 0.01, e.v0 + 0.05), e.em(e.u1 + PASSAGEM_QUARTO - 0.02, e.v0 + 0.05), e.em(e.u1 + PASSAGEM_QUARTO - 0.02, e.v1 - 0.05), e.em(e.u1 + 0.01, e.v1 - 0.05)];
        const apertado = zona.some((p) => !pointInPolygon(p, amb.poligono)) || pav.moveis.some((o) => o.id !== m.id && obstrui(o) && penetracao(o.retangulo, zona) > 0.02);
        const semRota =
          !apertado &&
          !temRota(pav, amb, (p) => {
            const a = escalar(p, e.u);
            const b = escalar(p, e.v);
            return a >= e.u1 && a <= e.u1 + PASSAGEM_QUARTO && b >= e.v0 && b <= e.v1;
          });
        if (!apertado && !semRota) return [];
        return [
          reprovar(
            problema(ARMARIO_ACESSO, pav, {
              ambienteIds: [amb.id],
              elementoIds: [m.id],
              mensagem: apertado ? `${nomeDe(amb)}: o armário não tem 60 cm livres na frente.` : `${nomeDe(amb)}: não há caminho de 60 cm da porta até o armário.`,
              sugestao: 'Mudar o armário de parede ou afastar a cama.',
            }),
          ),
        ];
      }),
    );
  },
};

export const REGRAS_MOVEIS_QUARTO: readonly Regra[] = [CAMA_CABECEIRA, CAMA_CRIADOS, CAMA_PASSAGEM, ARMARIO_ACESSO];
