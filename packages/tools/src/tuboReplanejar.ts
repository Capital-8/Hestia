import { comprimentoBarraDoTipo, recuosDaEmenda, regrasDoTuboParaDn, tipoDaFamiliaDeTubo } from '@hestia/engine';
import { isComponent, ProjectStore, type Command, type Component, type Id, type Project } from '@hestia/model';
import type { PontoTubo } from './tuboGeometria.ts';
import { bloqueio, planoVazio, projetoCom, type PlanoTrecho, type V3 } from './tuboPegadoresPlano.ts';
import { expandirSequencias, sequenciaDe, comandosDeColapso, posDaLig, type Sequencia, type Vizinho } from './tuboSequencia.ts';
import { pontasDoTubo } from './tuboApoio.ts';
import { garantirFamilias } from './tuboDerivacao.ts';
import { ferramentaDeRota, regrasDoTrecho, trechoDoProjeto, type TrechoAlvo } from './tuboTrecho.ts';
import type { ToolEnv } from './types.ts';

/*
 * Emenda automática em todas as edições (fase 4, ficha F6c). Uma edição que muda o comprimento, a posição ou o encontro de um trecho que
 * já é sequência de barras trabalha no TRECHO LÓGICO: `comLogico` recolhe a sequência numa barra só (o planejador da edição enxerga um
 * tubo de ponta a ponta), e no fim `renormalizar` refaz as barras e as emendas do tipo para o comprimento novo, pela MESMA conta do traçado
 * novo (`emendarCadeia`): estica (barras e luvas novas), encurta (as que sobram saem), reaproveita os ids das barras que sobrevivem e liga as
 * pontas de fora. Tudo na transação da edição: um passo de desfazer.
 */

export type AmbienteReplanejar = Pick<ToolEnv, 'project' | 'exec' | 'transaction'> & Partial<Pick<ToolEnv, 'say' | 'options' | 'levelId' | 'metersPerPixel' | 'alert'>>;

const dist = (u: readonly number[], v: readonly number[]): number => Math.hypot((u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0));
const mm = (m: number): number => Math.round(m * 1000); // units-ok: mensagens em mm

/** Ambiente completo para as ferramentas de traçado a partir de um que tem só o essencial (Mover, comprimento digitável). */
export function ambienteCompleto(env: AmbienteReplanejar, levelId: string, projeto?: Project): ToolEnv {
  const base = { options: () => ({}), levelId: () => levelId, metersPerPixel: () => 0.01, say: () => {}, ...env } as unknown as ToolEnv;
  return projeto ? { ...base, project: () => projeto } : base;
}

/** Comprimento da barra (mm) do tubo: o do tipo e o máximo de `L` da família; `Infinity` se o tipo não tem barra. */
export function barraDoTrecho(t: TrechoAlvo): number {
  const tipo = tipoDaFamiliaDeTubo(t.tubo.c.familyId);
  return Math.min(comprimentoBarraDoTipo(tipo, t.tubo.dn, t.tubo.lMax) ?? Infinity, t.tubo.lMax ?? Infinity);
}

function pontoDeFora(xyz: V3, v: Vizinho | undefined, familyId: string): PontoTubo {
  const tubo = v && isComponent(v.comp) && v.comp.familyId === familyId;
  return { xyz: [...xyz], alvo: v && !tubo ? { componentId: v.comp.id, ligacaoId: v.ligacaoId } : null };
}

const idsDe = (s: Sequencia): Id[] => [...s.barras.map((b) => b.id), ...s.luvas.filter((l): l is Id => l !== null)];

export type ResultadoReplanejar =
  | { ok: true; antes: number; depois: number; cortes: number[]; emenda: 'luva' | 'bolsa_direta' | 'sem_peca' | null; mantidas: Id[]; removidas: Id[]; criadas: number; avisos: string[] }
  | { ok: false; motivo: string; sugestao: string | null };

