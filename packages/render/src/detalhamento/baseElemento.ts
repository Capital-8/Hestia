import {
  barrasDoElemento,
  posicoesComBarrasDoElemento,
  chavePosicaoBarra,
  type ArmaduraBarra,
  type ElementoEstrutural,
  type PosicaoBarra,
  type Project,
} from '@hestia/model';
import { tituloDeIguais } from './iguais.ts';
import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import type { PerfilCor } from './estilo.ts';
import type { OpcoesDetalhe } from './tipos.ts';

/**
 * Base comum dos detalhamentos de pilar, sapata, bloco, estaca e laje: lê as barras que o gerador do app já produziu,
 * leva cada ponto para o quadro local do elemento (u, v em planta e z acima da referência) e agrupa as barras idênticas
 * por posição (N) da tabela de ferros. Não calcula armadura.
 */
export interface PontoLocal {
  u: number;
  v: number;
  z: number;
}

export interface BarraLocal {
  barra: ArmaduraBarra;
  pts: PontoLocal[];
}

export interface GrupoBarras {
  posicao: PosicaoBarra;
  barras: BarraLocal[];
  /** A barra representativa da posição na tabela: dá a cor dela em todos os desenhos. */
  representante?: ArmaduraBarra;
}

export interface BaseElemento {
  marca: string;
  /** Marca do título dos desenhos (com as peças iguais). */
  tituloMarca: string;
  barras: BarraLocal[];
  grupos: GrupoBarras[];
  lang: Lang;
  perfil: PerfilCor;
  avisos: string[];
}

/** Quadro local de um elemento em planta: origem em `at` (mais a excentricidade), eixos girados pela rotação. */
export function quadroPlanta(at: Vec2, rotacao: number, z0: number, excentricidade: Vec2 = { x: 0, y: 0 }): (p: readonly [number, number, number]) => PontoLocal {
  const cos = Math.cos(rotacao);
  const sin = Math.sin(rotacao);
  return (p) => {
    const dx = p[0] - at.x;
    const dy = p[1] - at.y;
    return { u: dx * cos + dy * sin - excentricidade.x, v: -dx * sin + dy * cos - excentricidade.y, z: p[2] - z0 };
  };
}

export function montarBase(project: Project, elemento: ElementoEstrutural, marca: string, proj: (p: readonly [number, number, number]) => PontoLocal, opcoes: OpcoesDetalhe): BaseElemento {
  const barras: BarraLocal[] = barrasDoElemento(project, elemento).map((barra) => ({ barra, pts: barra.pontos.map(proj) }));
  const avisos: string[] = [];
  const pos = posicoesComBarrasDoElemento(project, elemento);
  if (pos.length === 0) avisos.push('sem-armadura');
  // Cada posição é dona exatamente das barras da sua chave (a mesma da tabela): posições de mesmo comprimento e forma
  // diferente não misturam barras.
  const porChave = new Map<string, BarraLocal[]>();
  for (const b of barras) {
    const k = chavePosicaoBarra(b.barra);
    const l = porChave.get(k);
    if (l) l.push(b);
    else porChave.set(k, [b]);
  }
  const grupos: GrupoBarras[] = [];
  for (const { posicao, barra } of pos) {
    const g = porChave.get(posicao.chave);
    if (g && g.length > 0) grupos.push({ posicao, barras: g, ...(barra ? { representante: barra } : {}) });
  }
  return { marca, tituloMarca: tituloDeIguais(marca, opcoes.marcasIguais), barras, grupos, lang: opcoes.lang ?? project.lang ?? 'pt', perfil: opcoes.perfil ?? 'mono', avisos };
}

/** Altura média (z) de uma barra local. */
export const zMedio = (b: BarraLocal): number => b.pts.reduce((a, p) => a + p.z, 0) / Math.max(1, b.pts.length);

/** Extensão de uma barra local num eixo. */
export function extensao(b: BarraLocal, eixo: 'u' | 'v' | 'z'): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const p of b.pts) {
    min = Math.min(min, p[eixo]);
    max = Math.max(max, p[eixo]);
  }
  return { min, max };
}
