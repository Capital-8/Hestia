import { applyTransform, type Transform } from '@hestia/geom';
import { classeDe, expandirMovimentoComCaixa, planejarMovimentoLigado, portasNoMundo, type AlertaMovimento } from '@hestia/engine';
import { isComponent, newId, transformComponent, type Command, type Component, type Id, type Project } from '@hestia/model';
import { bloqueiaSeInviavel, bloqueio, comandoDePose, planoVazio, problemasNovos, projetoCom, vizinhoDaPonta, type PlanoTrecho, type V3 } from './tuboPegadoresPlano.ts';
import { expandirSequencias } from './tuboSequencia.ts';
import { trechoDoProjeto } from './tuboTrecho.ts';

/*
 * Conjunto MEP (ficha F6a, PARTE 2): tubos, conexões, caixas e dispositivos tratados juntos por Girar, Espelhar, Matriz, Copiar,
 * Deslocar, Paralelo e Alinhar. Tudo PURO: lê o projeto e devolve um `PlanoTrecho` (comandos, alertas, nota e, se inviável, o bloqueio
 * com motivo e sugestão); quem aplica é `aplicarPlanoTrecho` (ensaio em projeto descartável + um passo de desfazer).
 *
 * - Movimento rígido (`planejarTransformacao`): as ligações INTERNAS ao conjunto não mudam (as portas giram junto); as que vão para
 *   fora são re-resolvidas (o tubo de fora estica até a porta nova) ou desfeitas com alerta. Sem giro, o planejador da F4 faz tudo.
 * - Cópia (`planejarCopia`): ids novos, ligações internas refeitas entre as cópias, pontas para fora abertas (com aviso).
 */

export interface PlanoDoConjunto extends PlanoTrecho {
  /** Ids das instâncias criadas (só em `planejarCopia`), na ordem dos membros. */
  novos: Id[];
}

export interface OpcoesConjunto {
  /** Alt: solta as ligações para fora do conjunto (só o movimento rígido). */
  solta?: boolean;
}

/** Membros do conjunto: os ids que são instância de componente. */
/** Barra de uma sequência de barras leva a sequência inteira (barras e luvas): Deslocar, Paralelo, Copiar e os giros tratam o trecho lógico. */
export const membrosDe = (p: Project, ids: readonly Id[]): Component[] => {
  const seq = expandirSequencias(p, ids);
  const comCaixa = expandirMovimentoComCaixa(p, seq);
  const todos = [...new Set([...seq, ...comCaixa])];
  return todos.map((id) => p.elements[id]).filter((c): c is Component => isComponent(c));
};

const nomeDe = (p: Project, c: Component): string => (c.mark.trim() !== '' ? c.mark : (p.componentFamilies?.[c.familyId]?.nome ?? c.familyId));

type Patch = Partial<Omit<Component, 'id' | 'kind' | 'order'>>;

/** Ligação de um membro com algo de fora do conjunto, ou entre dois membros (`interna`). */
interface Elo {
  de: Id;
  ligacao: string;
  outro: Id;
  outraLigacao: string;
  interna: boolean;
}

function elosDo(p: Project, membros: readonly Component[]): Elo[] {
  const set = new Set(membros.map((m) => m.id));
  const out: Elo[] = [];
  for (const m of membros) {
    for (const lig of Object.keys(m.ligacoes ?? {})) {
      const v = vizinhoDaPonta(p, m, lig);
      if (v) out.push({ de: m.id, ligacao: lig, outro: v.comp.id, outraLigacao: v.ligacaoId, interna: set.has(v.comp.id) });
    }
  }
  return out;
}

/** Pose nova de um membro sob a transformação `tr` em planta mais `dz` (m) em cota; `null` se o trecho degenera. */
export function patchDoMembro(p: Project, c: Component, tr: Transform, dz = 0): Patch | null {
  const t = trechoDoProjeto(p, c.id);
  if (t) {
    const mover = (q: V3): V3 => {
      const r = applyTransform(tr, { x: q[0], y: q[1] });
      return [r.x, r.y, q[2] + dz];
    };
    const cmd = comandoDePose(p, t, mover(t.a), mover(t.b));
    if (cmd && cmd.type === 'updateComponent') {
      // Trecho de eixo vertical em planta: os extremos não definem o giro em torno do eixo; giro e espelho vêm da pose rígida.
      if ((tr.kind === 'rotate' || tr.kind === 'mirror') && Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) < 1e-9) {
        const n = transformComponent(c, tr);
        return { ...cmd.patch, rotation: n.rotation, mirrored: n.mirrored };
      }
      return cmd.patch;
    }
  }
  const n = transformComponent(c, tr);
  return { x: n.x, y: n.y, z: c.z + dz, rotation: n.rotation, mirrored: n.mirrored };
}