/**
 * Função PURA: para o trecho lógico de `ids` (as barras da sequência, ou o tubo único) e o eixo novo `novoEixo` (pontas de fora, m; sem ele,
 * o eixo atual), diz quantas barras e que cortes (mm) o tipo pede, quais ids sobrevivem (as primeiras, na ordem), quais saem e quantas nascem.
 * Sem emenda possível (eletroduto DN 32 sem luva, corrugado) e acima da barra: `ok: false` com motivo e sugestão.
 */
export function replanejarBarras(p: Project, ids: readonly Id[], novoEixo?: { a: V3; b: V3 }): ResultadoReplanejar {
  const id = ids[0];
  const s = id === undefined ? null : sequenciaDe(p, id);
  const c = id === undefined ? undefined : p.elements[id];
  if (!s || !isComponent(c)) return { ok: false, motivo: 'O trecho não é um tubo rígido com conexões do tipo.', sugestao: null };
  const t = s.trechos[0] as TrechoAlvo;
  const a: PontoTubo = pontoDeFora(novoEixo?.a ?? s.p0, s.viz0, c.familyId);
  const b: PontoTubo = pontoDeFora(novoEixo?.b ?? s.p1, s.viz1, c.familyId);
  const rascunho = projetoCom(p, [{ type: 'deleteElements', ids: idsDe(s) }]);
  if (rascunho.p === null) return { ok: false, motivo: rascunho.erro, sugestao: null };
  const avisos: string[] = [];
  const v = ferramentaDeRota(ambienteCompleto({ project: () => rascunho.p, exec: () => {}, transaction: (_l, fn) => fn() } as AmbienteReplanejar, c.levelId), c, t.tubo).verificarRota(a, b, avisos);
  if (!v) return { ok: false, motivo: 'A família do trecho não tem as duas ligações esperadas.', sugestao: null };
  if (v.bloqueio) return { ok: false, motivo: v.bloqueio.motivo, sugestao: v.bloqueio.sugestao };
  const nos = v.pts.filter((q) => q.emenda);
  const emenda = nos.length === 0 ? null : ((nos[0] as PontoTubo).emenda ?? 'luva');
  const rem = emenda === 'luva' ? (recuosDaEmenda(p, regrasDoTuboParaDn(c.familyId, t.tubo.a.dominio, t.tubo.dn, p), t.tubo.dn) ?? [0, 0]) : [0, 0];
  const bordas = [a.xyz, ...nos.map((q) => q.xyz), b.xyz];
  const cortes = bordas.slice(1).map((q, k) => mm(dist(bordas[k] as V3, q) - (k > 0 ? (rem[1] ?? 0) : 0) - (k < nos.length ? (rem[0] ?? 0) : 0)));
  const depois = cortes.length;
  const antes = s.barras.length;
  const comuns = Math.min(antes, depois);
  return { ok: true, antes, depois, cortes, emenda, mantidas: s.barras.slice(0, comuns).map((x) => x.id), removidas: s.barras.slice(comuns).map((x) => x.id), criadas: Math.max(0, depois - antes), avisos };
}

/**
 * Refaz as barras e as emendas da sequência de `repId` para o comprimento atual (as pontas de fora ficam onde estão). Sem nada a mudar não
 * mexe em nada. `reuso`: as barras antigas (na ordem) cujos ids e propriedades as novas herdam; sem ele, as da sequência de agora.
 * `forcar`: o comprimento do trecho lógico mudou (ou a sequência foi recolhida): refaz mesmo sem barra acima do limite. Devolve `false` (e fala o motivo) se o tipo não tem emenda possível ou a rota não fecha: o plano inteiro é recusado.
 */
