import { COMPRIMENTO_BARRA_PROVISORIO, chaveComprimentoDaFamilia, comprimentoBarraDoTipo, cortesDoTrecho, escolherEmenda, recuosDaEmenda, resolverFamiliaEmCache, tipoDaFamiliaDeTubo, trechoMinimoDe, type TipoParaBarra } from '@hestia/engine';
import { familiaDaBiblioteca, type Familia, type Project } from '@hestia/model';
import type { PontoTubo } from './tuboGeometria.ts';
import type { BloqueioRota, EntradaRota, PlanoCadeia } from './tuboRota.ts';
import { t } from './i18n.ts';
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

export { recuosDaEmenda };

/** Profundidade (m) da bolsa para a emenda direta: a bolsa do próprio tubo se ele tem, senão a da luva do tipo. 0 se nada declara. */
function profundidadeDaBolsa(e: EntradaRota, dn: number): number {
  const proprio = [e.ctx.pontas.inicio, e.ctx.pontas.fim].find((l) => l.encaixe?.tipo === 'bolsa')?.encaixe?.profundidade;
  if (proprio !== undefined) return proprio;
  const fam = e.regras ? famDe(e.projeto, e.regras.luva) : undefined;
  return fam ? (resolverFamiliaEmCache(fam, { valores: { DN: dn } }).ligacoes?.find((l) => l.encaixe?.tipo === 'bolsa')?.encaixe?.profundidade ?? 0) : 0;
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
 * Acrescenta à cadeia os pontos de divisão dos trechos mais longos que o comprimento comercial/máximo da família. A emenda é luva quando
 * o tipo e a biblioteca têm a peça; bolsa direta quando o tubo tem bolsa numa ponta e ponta lisa na outra; sem peça quando o trecho é
 * contínuo (tipo sem luva de catálogo). Tipos sem tipo próprio usam as regras do domínio e o máximo da família. O resto curto é
 * redistribuído nas duas últimas barras para não ficar abaixo do mínimo (do tipo e da família). Só bloqueia quando o tipo declara luva
 * e o catálogo não vende a bitola pedida (ex.: eletroduto DN 32 sem luva).
 */
export function emendarCadeia(e: EntradaRota, plano: PlanoCadeia): Emendado | BloqueioRota {
  const tipo = tipoDaFamiliaDeTubo(e.ctx.familia.id, e.projeto);
  const regras = e.regras;
  const chave = chaveComprimentoDaFamilia(e.ctx.familia.id);
  const param = e.ctx.familia.parametros.find((q) => q.id === chave);
  const max = param?.max;
  const minFamilia = param?.min ?? 0;
  // Tipo com semConexoes (corrugado) traçado na ferramenta Tubo usa as regras rígidas da biblioteca (luva etc.).
  const tipoEmenda: TipoParaBarra | undefined = tipo
    ? (tipo.semConexoes && regras ? { ...tipo, semConexoes: false, regras } : tipo)
    : (regras ? { regras, semConexoes: false } : undefined);
  const { pts, dns } = plano;
  const novosPts: PontoTubo[] = [pts[0] as PontoTubo];
  const novosDns: number[] = [];
  const avisos: string[] = [];
  const minimo = Math.max(trechoMinimoDe(tipo), minFamilia) / 1000;
  const barraDoDn = (dn: number): number => {
    if (tipo && !tipo.semConexoes) {
      const b = comprimentoBarraDoTipo(tipo, dn, max);
      return Math.min(b ?? Infinity, max ?? Infinity);
    }
    return max ?? COMPRIMENTO_BARRA_PROVISORIO;
  };
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k] as PontoTubo;
    const b = pts[k + 1] as PontoTubo;
    const dn = dns[k] as number;
    const eixo = dist(a.xyz, b.xyz);
    const p0 = (pts[k - 1] as PontoTubo | undefined)?.xyz;
    const p2 = (pts[k + 2] as PontoTubo | undefined)?.xyz;
    const r0 = p0 ? recuosDoJoelho(e.projeto, regras, dns[k - 1] as number, p0, a.xyz, b.xyz, dn)[1] : 0;
    const r1 = p2 ? recuosDoJoelho(e.projeto, regras, dn, a.xyz, b.xyz, p2, dns[k + 1])[0] : 0;
    const barraMm = barraDoDn(dn);
    let cortes: number[] | null = null;
    let emenda: 'bolsa_direta' | 'luva' | 'sem_peca' = 'sem_peca';
    let rem: [number, number] = [0, 0];
    if (Number.isFinite(barraMm) && (eixo - r0 - r1) * 1000 > barraMm + 1e-6) {
      const escolha = tipoEmenda ? escolherEmenda(tipoEmenda, temBolsaNumaPonta(e)) : { ok: false as const };
      if (escolha.ok) {
        emenda = escolha.emenda;
        if (escolha.aviso && !avisos.includes(escolha.aviso)) avisos.push(escolha.aviso);
        if (emenda === 'luva') {
          const recuosLuva = recuosDaEmenda(e.projeto, regras, dn);
          if (!recuosLuva) {
            // Tipo com luva declarada no catálogo e ausente nesta bitola: mantém o bloqueio (ex.: eletroduto DN 32 sem luva).
            if (tipo && !tipo.semConexoes && tipo.regras.luva !== '') {
              return { motivo: `trecho de ${mm(eixo - r0 - r1)} mm passa da barra de ${Math.round(barraMm)} mm e o tipo de tubulação não tem luva de DN ${dn} para emendar as barras.`, sugestao: 'Sugestão: clique um ponto intermediário para dividir o trecho ou escolha outra bitola.', naFala: true };
            }
            emenda = 'sem_peca';
          } else {
            rem = recuosLuva;
          }
        }
      } else {
        // Tipo sem luva declarada nem bolsa: trecho contínuo divide sem peça.
        emenda = 'sem_peca';
      }
      const prof = emenda === 'bolsa_direta' ? profundidadeDaBolsa(e, dn) : 0;
      const consumo = emenda === 'luva' ? rem[0] + rem[1] : 0;
      if (e.ctx.familia.categoria === 'duto') {
        // Duto: reparte o trecho em partes IGUAIS (sem resto curto), respeitando o limite comercial da família.
        const capacidade = barraMm / 1000 - prof;
        const total = eixo - r0 - r1;
        let n = 2;
        while ((total - (n - 1) * consumo) / n > capacidade + 1e-9 && n < 10000) n++;
        const utilPartes = Math.max(0, total - (n - 1) * consumo);
        cortes = Array.from({ length: n }, () => utilPartes / n);
      } else {
        cortes = cortesDoTrecho(eixo, r0 + r1, consumo, barraMm / 1000 - prof, minimo);
      }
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
      const chaveAviso = emenda === 'luva' ? 'tl_msg_tubo_dividido_luva' : emenda === 'bolsa_direta' ? 'tl_msg_tubo_dividido_bolsa' : 'tl_msg_tubo_dividido_sem_peca';
      avisos.push(t(e.lang ?? 'pt', chaveAviso, { eixo: mm(eixo), n: cortes.length, cortes: cortes.map((c) => `${mm(c)} mm`).join(' + ') }));
    }
    novosDns.push(dn);
    novosPts.push(b);
  }
  return { plano: { pts: novosPts, dns: novosDns }, avisos };
}
