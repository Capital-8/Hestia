import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Command, type Component, type Id, type Project } from '@hestia/model';
import { posicionarConexao, type TipoConexao } from './posicaoConexao.ts';
import { posicaoDaPontaNaBolsa } from './ligacoesEncaixe.ts';
import { portasNoMundo } from './movimentoLigadoRede.ts';
import { trechoDeTubo } from './orientarSegmento.ts';

/* Redes de teste da correção guiada (ficha F10), montadas à mão com o catálogo Krona. Só para testes. */

export type V3 = [number, number, number];
export const SOL = { tubo: 'fam_krona_soldavel_tubo_corte', joelho: 'fam_krona_soldavel_joelho90', luva: 'fam_krona_soldavel_luva', reducao: 'fam_krona_soldavel_luva_reducao', tampao: 'fam_krona_soldavel_tampao' };
export const ESG = { tubo: 'fam_krona_esgoto_tubo_corte', tampao: 'fam_krona_esgoto_tampao' };

export const novaLoja = (familias: string[]): ProjectStore => {
  const s = new ProjectStore(createEmptyProject('t'));
  for (const f of familias) s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(f)!) });
  return s;
};

export const comp = (p: Project, id: Id): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error('sem ' + id);
  return c;
};

export const addTubo = (s: ProjectStore, id: Id, fam: string, a: V3, b: V3, dn: number): void => {
  const t = trechoDeTubo(a, b, { id: fam }, dn, { id, levelId: 'lv_0' });
  if (!t) throw new Error('trecho nulo');
  s.exec({ type: 'addComponent', component: t });
};

/** Peça de conexão no ponto: direções para fora de cada porta (rumo aos tubos). Devolve os ids das ligações e os recuos (m). */
export function addPeca(s: ProjectStore, id: Id, fam: string, tipo: TipoConexao, ponto: V3, direcoes: V3[], diametros: number[]): { ligacoes: string[]; recuos: number[] } {
  const pos = posicionarConexao(s.project.componentFamilies![fam]!, ponto, { tipo, familiaId: fam, direcoes, diametros })!;
  s.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: fam, typeId: pos.typeId ?? null, levelId: 'lv_0', x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: '' } });
  return { ligacoes: pos.ligacoes, recuos: pos.recuos };
}

export const ligar = (s: ProjectStore, a: Id, la: string, b: Id, lb: string): void => s.exec({ type: 'connectComponents', a, ligacaoA: la, b, ligacaoB: lb });

/** Recuos (m) das portas da peça, para encostar uma na outra. */
export const recuosDe = (s: ProjectStore, fam: string, tipo: TipoConexao, direcoes: V3[], diametros: number[]): number[] =>
  posicionarConexao(s.project.componentFamilies![fam]!, [0, 0, 0], { tipo, familiaId: fam, direcoes, diametros })!.recuos;

/** Soldável 25: tubo t0 -> joelho j -> redução r (colada ao joelho, DN 25 -> 32) -> tubo t1 (DN 32). Joelho e redução ligados direto, bocas sobre a mesma posição. */
export function joelhoComReducaoColada(): ProjectStore {
  const s = novaLoja([SOL.tubo, SOL.joelho, SOL.reducao, SOL.tampao]);
  const dj: V3[] = [[-1, 0, 0], [0, 1, 0]];
  const dr: V3[] = [[0, -1, 0], [0, 1, 0]];
  const rj = [0];
  const j = addPeca(s, 'j', SOL.joelho, 'curva90', [1, 0, 0.5], dj, [25, 25]);
  const r = addPeca(s, 'r', SOL.reducao, 'reducao', [1, 0.2, 0.5], dr, [25, 32]);
  const portaJ = portasNoMundo(s.project, comp(s.project, 'j')).find((l) => l.id === j.ligacoes[1])!;
  const portaR = portasNoMundo(s.project, comp(s.project, 'r')).find((l) => l.id === r.ligacoes[0])!;
  const dy = portaJ.posicaoMundo[1] - portaR.posicaoMundo[1];
  s.exec({ type: 'updateComponent', id: 'r', patch: { y: comp(s.project, 'r').y + dy } });
  const saida = posicaoDaPontaNaBolsa(portasNoMundo(s.project, comp(s.project, 'r')).find((l) => l.id === r.ligacoes[1])!);
  const entrada = posicaoDaPontaNaBolsa(portasNoMundo(s.project, comp(s.project, 'j')).find((l) => l.id === j.ligacoes[0])!);
  void rj;
  addTubo(s, 't0', SOL.tubo, [0, 0, 0.5], entrada, 25);
  addTubo(s, 't1', SOL.tubo, saida as V3, [saida[0], saida[1] + 1, saida[2]], 32);
  ligar(s, 'j', j.ligacoes[0]!, 't0', 'b');
  ligar(s, 'j', j.ligacoes[1]!, 'r', r.ligacoes[0]!);
  ligar(s, 'r', r.ligacoes[1]!, 't1', 'a');
  return s;
}

/** Aplica o plano numa transação (um passo de desfazer). */
export const aplicarPlano = (s: ProjectStore, comandos: readonly Command[]): void => s.transaction('corrigir', () => { for (const c of comandos) s.exec(c); });
