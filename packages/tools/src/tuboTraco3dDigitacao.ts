import type { Vec2 } from '@hestia/geom';
import { unitsOf } from '@hestia/model';
import { lerComprimentoDigitado } from './desenhoPolilinha.ts';
import { t as translate, type Lang } from './i18n.ts';
import { parseQuantityText } from './numeric.ts';
import { pontoDigitado3d } from './planoTresD.ts';
import type { QuadroVista } from './planoVista.ts';
import { pontoDigitadoNaVista } from './tuboCorteHelper.ts';
import { lerCoordenadaRelativa, type Eixo3D } from './traco3d.ts';
import type { ToolEnv } from './types.ts';

/*
 * Entrada numérica do traçado 3D (T-traço): Tab alterna comprimento/ângulo/altura, setas escolhem o eixo e o texto
 * digitado vira o próximo vértice (inclusive a coordenada relativa x;y;z). Fica fora de `tuboTool.ts` para o arquivo
 * da ferramenta não passar do limite de linhas.
 */

export type CampoValor3D = 'comprimento' | 'angulo' | 'altura';
export const CAMPOS_VALOR: readonly CampoValor3D[] = ['comprimento', 'angulo', 'altura'];
export const CAMPOS_EIXO: readonly Eixo3D[] = ['x', 'y', 'z'];

export function promptDoCampo(campo: CampoValor3D, lang: Lang): string {
  return translate(lang, campo === 'angulo' ? 'tl_inp_angle_deg' : campo === 'altura' ? 'tl_inp_height_z' : 'tl_inp_length');
}

export function proximoCampo(campo: CampoValor3D): CampoValor3D {
  return CAMPOS_VALOR[(CAMPOS_VALOR.indexOf(campo) + 1) % CAMPOS_VALOR.length]!;
}

export function mensagemDoCampo(campo: CampoValor3D, lang: Lang): string {
  return translate(lang, campo === 'angulo' ? 'tl_3d_field_angle' : campo === 'altura' ? 'tl_3d_field_height' : 'tl_3d_field_length');
}

/** Eixo escolhido pela seta: cima/baixo = Z; esquerda/direita percorrem X→Y→Z. */
export function eixoDaSeta(tecla: string, atual: Eixo3D | null): Eixo3D | null {
  if (tecla === 'ArrowUp' || tecla === 'ArrowDown') return 'z';
  if (tecla !== 'ArrowRight' && tecla !== 'ArrowLeft') return null;
  const i = atual ? CAMPOS_EIXO.indexOf(atual) : -1;
  const passo = tecla === 'ArrowRight' ? 1 : -1;
  return CAMPOS_EIXO[(i + passo + CAMPOS_EIXO.length) % CAMPOS_EIXO.length]!;
}

export interface TextoDoTraco3D {
  text: string;
  campo: CampoValor3D;
  inicio: readonly [number, number, number];
  ref: Vec2;
  cursor3d: [number, number, number] | null;
  quadro: QuadroVista | null;
  declividade: number;
  cotaLivre: number;
  lang: Lang;
  /** Eixo Z travado (seta ↑/↓ ou V): altura é o deslocamento vertical assinado, comprimento segue em Z e ângulo não inclina. */
  travadoZ?: 1 | -1;
}

/** `cota`: a cota foi pedida pelo usuário (altura, `x;y;z` com z, eixo Z), e não vem do cursor nem da declividade. */
export type AlvoDigitado3D = { xyz: [number, number, number]; cota?: boolean } | { erro: string };

/** Interpreta o texto digitado: `x;y;z` sempre é relativo; sem `;`, vale o campo do Tab. */
export function resolverDigitacao3d(env: Pick<ToolEnv, 'project' | 'say'>, o: TextoDoTraco3D): AlvoDigitado3D | null {
  const u = unitsOf(env.project());
  const a = o.inicio;
  const relativa = lerCoordenadaRelativa(o.text, u);
  if (relativa) return { xyz: [a[0] + relativa[0], a[1] + relativa[1], a[2] + relativa[2]], ...(Math.abs(relativa[2]) > 1e-9 ? { cota: true } : {}) };
  if (o.text.includes(';')) return { erro: translate(o.lang, 'tl_3d_relative_invalid') };

  if (o.travadoZ !== undefined) {
    if (o.campo === 'angulo') return { erro: translate(o.lang, 'tl_3d_angle_invalid') };
    if (o.campo === 'altura') {
      const delta = parseQuantityText(o.text, u, 'length');
      return delta === null ? { erro: translate(o.lang, 'tl_3d_height_invalid') } : { xyz: [a[0], a[1], a[2] + o.travadoZ * delta], cota: true };
    }
    const v = lerComprimentoDigitado(env, o.text);
    if (v === null || v <= 0) return null;
    return { xyz: [a[0], a[1], a[2] + o.travadoZ * v], cota: true };
  }

  if (o.campo === 'angulo') {
    const rad = parseQuantityText(o.text, u, 'angle');
    if (rad === null) return { erro: translate(o.lang, 'tl_3d_angle_invalid') };
    let distancia = Math.hypot(o.ref.x - a[0], o.ref.y - a[1]);
    if (distancia < 0.02) distancia = 1;
    const z = o.cursor3d ? o.cursor3d[2] : o.cotaLivre;
    return { xyz: [a[0] + Math.cos(rad) * distancia, a[1] + Math.sin(rad) * distancia, z] };
  }
  if (o.campo === 'altura') {
    const z = parseQuantityText(o.text, u, 'length');
    return z === null ? { erro: translate(o.lang, 'tl_3d_height_invalid') } : { xyz: [o.ref.x, o.ref.y, z], cota: true };
  }

  const v = lerComprimentoDigitado(env, o.text);
  if (v === null || v <= 0) return null;
  if (o.quadro) return { xyz: pontoDigitadoNaVista(o.quadro, a, o.ref, v) };
  if (o.cursor3d) return { xyz: pontoDigitado3d(a, o.cursor3d, v) };
  const h = Math.hypot(o.ref.x - a[0], o.ref.y - a[1]);
  const ux = h < 1e-9 ? 1 : (o.ref.x - a[0]) / h;
  const uy = h < 1e-9 ? 0 : (o.ref.y - a[1]) / h;
  return { xyz: [a[0] + ux * v, a[1] + uy * v, a[2] + (o.declividade / 100) * v] };
}
