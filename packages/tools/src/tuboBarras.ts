import { avaliarEncontro, comprimentoBarraDoTipo, cortesDoTrecho, escolherEmenda, posicionarConexao, resolverFamilia, tipoDaFamiliaDeTubo, trechoMinimoDe, type RegrasConexao } from '@hestia/engine';
import { familiaDaBiblioteca, type Familia, type Project } from '@hestia/model';
import type { PontoTubo } from './tuboGeometria.ts';
import type { BloqueioRota, EntradaRota, PlanoCadeia } from './tuboRota.ts';
import { recuosDoJoelho } from './tuboPrumada.ts';

/*
 * Barras e emendas (ficha F6b): o trecho maior que a barra do tipo vira uma SEQUÊNCIA de barras com a emenda do tipo entre elas. A conta
 * (`emendarCadeia`) acrescenta à cadeia de pontos do traçado os pontos de emenda (colineares, marcados com `emenda`); daí em diante a
 * conferência e a gravação do traçado tratam cada barra como um trecho comum: 'luva' passa pelo mesmo caminho da luva em linha (recuos
 * de bolsa reais e tubo curto da F1), 'bolsa_direta' liga barra com barra sem peça. Convenção da divisão: `barras.ts` (engine).
 */

type V3 = readonly [number, number, number];

const dist = (u: readonly number[], v: readonly number[]): number => Math.hypot((u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0));
const mm = (m: number): string => String(Math.round(m * 1000)); // units-ok: mensagens em mm

/** Famílias das regras (projeto ou biblioteca) para a conta de recuo antes de a peça estar gravada. */
function famDe(p: Project, id: string): Familia | undefined {
  return id === '' ? undefined : (p.componentFamilies?.[id] ?? familiaDaBiblioteca(id) ?? undefined);
}

/** Recuos (m) COM sinal de cada barra na luva de emenda em linha reta de bitola `dn`. `null` se o tipo não tem a luva dessa bitola (ex.: eletroduto DN 32 da Krona). */
export function recuosDaEmenda(p: Project, regras: RegrasConexao | null, dn: number): [number, number] | null {
  if (!regras) return null;
  const r = avaliarEncontro({ a: [-1, 0, 0], b: [0, 0, 0], dn }, 'b', { a: [0, 0, 0], b: [1, 0, 0], dn }, 'a', regras);
  const fam = r.conexao?.tipo === 'luva' ? famDe(p, r.conexao.familiaId) : undefined;
  const pos = r.conexao && fam ? posicionarConexao(fam, [0, 0, 0], r.conexao) : null;
  return pos ? [pos.recuosComSinal[0] ?? 0, pos.recuosComSinal[1] ?? 0] : null;
}

/** Profundidade (m) da bolsa para a emenda direta: a bolsa do próprio tubo se ele tem, senão a da luva do tipo. 0 se nada declara. */
function profundidadeDaBolsa(e: EntradaRota, dn: number): number {
  const proprio = [e.ctx.pontas.inicio, e.ctx.pontas.fim].find((l) => l.encaixe?.tipo === 'bolsa')?.encaixe?.profundidade;
  if (proprio !== undefined) return proprio;
  const fam = e.regras ? famDe(e.projeto, e.regras.luva) : undefined;
  return fam ? (resolverFamilia(fam, { valores: { DN: dn } }).ligacoes?.find((l) => l.encaixe?.tipo === 'bolsa')?.encaixe?.profundidade ?? 0) : 0;
}

/** O tubo tem bolsa numa ponta e ponta lisa na outra (padrão da emenda: bolsa direta)? */
const temBolsaNumaPonta = (e: EntradaRota): boolean => {
  const t = [e.ctx.pontas.inicio.encaixe?.tipo, e.ctx.pontas.fim.encaixe?.tipo];
  return t.includes('bolsa') && t.includes('ponta');
};

export interface Emendado {
  plano: PlanoCadeia;
  avisos: string[];
}

/**
 * Acrescenta à cadeia os pontos de emenda dos trechos mais longos que a barra. Devolve a mesma cadeia se nada passa da barra, ou se o tipo
 * não tem barra (sem tipo, corrugado em rolo): aí a conferência segue como sempre. Bloqueia, com motivo e sugestão, se o trecho passa da
 * barra e o tipo não tem emenda possível.
 */
