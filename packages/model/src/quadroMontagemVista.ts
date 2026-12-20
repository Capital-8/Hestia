import type { Component, Project } from './types.ts';
import {
  CENTRO_PRIMEIRO_TRILHO_MM,
  ESPACAMENTO_TRILHOS_MM,
  disporModulosQuadro,
  type DisposicaoModuloQuadro,
} from './quadroModulos.ts';
import { LARGURA_MODULO_DIN_MM } from './quadroCapacidade.ts';
import { infoDoBarramento } from './quadroBarramentos.ts';
import { dimensoesMontagemDoQuadro, rotuloDoModulo } from './quadroMontagem.ts';

/*
 * Layout da vista frontal 2D do interior do quadro (ficha elet-quadro-montagem, estendido em elet-quadro-trilhos2):
 * geometria pura em mm usada pela interface 2D e pelos testes. Separado de quadroMontagem.ts para manter o módulo
 * pequeno; os mesmos nomes seguem exportados pelo índice do pacote.
 */

export interface VistaFrontalModulo extends DisposicaoModuloQuadro {
  /** Nome legível do circuito (etiqueta da janela de identificação). */
  etiqueta: string;
  circuitoNome: string;
}

export interface VistaFrontalQuadro {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  modulos: VistaFrontalModulo[];
  trilhosGeo: Array<{ trilho: number; x: number; z: number; largura: number; altura: number }>;
  pentes: Array<{ trilho: number; x: number; z: number; largura: number; altura: number }>;
  barramentoNeutro: { x: number; z: number; largura: number; altura: number };
  barramentoTerra: { x: number; z: number; largura: number; altura: number };
}

/**
 * Layout da vista frontal do interior (mm): trilhos, barramento pente em cobre, barramentos N e PE e módulos com a
 * etiqueta do circuito. É a mesma geometria que o 3D resolve; a interface 2D apenas desenha este resultado.
 */
export function vistaFrontalDoQuadro(p: Project, c: Component): VistaFrontalQuadro {
  const d = dimensoesMontagemDoQuadro(p, c);
  const modulos = c.modulos ?? [];
  const disp = disporModulosQuadro(modulos, d);
  const porId = new Map(modulos.map((m) => [m.id, m] as const));
  const xBase = (d.L - d.posicoesPorTrilho * LARGURA_MODULO_DIN_MM) / 2;
  const config = d.trilhosConfig;
  const trilhosGeo = config && config.length > 0
    ? config.map((t, i) => {
        const h = t.tipo === 'din35alto' ? 55 : t.tipo === 'barraLisa' ? 16 : 35;
        return {
          trilho: i + 1,
          x: t.recuoEsquerdo,
          z: t.z - h / 2,
          largura: Math.max(0, Math.round(t.comprimentoModulos)) * LARGURA_MODULO_DIN_MM,
          altura: h,
        };
      })
    : Array.from({ length: d.trilhos }, (_, i) => {
        const centro = d.A - CENTRO_PRIMEIRO_TRILHO_MM - i * ESPACAMENTO_TRILHOS_MM;
        return {
          trilho: i + 1,
          x: xBase,
          z: centro - 17.5,
          largura: d.posicoesPorTrilho * LARGURA_MODULO_DIN_MM,
          altura: 35,
        };
      });
  const pentes = trilhosGeo.map((t) => ({ trilho: t.trilho, x: t.x + 9, z: t.z + t.altura + 22, largura: Math.max(0, t.largura - 18), altura: 6 }));
  const barraLargura = Math.max(32, (d.L - 64) / 2 - 4);
  const zBarra = Math.max(28, (d.trilhos > 1 ? d.A - 190 : d.A - 70) - 95);
  let barramentoNeutro = { x: 32, z: zBarra, largura: barraLargura, altura: 10 };
  let barramentoTerra = { x: d.L - 32 - barraLargura, z: zBarra, largura: barraLargura, altura: 10 };
  if (Array.isArray(c.barramentosQuadro) && c.barramentosQuadro.length > 0) {
    const neutro = c.barramentosQuadro.find((b) => b && b.funcao === 'neutro');
    const terra = c.barramentosQuadro.find((b) => b && b.funcao === 'terra');
    const primeira = c.barramentosQuadro[0]!;
    const caixaDe = (b: NonNullable<typeof neutro>) => {
      const fallback = { x: 0, z: 0, largura: barraLargura, altura: 10 };
      if (!b) return fallback;
      const info = infoDoBarramento(p, c, b);
      return { x: info.retangulo.x, z: info.retangulo.z, largura: info.retangulo.largura, altura: info.retangulo.altura };
    };
    barramentoNeutro = caixaDe(neutro ?? primeira);
    barramentoTerra = caixaDe(terra ?? primeira);
  }
  return {
    L: d.L,
    A: d.A,
    P: d.P,
    trilhos: d.trilhos,
    posicoesPorTrilho: d.posicoesPorTrilho,
    modulos: disp.map((x) => {
      const m = porId.get(x.moduloId);
      const circuitoNome = m?.circuitoId ? (p.circuitosEletricos?.[m.circuitoId]?.nome ?? '') : '';
      return { ...x, etiqueta: m ? rotuloDoModulo(p, m) : x.moduloId, circuitoNome };
    }),
    trilhosGeo,
    pentes,
    barramentoNeutro,
    barramentoTerra,
  };
}
