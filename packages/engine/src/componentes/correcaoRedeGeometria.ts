import { familiaDaBiblioteca, type Command, type Component, type Familia, type Project } from '@hestia/model';
import { categoriaDaFamilia } from './categoriaPeca.ts';
import { conferirCorrecao, comPlano, componenteDe, idLivre, semCorrecao, simular, type ResultadoCorrecao } from './correcaoRedeTipos.ts';
import { AFASTAMENTO_MAXIMO_CONEXAO, type Diagnostico } from './diagnosticoRede.ts';
import { afastamentoDoPar, encaixarLigacoes, ligacoesCompativeis, posicaoDaPontaNaBolsa, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import { planejarMovimentoLigado } from './movimentoLigado.ts';
import { lerTuboMov, portasNoMundo, type V3 } from './movimentoLigadoRede.ts';
import { nomeDoComponente } from './movimentoLigadoValida.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { posicionarConexao } from './posicaoConexao.ts';
import { dnDaInstancia, nega, soma, subtrai, tipoComDn } from './trocaBitolaGeometria.ts';
import { tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';

/* Correções que mexem na geometria (ficha F10): conexão afastada, conexões coladas, ponta aberta. Puras: devolvem comandos. */

const mmDe = (m: number): string => String(Math.round(m * 10000) / 10).replace('.', ','); // units-ok: texto em mm do plano

const porta = (p: Project, c: Component, id: string): LigacaoNoMundo | undefined => portasNoMundo(p, c).find((l) => l.id === id);
const ligar = (a: Component, la: string, b: Component, lb: string): Command => ({ type: 'connectComponents', a: a.id, ligacaoA: la, b: b.id, ligacaoB: lb });
const soltar = (a: Component, la: string): Command => ({ type: 'disconnectComponents', a: a.id, ligacaoA: la });

/** Família do catálogo que o projeto ainda não tem entra com `upsertFamily` antes de ser usada. */
function garantirFamilia(p: Project, id: string, cmds: Command[]): Familia | null {
  const f = p.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  if (!f) return null;
  if (!p.componentFamilies?.[id]) cmds.push({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

/** Move a ponta `lig` de `c` por `d` (m): estica o tubo pela ponta solta ou desloca a peça com o que está ligado (planejador da F4). */
function moverPonta(base: Project, c: Component, lig: string, d: V3): { comandos: Command[]; alertas: string[] } | null {
  const t = lerTuboMov(base, c);
  if (t) {
    const alvo = t.idA === lig ? t.a : t.b;
    const pt = soma(alvo.posicaoMundo, d);
    const pl = planejarMovimentoLigado(base, [], [0, 0, 0], { pontaLivre: { tuboId: c.id, fim: t.idA === lig ? 'a' : 'b', pt } });
    return pl.bloqueado === undefined ? { comandos: pl.comandos, alertas: pl.alertas.map((a) => a.motivo) } : null;
  }
  const pl = planejarMovimentoLigado(base, [c.id], d);
  return pl.bloqueado === undefined ? { comandos: pl.comandos, alertas: pl.alertas.map((a) => a.motivo) } : null;
}

/** Conexão afastada: leva a peça (ou estica o tubo) até a porta do par; sem como, desfaz a ligação com alerta. */
export function corrigirAfastada(p: Project, d: Diagnostico): ResultadoCorrecao {
  const a = componenteDe(p, d.elementId);
  const b = componenteDe(p, d.outroId);
  const lb = a?.ligacoes?.[d.ligacaoId ?? '']?.ligacaoId;
  const pa = a && d.ligacaoId ? porta(p, a, d.ligacaoId) : undefined;
  const pb = b && lb ? porta(p, b, lb) : undefined;
  if (!a || !b || !d.ligacaoId || !lb || !pa || !pb) return semCorrecao('A conexão não pôde ser lida.');
  const desl: V3 = encaixarLigacoes(pa, [pb], Infinity)?.deslocamento ?? subtrai(pb.posicaoMundo, pa.posicaoMundo);
  const corte = soltar(a, d.ligacaoId);
  const base = simular(p, [corte]);
  if (!base) return semCorrecao('A conexão não pôde ser lida.');
  const nLig = (c: Component): number => Object.keys(c.ligacoes ?? {}).length;
  const opcoes = [
    { c: a, lig: d.ligacaoId, d: desl, outro: b },
    { c: b, lig: lb, d: nega(desl) as V3, outro: a },
  ].sort((x, y) => Number(lerTuboMov(p, y.c) !== null) - Number(lerTuboMov(p, x.c) !== null) || nLig(x.c) - nLig(y.c));
  for (const o of opcoes) {
    const mov = moverPonta(base, o.c, o.lig, o.d);
    if (!mov) continue;
    const comandos = [corte, ...mov.comandos, ligar(a, d.ligacaoId, b, lb)];
    if (conferirCorrecao(p, comandos, d) !== null) continue;
    const tubo = lerTuboMov(p, o.c) !== null;
    const quanto = mmDe(Math.hypot(...o.d));
    return comPlano(tubo ? `Esticar o tubo ${nomeDoComponente(p, o.c)} ${quanto} mm até ${nomeDoComponente(p, o.outro)}` : `Mover ${nomeDoComponente(p, o.c)} ${quanto} mm até encontrar ${nomeDoComponente(p, o.outro)}`, comandos, mov.alertas);
  }
  const comandos = [corte];
  const desfeita = conferirCorrecao(p, comandos, d) === null;
  return desfeita ? comPlano(`Desfazer a ligação entre ${nomeDoComponente(p, a)} e ${nomeDoComponente(p, b)}`, comandos, ['Não há como encontrar as peças sem quebrar outra ligação: a ligação foi desfeita e as duas pontas ficam abertas.'], false) : semCorrecao('Nenhuma forma segura de reencontrar as duas peças.');
}

/** Acrescenta a `cmds` (que valem sobre `p`) o tubo curto (família do tipo, DN da peça) de `de` até `para` (m), ligado a `a` e `b`; devolve o motivo da falha. */
function tuboCurto(p: Project, cmds: Command[], a: Component, la: string, b: Component, lb: string, pa: LigacaoNoMundo, pb: LigacaoNoMundo): string | null {
  const fim = (l: LigacaoNoMundo): V3 => (l.encaixe?.tipo === 'bolsa' ? posicaoDaPontaNaBolsa(l) : l.posicaoMundo);
  const de = fim(pa);
  const para = fim(pb);
  const tipo = categoriaDaFamilia(a.familyId)?.tipo ?? categoriaDaFamilia(b.familyId)?.tipo;
  const famId = tipo?.regras.tubo;
  const dn = dnDaInstancia(p, a) ?? dnDaInstancia(p, b);
  const familia = famId ? garantirFamilia(p, famId, cmds) : null;
  if (!famId || !familia || dn === null) return 'o tipo de tubulação não tem tubo para o tubo curto';
  const id = idLivre(p, `${a.id}_tubo_curto`);
  const t = trechoDeTubo(de, para, { id: famId }, dn, { id, levelId: a.levelId });
  if (!t) return 'não há comprimento para o tubo curto';
  cmds.push({ type: 'addComponent', component: { ...t, typeId: tipoComDn(familia, dn) ?? t.typeId, values: { ...(t.values ?? {}), DN: dn } } });
  const prova = simular(p, cmds);
  const novo = prova ? componenteDe(prova, id) : undefined;
  const pts = novo && prova ? portasNoMundo(prova, novo).sort((x, y) => x.posicaoMundo[0] - y.posicaoMundo[0] || x.posicaoMundo[1] - y.posicaoMundo[1] || x.posicaoMundo[2] - y.posicaoMundo[2]) : [];
  const perto = (q: V3): LigacaoNoMundo | undefined => pts.slice().sort((x, y) => Math.hypot(...subtrai(x.posicaoMundo, q)) - Math.hypot(...subtrai(y.posicaoMundo, q)))[0];
  const ta = perto(de);
  const tb = perto(para);
  if (!novo || !ta || !tb || ta.id === tb.id) return 'o tubo curto não pôde ser montado';
  cmds.push(ligar(a, la, novo, ta.id), ligar(novo, tb.id, b, lb));
  return null;
}

/** Conexões coladas: afasta a segunda peça e põe o tubo curto obrigatório; sem espaço, tira a luva colada com alerta. */
export function corrigirColadas(p: Project, d: Diagnostico, alvo: Diagnostico = d): ResultadoCorrecao {
  const a = componenteDe(p, d.elementId);
  const b = componenteDe(p, d.outroId);
  const la = d.ligacaoId;
  const lb = a?.ligacoes?.[la ?? '']?.ligacaoId;
  const pa = a && la ? porta(p, a, la) : undefined;
  if (!a || !b || !la || !lb || !pa || (d.valor ?? 0) <= 0) return semCorrecao('A conexão não pôde ser lida.');
  const gap = (d.valor ?? 0) / 1000;
  const pb0 = porta(p, b, lb);
  if (!pb0) return semCorrecao('A conexão não pôde ser lida.');
  const alem = (l: LigacaoNoMundo, de: LigacaoNoMundo): V3 => subtrai(soma(de.posicaoMundo, de.direcaoMundo, gap), l.posicaoMundo);
  const corte = soltar(a, la);
  const base = simular(p, [corte]);
  const tentativas = [
    { mover: b, lig: lb, fixo: a, lf: la, d: alem(pb0, pa) },
    { mover: a, lig: la, fixo: b, lf: lb, d: alem(pa, pb0) },
  ];
  for (const t of tentativas) {
    const mov = base ? moverPonta(base, t.mover, t.lig, t.d) : null;
    if (!mov) continue;
    const cmds: Command[] = [corte, ...mov.comandos];
    const depois = simular(p, cmds);
    const movido = depois ? componenteDe(depois, t.mover.id) : undefined;
    const pm = movido && depois ? porta(depois, movido, t.lig) : undefined;
    const pf = depois ? porta(depois, t.fixo, t.lf) : undefined;
    if (!pm || !pf) continue;
    const falha = t.fixo === a ? tuboCurto(p, cmds, a, la, b, lb, pf, pm) : tuboCurto(p, cmds, a, la, b, lb, pm, pf);
    if (falha !== null || conferirCorrecao(p, cmds, alvo) !== null) continue;
    return comPlano(`Inserir tubo curto de ${mmDe(gap)} mm entre ${nomeDoComponente(p, a)} e ${nomeDoComponente(p, b)}`, cmds, mov.alertas);
  }
  const luva = [a, b].find((c) => categoriaDaFamilia(c.familyId)?.categoria === 'luva');
  if (luva) {
    const comandos: Command[] = [{ type: 'deleteElements', ids: [luva.id] }];
    if (conferirCorrecao(p, comandos, alvo) === null) return comPlano(`Remover ${nomeDoComponente(p, luva)} (colada)`, comandos, ['Sem comprimento para o tubo curto: a luva foi removida e as pontas ficam abertas.'], false);
  }
  return semCorrecao('Não há comprimento disponível para o tubo curto e a peça colada não pode ser removida sem perder a ligação.');
}

/** Ponta aberta: liga à porta compatível a menos do afastamento máximo; senão fecha com o tampão do tipo, se existir. */
export function corrigirAberta(p: Project, d: Diagnostico): ResultadoCorrecao {
  const c = componenteDe(p, d.elementId);
  const pc = c && d.ligacaoId ? porta(p, c, d.ligacaoId) : undefined;
  if (!c || !d.ligacaoId || !pc) return semCorrecao('A ligação não pôde ser lida.');
  for (const o of Object.values(p.elements)) {
    if (o.kind !== 'component' || o.id === c.id) continue;
    const alvo = portasNoMundo(p, o).find((l) => o.ligacoes?.[l.id] === undefined && ligacoesCompativeis(pc, l).ok && afastamentoDoPar(pc, l) <= AFASTAMENTO_MAXIMO_CONEXAO);
    if (!alvo) continue;
    const comandos = [ligar(c, d.ligacaoId, o, alvo.id)];
    if (conferirCorrecao(p, comandos, d) === null) return comPlano(`Ligar a ponta de ${nomeDoComponente(p, c)} a ${nomeDoComponente(p, o)}`, comandos);
  }
  const tipo = tipoDaFamiliaDeTubo(c.familyId) ?? categoriaDaFamilia(c.familyId)?.tipo;
  const tampaoId = tipo?.regras.tampao ?? '';
  const dn = dnDaInstancia(p, c);
  if (tampaoId === '' || dn === null) return semCorrecao(tampaoId === '' ? 'Este tipo de tubulação não tem tampão para fechar a ponta.' : 'Sem a bitola da ponta não há tampão certo.');
  const cmds: Command[] = [];
  const familia = garantirFamilia(p, tampaoId, cmds);
  const pos = familia ? posicionarConexao(familia, pc.posicaoMundo, { tipo: 'luva', familiaId: tampaoId, direcoes: [nega(pc.direcaoMundo)], diametros: [dn] }) : null;
  if (!familia || !pos) return semCorrecao('O tampão do tipo não encaixa nesta ponta.');
  const id = idLivre(p, `${c.id}_tampao_${d.ligacaoId}`);
  const tampao: Omit<Component, 'order'> = { id, kind: 'component', familyId: tampaoId, typeId: pos.typeId ?? null, levelId: c.levelId, x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: '' };
  // A bolsa do tampão engole a ponta pela profundidade: o tampão é deslocado até o encaixe certo (mesma conta da ligação por encaixe).
  const virtual: Component = { ...tampao, order: 0 };
  const ligCap = portasNoMundo({ ...p, componentFamilies: { ...p.componentFamilies, [tampaoId]: familia }, elements: { ...p.elements, [id]: virtual } }, virtual)[0];
  const enc = ligCap ? encaixarLigacoes(ligCap, [pc], 0.5) : null;
  const [ox, oy, oz] = enc?.deslocamento ?? [0, 0, 0];
  cmds.push({ type: 'addComponent', component: { ...tampao, x: tampao.x + ox, y: tampao.y + oy, z: tampao.z + oz } });
  cmds.push({ type: 'connectComponents', a: id, ligacaoA: pos.ligacoes[0] ?? '', b: c.id, ligacaoB: d.ligacaoId });
  const falha = conferirCorrecao(p, cmds, d);
  return falha === null ? comPlano(`Fechar a ponta de ${nomeDoComponente(p, c)} com tampão`, cmds, [], false) : semCorrecao(`O tampão não fechou a ponta com segurança: ${falha}.`);
}