export function renormalizar(env: AmbienteReplanejar, repId: Id, reuso: readonly Component[] | undefined, avisos: string[], forcar = false): boolean {
  const p = env.project();
  const c = p.elements[repId];
  const s = sequenciaDe(p, repId);
  if (!isComponent(c) || !s) return true;
  const t = s.trechos[0] as TrechoAlvo;
  // Só refaz quando o comprimento do trecho lógico mudou (`forcar`) ou alguma barra passou da barra do tipo; senão a sequência fica como está.
  const excede = s.trechos.some((x) => dist(x.a, x.b) * 1000 > barraDoTrecho(x) + 0.5);
  if (!excede && (!forcar || s.barras.length === 1)) return true;
  const falar = env.say ?? ((): void => {});
  const r = replanejarBarras(p, [repId]);
  if (!r.ok) {
    falar(`Bloqueado: ${r.motivo}${r.sugestao ? ' ' + r.sugestao : ''}`);
    return false;
  }
  const mesmo = r.depois === s.barras.length && s.barras.every((b, k) => Math.abs(mm(dist(posDaLig(s.trechos[k] as TrechoAlvo, b.entra), posDaLig(s.trechos[k] as TrechoAlvo, b.sai))) - (r.cortes[k] ?? 0)) <= LIMIAR_MM);
  if (mesmo) return true;
  const antigas = reuso ?? s.barras.map((b) => p.elements[b.id] as Component);
  env.exec({ type: 'deleteElements', ids: idsDe(s) });
  const a = pontoDeFora(s.p0, s.viz0, c.familyId);
  const b = pontoDeFora(s.p1, s.viz1, c.familyId);
  const completo = ambienteCompleto(env, c.levelId);
  // O projeto pode ter o tubo sem as conexões do tipo (projeto de exemplo): a luva de emenda entra junto, como no Tubo.
  const familia = env.project().componentFamilies?.[c.familyId];
  const pontas = familia ? pontasDoTubo(familia, t.tubo.dn) : null;
  if (familia && pontas) garantirFamilias(completo, { familia, pontas }, regrasDoTrecho(t.tubo, env.project()), true);
  const ok = ferramentaDeRota(completo, c, t.tubo).gravarRota(a, b, antigas);
  if (ok) avisos.push(`Trecho lógico refeito em ${r.depois} barra(s)${r.depois > 1 ? ` (${r.cortes.map((x) => `${x} mm`).join(' + ')}) ${r.emenda === 'luva' ? 'com luva' : r.emenda === 'bolsa_direta' ? 'com bolsa direta' : 'sem peça'}` : ''}.`);
  return ok;
}

/** Diferença (mm) tolerada entre o corte atual e o que o tipo pede para a sequência contar como já calculada. */
const LIMIAR_MM = 3;

const semEfeito = (pl: PlanoTrecho): boolean => pl.comandos.length === 0 && (pl.passos?.length ?? 0) === 0 && pl.rotas.length === 0;

/**
 * Planeja uma edição sobre o trecho lógico de `id`: `planejar` recebe o projeto com a sequência recolhida numa barra (`rep`) e, em `fimRep`,
 * a ponta dessa barra que corresponde a `fim` ('a' = início `p0`, 'b' = fim `p1` da sequência). Os comandos do recolhimento entram antes
 * dos do plano e o recálculo das barras entra depois (`finais`). Ponta de dentro da sequência (ligada à luva): planeja como sempre, ou, com
 * `interiorLogico`, vale a ponta de fora do mesmo lado.
 */