const centroDe = (membros: readonly Component[]): V3 => [membros[0]?.x ?? 0, membros[0]?.y ?? 0, membros[0]?.z ?? 0];

/** Mesma conta para o que é só vermelho: a posição do primeiro membro. */
const ref = (membros: readonly Component[]): { a: V3; b: V3 } => ({ a: centroDe(membros), b: centroDe(membros) });

function comandosDePose(p: Project, membros: readonly Component[], tr: Transform, dz: number): Command[] | null {
  const out: Command[] = [];
  for (const m of membros) {
    const patch = patchDoMembro(p, m, tr, dz);
    if (!patch) return null;
    out.push({ type: 'updateComponent', id: m.id, patch });
  }
  return out;
}

const desligar = (e: Elo): Command => ({ type: 'disconnectComponents', a: e.de, ligacaoA: e.ligacao });

/**
 * Movimento rígido do conjunto: translação de `tr.d` (m) em planta e `dz` em cota, giro ou espelho. As ligações para fora acompanham
 * (tubo de fora estica, conexão vem junto) ou se desfazem com alerta; as internas ficam.
 */
export function planejarTransformacao(p: Project, ids: readonly Id[], tr: Transform, dz = 0, opc: OpcoesConjunto = {}): PlanoTrecho {
  const membros = membrosDe(p, ids);
  if (membros.length === 0) return planoVazio();
  if (tr.kind === 'translate' && Math.hypot(tr.d.x, tr.d.y, dz) < 1e-9) return planoVazio();
  if (tr.kind === 'translate' && !opc.solta) {
    const plano = planejarMovimentoLigado(p, membros.map((m) => m.id), [tr.d.x, tr.d.y, dz]);
    const recusa = bloqueiaSeInviavel(plano, ref(membros));
    return recusa ?? planoVazio({ comandos: plano.comandos, alertas: plano.alertas, esticados: plano.esticados });
  }
  const poses = comandosDePose(p, membros, tr, dz);
  if (!poses) return bloqueio('O trecho ficaria com comprimento nulo.', null, centroDe(membros), centroDe(membros));
  const externos = elosDo(p, membros).filter((e) => !e.interna);
  const soltar = (alertas: AlertaMovimento[], motivo: (e: Elo) => string): Command[] =>
    externos.map((e) => {
      alertas.push({ codigo: 'ligacao_desfeita', elementId: e.de, motivo: `Ligação entre ${nomeDe(p, p.elements[e.de] as Component)} e ${nomeDe(p, p.elements[e.outro] as Component)} desfeita: ${motivo(e)}` });
      return desligar(e);
    });
  if (opc.solta || externos.length === 0) {
    const alertas: AlertaMovimento[] = [];
    const des = soltar(alertas, () => 'o conjunto foi movido sem acompanhar as ligações.');
    return planoVazio({ comandos: [...des, ...poses], alertas });
  }
  const acompanha = acompanhar(p, poses, externos);
  const final = projetoCom(p, acompanha.comandos);
  if (final.p !== null && problemasNovos(p, final.p).length === 0) return planoVazio({ comandos: acompanha.comandos, alertas: acompanha.alertas, esticados: acompanha.esticados });
  const alertas: AlertaMovimento[] = [];
  const des = soltar(alertas, () => 'a peça girou e o tubo de fora não alcança a porta nova sem deixar a rede com problema.');
  return planoVazio({ comandos: [...des, ...poses], alertas });
}

