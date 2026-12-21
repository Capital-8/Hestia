import {
  barrasDoElemento,
  posicoesComBarrasDoElemento,
  type ArmaduraBarra,
  type ElementoEstrutural,
  type PosicaoBarra,
  type Project,
} from '@hestia/model';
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
}

export interface BaseElemento {
  marca: string;
  barras: BarraLocal[];
  grupos: GrupoBarras[];
  lang: Lang;
  perfil: PerfilCor;
  avisos: string[];
}

const assinatura = (b: { bitolaMm: number; comprimentoM: number; papel: string }): string => `${b.papel}|${b.bitolaMm}|${b.comprimentoM.toFixed(4)}`;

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
  const porAssinatura = new Map<string, BarraLocal[]>();
  for (const b of barras) {
    const k = assinatura(b.barra);
    const l = porAssinatura.get(k);
    if (l) l.push(b);
    else porAssinatura.set(k, [b]);
  }
  const grupos: GrupoBarras[] = [];
  for (const { posicao, barra } of pos) {
    if (!barra) continue;
    const g = porAssinatura.get(assinatura(barra));
    if (g && g.length > 0) grupos.push({ posicao, barras: g });
  }
  return { marca, barras, grupos, lang: opcoes.lang ?? project.lang ?? 'pt', perfil: opcoes.perfil ?? 'mono', avisos };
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