export function comLogico(p: Project, id: Id, fim: 'a' | 'b' | undefined, planejar: (pc: Project, rep: Id, fimRep: 'a' | 'b' | undefined) => PlanoTrecho, interiorLogico = false): PlanoTrecho {
  const s = sequenciaDe(p, id);
  const depois = (pl: PlanoTrecho, rep: Id, reuso?: readonly Component[], forcar = false): PlanoTrecho => (pl.bloqueado !== undefined || semEfeito(pl) ? pl : { ...pl, finais: [...(pl.finais ?? []), (env, avisos) => renormalizar(env, rep, reuso, avisos, forcar)] });
  if (!s || s.barras.length < 2) return depois(planejar(p, id, fim), id);
  const t = trechoDoProjeto(p, id) as TrechoAlvo;
  let fimRep: 'a' | 'b' | undefined;
  if (fim) {
    const pt = fim === 'a' ? t.a : t.b;
    if (dist(pt, s.p0) < 1e-4) fimRep = 'a';
    else if (dist(pt, s.p1) < 1e-4) fimRep = 'b';
    else if (interiorLogico) {
      // Ponta de dentro da sequência (comprimento digitável): vale a ponta de fora do lado para onde ela aponta.
      const ctr = [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2, (t.a[2] + t.b[2]) / 2];
      const eixo = [s.p1[0] - s.p0[0], s.p1[1] - s.p0[1], s.p1[2] - s.p0[2]];
      const lado = (pt[0] - ctr[0]!) * eixo[0]! + (pt[1] - ctr[1]!) * eixo[1]! + (pt[2] - ctr[2]!) * eixo[2]!;
      fimRep = lado >= 0 ? 'b' : 'a';
    } else return planejar(p, id, fim);
  }
  const cmds = comandosDeColapso(p, s);
  if (!cmds) return planejar(p, id, fim);
  const pc = projetoCom(p, cmds);
  if (pc.p === null) return bloqueio(pc.erro, null, s.p0, s.p1);
  const rep = (s.barras[0] as { id: Id }).id;
  const plano = planejar(pc.p, rep, fimRep);
  if (plano.bloqueado !== undefined || semEfeito(plano)) return plano;
  const reuso = s.barras.map((b) => p.elements[b.id] as Component);
  return depois({ ...plano, comandos: [...cmds, ...plano.comandos] }, rep, reuso, true);
}

/**
 * Depois de um gesto que só mexeu em comandos (Mover): refaz as barras das sequências dos tubos `ids` que esticaram ou encolheram.
 * Ensaia num projeto descartável antes (nada é gravado se alguma recusa); com `gravar`, grava os `comandos` e depois o recálculo. Devolve o motivo da recusa ou `null`.
 */
export function renormalizarAposComandos(env: AmbienteReplanejar, comandos: readonly Command[], ids: readonly Id[], gravar: boolean): string | null {
  const levelDe = (): string => {
    const c = env.project().elements[ids[0] ?? ''];
    return isComponent(c) ? c.levelId : '';
  };
  const loja = new ProjectStore(env.project());
  try {
    for (const c of comandos) loja.exec(c);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  const falas: string[] = [];
  const ensaio: AmbienteReplanejar = { project: () => loja.project, exec: (c) => loja.exec(c), transaction: (l, fn) => loja.transaction(l, fn), say: (m: string) => { falas.push(m); }, options: env.options, levelId: env.levelId ?? levelDe, metersPerPixel: env.metersPerPixel };
  const spanAntes = new Map<Id, number>();
  for (const id of ids) {
    const s0 = sequenciaDe(env.project(), id);
    if (s0) spanAntes.set(id, dist(s0.p0, s0.p1));
  }
  const passar = (alvo: AmbienteReplanejar): boolean => {
    const feitos = new Set<Id>();
    for (const id of ids) {
      if (feitos.has(id) || !alvo.project().elements[id]) continue;
      const s = sequenciaDe(alvo.project(), id);
      s?.barras.forEach((b) => feitos.add(b.id));
      // O comprimento do trecho lógico mudou (esticou ou encolheu): as barras e as emendas são recalculadas.
      const mudou = s !== null && spanAntes.has(id) && Math.abs(dist(s.p0, s.p1) - (spanAntes.get(id) as number)) * 1000 > 0.5;
      if (!renormalizar(alvo, id, undefined, [], mudou)) return false;
    }
    return true;
  };
  try {
    if (!passar(ensaio)) return (falas.pop() ?? 'Não foi possível recalcular as barras.').replace(/^Bloqueado: /, '');
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  if (gravar) {
    for (const c of comandos) env.exec(c);
    passar(env);
  }
  return null;
}

export { expandirSequencias, planoVazio };