/** Tenta levar cada tubo de fora até a porta nova do membro; o que não der vira ligação desfeita com o motivo do planejador. */
function acompanhar(p: Project, poses: readonly Command[], externos: readonly Elo[]): { comandos: Command[]; alertas: AlertaMovimento[]; esticados: PlanoTrecho['esticados'] } {
  const comandos: Command[] = [];
  const alertas: AlertaMovimento[] = [];
  const esticados: PlanoTrecho['esticados'] = [];
  const movido = projetoCom(p, poses);
  let w = movido.p ?? p;
  const feitos: Command[] = [];
  for (const e of externos) {
    const membro = w.elements[e.de];
    const fora = w.elements[e.outro];
    const desfazer = (motivo: string): void => {
      alertas.push({ codigo: 'ligacao_desfeita', elementId: e.de, motivo: `Ligação entre ${nomeDe(p, p.elements[e.de] as Component)} e ${nomeDe(p, p.elements[e.outro] as Component)} desfeita: ${motivo}` });
      const r = projetoCom(w, [desligar(e)]);
      if (r.p) w = r.p;
      feitos.push(desligar(e));
    };
    if (!isComponent(membro) || !isComponent(fora) || classeDe(w, fora) !== 'tubo') {
      desfazer('a ligação para fora do conjunto só acompanha tubo; a outra ponta é uma peça.');
      continue;
    }
    const T = trechoDoProjeto(w, fora.id);
    const porta = portasNoMundo(w, membro).find((x) => x.id === e.ligacao);
    if (!T || !porta) {
      desfazer('a porta não foi encontrada depois do movimento.');
      continue;
    }
    const fim: 'a' | 'b' = e.outraLigacao === T.tubo.idA ? 'a' : 'b';
    const sem = projetoCom(w, [desligar(e)]);
    if (sem.p === null) {
      desfazer(sem.erro);
      continue;
    }
    const pl = planejarMovimentoLigado(sem.p, [], [0, 0, 0], { pontaLivre: { tuboId: fora.id, fim, pt: [...porta.posicaoMundo] } });
    const aplicado = pl.bloqueado === undefined ? projetoCom(sem.p, [...pl.comandos, { type: 'connectComponents', a: e.de, ligacaoA: e.ligacao, b: e.outro, ligacaoB: e.outraLigacao }]) : null;
    if (aplicado?.p) {
      w = aplicado.p;
      feitos.push(desligar(e), ...pl.comandos, { type: 'connectComponents', a: e.de, ligacaoA: e.ligacao, b: e.outro, ligacaoB: e.outraLigacao });
      esticados.push(...pl.esticados);
      alertas.push(...pl.alertas);
    } else {
      desfazer(pl.bloqueado ?? aplicado?.erro ?? 'o tubo não alcança a porta.');
    }
  }
  comandos.push(...poses, ...feitos);
  return { comandos, alertas, esticados };
}

/** Plano de COPIAR o conjunto sob `tr` (+ `dz`): ids novos, ligações internas refeitas, pontas para fora abertas. */
export function planejarCopia(p: Project, ids: readonly Id[], tr: Transform, dz = 0, mint: (prefixo: string) => Id = newId): PlanoDoConjunto {
  const membros = membrosDe(p, ids);
  const vazio: PlanoDoConjunto = { ...planoVazio(), novos: [] };
  if (membros.length === 0) return vazio;
  const novo = new Map<Id, Id>(membros.map((m) => [m.id, mint('cm')]));
  const comandos: Command[] = [];
  for (const m of membros) {
    const patch = patchDoMembro(p, m, tr, dz);
    if (!patch) return { ...bloqueio('A cópia do trecho ficaria com comprimento nulo.', null, centroDe(membros), centroDe(membros)), novos: [] };
    const { ligacoes: _l, groupId: _g, order: _o, ...solto } = structuredClone(m) as Component & { order?: number };
    const caixaCopia = m.caixaId !== undefined ? novo.get(m.caixaId) : undefined;
    const { caixaId: _c, ...semCaixa } = solto;
    comandos.push({
      type: 'addComponent',
      component: { ...semCaixa, ...patch, id: novo.get(m.id) as Id, ...(caixaCopia !== undefined ? { caixaId: caixaCopia } : {}), mark: '' },
    });
  }
  const vistos = new Set<string>();
  const elos = elosDo(p, membros);
  for (const e of elos.filter((x) => x.interna)) {
    const chave = [`${e.de}.${e.ligacao}`, `${e.outro}.${e.outraLigacao}`].sort().join('|');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    comandos.push({ type: 'connectComponents', a: novo.get(e.de) as Id, ligacaoA: e.ligacao, b: novo.get(e.outro) as Id, ligacaoB: e.outraLigacao });
  }
  const abertas = elos.filter((e) => !e.interna).length;
  const nota = abertas > 0 ? `A cópia fica com ${abertas} ponta(s) aberta(s): as ligações para fora do conjunto não são copiadas.` : undefined;
  return { ...planoVazio({ comandos, ...(nota ? { nota } : {}) }), novos: [...novo.values()] };
}

/** Junta planos em sequência (matriz: várias cópias num só passo); o primeiro bloqueio vale para todos. */
export function juntarPlanos(planos: readonly PlanoTrecho[]): PlanoTrecho {
  const ruim = planos.find((x) => x.bloqueado !== undefined);
  if (ruim) return ruim;
  return planoVazio({
    comandos: planos.flatMap((x) => x.comandos),
    alertas: planos.flatMap((x) => x.alertas),
    esticados: planos.flatMap((x) => x.esticados),
    ...(planos.some((x) => x.nota) ? { nota: [...new Set(planos.map((x) => x.nota).filter((n): n is string => !!n))].join(' ') } : {}),
  });
}