export function emendarCadeia(e: EntradaRota, plano: PlanoCadeia): Emendado | BloqueioRota {
  const tipo = tipoDaFamiliaDeTubo(e.ctx.familia.id);
  const regras = e.regras;
  if (!tipo || tipo.semConexoes || !regras) return { plano, avisos: [] };
  const max = e.ctx.familia.parametros.find((q) => q.id === 'L')?.max;
  const { pts, dns } = plano;
  const novosPts: PontoTubo[] = [pts[0] as PontoTubo];
  const novosDns: number[] = [];
  const avisos: string[] = [];
  const minimo = trechoMinimoDe(tipo) / 1000;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k] as PontoTubo;
    const b = pts[k + 1] as PontoTubo;
    const dn = dns[k] as number;
    const eixo = dist(a.xyz, b.xyz);
    const p0 = (pts[k - 1] as PontoTubo | undefined)?.xyz;
    const p2 = (pts[k + 2] as PontoTubo | undefined)?.xyz;
    const r0 = p0 ? recuosDoJoelho(e.projeto, regras, dns[k - 1] as number, p0, a.xyz, b.xyz, dn)[1] : 0;
    const r1 = p2 ? recuosDoJoelho(e.projeto, regras, dn, a.xyz, b.xyz, p2, dns[k + 1])[0] : 0;
    const barraMm = Math.min(comprimentoBarraDoTipo(tipo, dn, max) ?? Infinity, max ?? Infinity);
    let cortes: number[] | null = null;
    let emenda: 'bolsa_direta' | 'luva' = 'luva';
    let rem: [number, number] = [0, 0];
    if (Number.isFinite(barraMm) && (eixo - r0 - r1) * 1000 > barraMm + 1e-6) {
      const escolha = escolherEmenda(tipo, temBolsaNumaPonta(e));
      if (!escolha.ok) return { motivo: `trecho de ${mm(eixo - r0 - r1)} mm passa da barra de ${Math.round(barraMm)} mm e ${escolha.motivo}`, sugestao: 'Sugestão: clique um ponto intermediário para dividir o trecho ou escolha um tipo com luva.', naFala: true };
      emenda = escolha.emenda;
      if (escolha.aviso && !avisos.includes(escolha.aviso)) avisos.push(escolha.aviso);
      const prof = emenda === 'bolsa_direta' ? profundidadeDaBolsa(e, dn) : 0;
      const recuosLuva = emenda === 'luva' ? recuosDaEmenda(e.projeto, regras, dn) : [0, 0];
      if (!recuosLuva) return { motivo: `trecho de ${mm(eixo - r0 - r1)} mm passa da barra de ${Math.round(barraMm)} mm e o tipo de tubulação não tem luva de DN ${dn} para emendar as barras.`, sugestao: 'Sugestão: clique um ponto intermediário para dividir o trecho ou escolha outra bitola.', naFala: true };
      rem = recuosLuva as [number, number];
      cortes = cortesDoTrecho(eixo, r0 + r1, rem[0] + rem[1], barraMm / 1000 - prof, minimo);
    }
    if (cortes) {
      const u: V3 = [(b.xyz[0] - a.xyz[0]) / eixo, (b.xyz[1] - a.xyz[1]) / eixo, (b.xyz[2] - a.xyz[2]) / eixo];
      let pos = r0;
      cortes.forEach((c, i) => {
        pos += c;
        if (i === cortes.length - 1) return;
        const j = pos + rem[0];
        novosPts.push({ xyz: [a.xyz[0] + u[0] * j, a.xyz[1] + u[1] * j, a.xyz[2] + u[2] * j], alvo: null, emenda });
        novosDns.push(dn);
        pos = j + rem[1];
      });
      avisos.push(`Trecho de ${mm(eixo)} mm emendado em ${cortes.length} barras (${cortes.map((c) => `${mm(c)} mm`).join(' + ')}) com ${emenda === 'luva' ? 'luva' : 'bolsa direta'}.`);
    }
    novosDns.push(dn);
    novosPts.push(b);
  }
  return { plano: { pts: novosPts, dns: novosDns }, avisos };
}
