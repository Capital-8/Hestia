import { LIMITES_CORPO, type FormaCorpo, type Perfil } from '@hestia/model';
import { resolverCaminho } from './corposCaminho.ts';
import { resolverGrelha } from './corposGrelha.ts';
import type { FormaCorpoResolvida, PerfilResolvido } from './corposTipos.ts';

/* Resolução das formas `secoes` e `grelha` (mm → m). Devolve o campo e o motivo da recusa. */

type Forma = Extract<FormaCorpo, { tipo: 'secoes' | 'grelha' }>;
export type ResultadoForma = { ok: true; forma: FormaCorpoResolvida } | { ok: false; campo: string; erro: string };

const falha = (campo: string, erro: string): ResultadoForma => ({ ok: false, campo, erro });

export function resolverFormaNova(
  forma: Forma,
  avaliar: (expr: string, campo: string) => number,
  perfilDe: (perfil: Perfil, campo: string) => PerfilResolvido | null,
): ResultadoForma {
  if (forma.tipo === 'grelha') {
    const r = resolverGrelha(forma, (e) => avaliar(e, 'contorno'));
    return r.ok ? r : falha('contorno', r.erro);
  }
  const mm = (e: string, campo: string): number => Math.round(avaliar(e, campo) * 1000) / 1e6;
  if (forma.secoes.length < 2 || forma.secoes.length > LIMITES_CORPO.secoes) return falha('secoes', `a forma precisa de 2 a ${LIMITES_CORPO.secoes} seções`);
  let caminho;
  let total = 0;
  if (forma.caminho) {
    const r = resolverCaminho(forma.caminho, (e) => avaliar(e, 'caminho'));
    if (!r.ok) return falha('caminho', r.erro);
    if (r.caminho.fechado) return falha('caminho', 'a forma por seções não aceita percurso fechado');
    caminho = r.caminho;
    const p = caminho.pontos;
    for (let k = 3; k < p.length; k += 3) total += Math.hypot(p[k]! - p[k - 3]!, p[k + 1]! - p[k - 2]!, p[k + 2]! - p[k - 1]!);
  }
  const perfis: PerfilResolvido[] = [];
  const posicoes: number[] = [];
  const desvios: [number, number][] = [];
  for (const [k, s] of forma.secoes.entries()) {
    const perfil = perfilDe(s.perfil, `secoes[${k}].perfil`);
    if (perfil === null) return falha(`secoes[${k}].perfil`, 'perfil inválido');
    if (perfil.furos.length > 0) return falha(`secoes[${k}].perfil`, 'as seções não aceitam furos (perfil oco)');
    const bruto = avaliar(s.posicao, `secoes[${k}].posicao`);
    if (caminho && !(bruto >= 0 && bruto <= 100)) return falha(`secoes[${k}].posicao`, 'com caminho, a posição é um percentual de 0 a 100');
    const pos = caminho ? (total * bruto) / 100 : Math.round(bruto * 1000) / 1e6;
    if (!Number.isFinite(pos) || (k > 0 && !(pos > posicoes[k - 1]! + 1e-5))) {
      return falha(`secoes[${k}].posicao`, 'cada seção precisa vir depois da anterior');
    }
    perfis.push(perfil);
    posicoes.push(pos);
    desvios.push(s.desvio ? [mm(s.desvio[0], `secoes[${k}].desvio`), mm(s.desvio[1], `secoes[${k}].desvio`)] : [0, 0]);
  }
  const comprimento = posicoes[posicoes.length - 1]! - posicoes[0]!;
  const domoInicio = forma.arredondarInicio === undefined ? 0 : mm(forma.arredondarInicio, 'arredondarInicio');
  const domoFim = forma.arredondarFim === undefined ? 0 : mm(forma.arredondarFim, 'arredondarFim');
  if (!(domoInicio >= 0 && domoFim >= 0)) return falha('arredondarInicio', 'o arredondamento não pode ser negativo');
  if (domoInicio + domoFim > comprimento) return falha('arredondarInicio', 'os arredondamentos das pontas passam do comprimento');
  return { ok: true, forma: { tipo: 'secoes', perfis, posicoes, desvios, ...(caminho ? { caminho } : {}), suave: forma.suave !== false, domoInicio, domoFim } };
}
