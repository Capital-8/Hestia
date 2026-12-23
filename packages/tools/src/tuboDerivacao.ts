import { curvasVerticaisDe, rolagensDeSecao, avaliarDerivacao, chaveComprimentoDaFamilia, comprimentoDoSegmento, familiasDeReducaoEspeciais, posicionarConexao, trechoDeTubo, type ConexaoEncontro, type PontoSegmento, type PosicaoConexao, type RegrasConexao, type TrechoEncontro } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, newId, type Id } from '@hestia/model';
import { extremosDoTubo, tuboSob, type PontoTubo } from './tuboGeometria.ts';
import type { ContextoTraco } from './tuboApoio.ts';
import type { ToolEnv } from './types.ts';

/*
 * Gravação das conexões do traçado de tubulação (extraído do `tuboTool.ts` na ficha F5): a peça de um encontro ou derivação, o aparo
 * das pontas na bolsa e a DIVISÃO do tubo sob um ponto do meio, com o tê ou a junção 45° e as ligações do tubo antigo preservadas.
 * Tudo roda dentro da transação do trecho (um passo de desfazer).
 */

/** Recuo (m) a aplicar numa ponta de trecho depois das conexões: o tubo entra na bolsa. */
export interface Aparo {
  id: Id;
  ponta: 'a' | 'b';
  recuo: number;
}

/** Instala a conexão `c` em `ponto` e liga cada boca ao trecho correspondente de `alvos` (mesma ordem de `c.direcoes`); null se faltar a família ou a geometria não casar. */
export function inserirConexao(env: ToolEnv, c: ConexaoEncontro, ponto: PontoSegmento, alvos: Array<{ componentId: Id; ligacaoId: string }>, avisos: string[], noEixoDe?: number): PosicaoConexao | null {
  const fam = env.project().componentFamilies?.[c.familiaId];
  if (!fam) {
    avisos.push(`A família de conexão ${c.familiaId} não está no projeto: trechos ligados direto.`);
    return null;
  }
  // Redução excêntrica (B6b): `noEixoDe` = índice do trecho cujo eixo passa por `ponto`; a peça fica no eixo do trecho MAIOR (a referência da família).
  const prova = noEixoDe === undefined ? null : posicionarConexao(fam, ponto, c);
  const d = prova?.deslocamentos[noEixoDe ?? 0];
  const pos = posicionarConexao(fam, d ? [ponto[0] - d[0], ponto[1] - d[1], ponto[2] - d[2]] : ponto, c);
  if (!pos) {
    avisos.push(`A família ${c.familiaId} não tem as ligações esperadas: trechos ligados direto.`);
    return null;
  }
  const cid = newId('cm');
  env.exec({ type: 'addComponent', component: { id: cid, kind: 'component', familyId: fam.id, typeId: pos.typeId ?? null, levelId: env.levelId(), x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: '' } });
  alvos.forEach((al, k) => env.exec({ type: 'connectComponents', a: cid, ligacaoA: pos.ligacoes[k] ?? '', b: al.componentId, ligacaoB: al.ligacaoId }));
  return pos;
}

/**
 * Derivação: divide o tubo sob `pt` em dois (o primeiro mantém o id e as ligações do início; o segundo leva a ligação do fim) e instala o
 * tê ou a junção ligando corrida, corrida e ramal. `minha` = ligação do trecho novo (`id`) que toca o meio. Os aparos entram em `aparos`.
 */
export function derivarNoMeio(env: ToolEnv, ctx: ContextoTraco, id: Id, minha: string, ponta: 'a' | 'b', pt: PontoTubo, novo: TrechoEncontro, regras: RegrasConexao, aparos: Aparo[], avisos: string[]): void {
  const alvo = tuboSob(env.project(), ctx.familia.id, pt.xyz, 1e-6, 1e-6, id);
  if (!alvo) return;
  const { c: t, ext } = alvo;
  const dominio = ctx.pontas.inicio.dominio;
  const secao = ctx.secaoDuto ?? ext.secao;
  const r = avaliarDerivacao({ a: ext.a, b: ext.b, dn: ext.dn, dominio, ...(ext.secao ? { secao: ext.secao } : {}) }, pt.xyz, { ...novo, dominio, ...(secao ? { secao } : {}) }, ponta, regras);
  const fam = r.conexao ? env.project().componentFamilies?.[r.conexao.familiaId] : undefined;
  if (!r.conexao || !fam || !posicionarConexao(fam, pt.xyz, r.conexao)) {
    avisos.push(r.aviso ?? 'Derivação sem a família de conexão no projeto: o trecho fica solto.');
    return;
  }
  const idT2 = newId('cm');
  const familiaExistente = env.project().componentFamilies?.[t.familyId] ?? ctx.familia;
  const segundo = trechoDeTubo(pt.xyz, ext.b, familiaExistente, ext.dn, { id: idT2, levelId: t.levelId, giroAtual: t.inclinacao?.[1] });
  if (!segundo) return;
  const chaveComp = chaveComprimentoDaFamilia(familiaExistente.id);
  const primeiroL = comprimentoDoSegmento(ext.a, pt.xyz) * 1000;
  const antigoFim = t.ligacoes?.[ext.idB];
  env.exec({ type: 'addComponent', component: { ...segundo, values: { ...t.values, [chaveComp]: comprimentoDoSegmento(pt.xyz, ext.b) * 1000 } } });
  if (antigoFim) env.exec({ type: 'disconnectComponents', a: t.id, ligacaoA: ext.idB });
  env.exec({ type: 'updateComponent', id: t.id, patch: { values: { ...t.values, [chaveComp]: primeiroL } } });
  if (antigoFim) env.exec({ type: 'connectComponents', a: idT2, ligacaoA: ext.idB, b: antigoFim.componenteId, ligacaoB: antigoFim.ligacaoId });
  const pos = inserirConexao(env, r.conexao, pt.xyz, [{ componentId: t.id, ligacaoId: ext.idB }, { componentId: idT2, ligacaoId: ext.idA }, { componentId: id, ligacaoId: minha }], avisos);
  if (pos) aparos.push({ id: t.id, ponta: 'b', recuo: pos.recuos[0] ?? 0 }, { id: idT2, ponta: 'a', recuo: pos.recuos[1] ?? 0 }, { id, ponta, recuo: pos.recuos[2] ?? 0 });
}

/**
 * Encurta a ponta `ponta` do trecho `id` em `recuo` (m) rumo à outra ponta; recuo maior que o trecho é ignorado com aviso. Recuo NEGATIVO
 * (ficha B6b: a ponta do DN maior entra na bolsa grande da luva de redução soldável) ALONGA o tubo para além do ponto de encontro, sem passar do
 * `L` máximo da família (acima disso o tubo fica como está, com aviso).
 */
export function aparar(env: ToolEnv, id: Id, ponta: 'a' | 'b', recuo: number, avisos: string[]): void {
  if (Math.abs(recuo) < 1e-9) return;
  const projeto = env.project();
  const c = projeto.elements[id];
  let ext = isComponent(c) ? extremosDoTubo(projeto, c) : null;
  if (!isComponent(c) || !ext) return;
  // F6b: a barra nasce com `L` (ou `P`, no duto) = eixo (maior que o máximo da família quando a luva ainda vai recuá-la); o resolvedor trunca o extremo no máximo, então o
  // comprimento vem do valor gravado e o extremo B do eixo é refeito a partir de A.
  const chaveComp = chaveComprimentoDaFamilia(c.familyId);
  const gravado = Number(c.values?.[chaveComp]) / 1000;
  const total = Number.isFinite(gravado) && gravado > 0 ? gravado : comprimentoDoSegmento(ext.a, ext.b);
  const tr = comprimentoDoSegmento(ext.a, ext.b) || 1;
  ext = { ...ext, b: [ext.a[0] + ((ext.b[0] - ext.a[0]) / tr) * total, ext.a[1] + ((ext.b[1] - ext.a[1]) / tr) * total, ext.a[2] + ((ext.b[2] - ext.a[2]) / tr) * total] };
  if (recuo > 0 && recuo >= total - 1e-4) {
    avisos.push('Trecho curto demais para a bolsa da conexão: ele não foi encurtado.');
    return;
  }
  const max = projeto.componentFamilies?.[c.familyId]?.parametros.find((q) => q.id === chaveComp)?.max;
  if (recuo < 0 && max !== undefined && (total - recuo) * 1000 > max + 1e-6) {
    avisos.push('Trecho no comprimento máximo da família: ele não foi alongado até o fundo da bolsa da conexão.');
    return;
  }
  const k = recuo / total;
  const de = ponta === 'a' ? ext.a : ext.b;
  const para = ponta === 'a' ? ext.b : ext.a;
  const novo: PontoSegmento = [de[0] + (para[0] - de[0]) * k, de[1] + (para[1] - de[1]) * k, de[2] + (para[2] - de[2]) * k];
  const a = ponta === 'a' ? novo : ext.a;
  const b = ponta === 'a' ? ext.b : novo;
  const t = trechoDeTubo(a, b, { id: c.familyId }, ext.dn, { id, levelId: c.levelId, giroAtual: c.inclinacao?.[1] });
  if (!t) return;
  env.exec({ type: 'updateComponent', id, patch: { x: t.x, y: t.y, z: t.z, rotation: t.rotation, inclinacao: t.inclinacao, values: { ...c.values, [chaveComp]: (total - recuo) * 1000 } } });
}

/**
 * Grava no projeto (dentro da transação do trecho) a família de tubo vinda da biblioteca MEP e, só então, as famílias de conexão do
 * domínio. Projeto que já tem o tubo (inclusive fixtures) não ganha conexões novas por trás.
 */
export function garantirFamilias(env: ToolEnv, ctx: ContextoTraco, regras: RegrasConexao | null, derivando = false): void {
  // Derivação (ficha F5) pede o tê, a junção e a redução mesmo num projeto cujo tubo já existe sem elas (tubo da paleta). E um
  // projeto antigo/minimal pode ter a família do tubo sem as peças de conexão: conferir todas (antes o tubo presente fazia a
  // função sair cedo e o traçado ligava trechos de 90° direto, sem curva/joelho — união sem conexão).
  // Fora do eletroduto, projeto que já tem o tubo (inclusive fixtures) mantém o traçado de sempre: as peças só entram junto com a
  // família do tubo. O eletroduto é o caso da ficha e-rotas: mesmo com a família no projeto (paleta/teste), a união de 90° precisa
  // da curva/joelho no projeto, senão os trechos ligariam direto sem conexão.
  const eletrico = ctx.familia.categoria === 'eletroduto';
  // Tipo real da biblioteca: as peças de conexão entram mesmo quando o tubo já está no projeto (fixtures/projetos antigos);
  // só a família sem tipo próprio (fixture `tubo-padrao`) mantém o traçado de sempre.
  const daBiblioteca = familiaDaBiblioteca(ctx.familia.id) !== undefined;
  if (!eletrico && !derivando && !daBiblioteca && env.project().componentFamilies?.[ctx.familia.id] !== undefined) return;
  // A família do TUBO do tipo (`regras.tubo`) não entra por aqui: quem desenha já traz a dele (`ctx.familia.id`) e acrescentar
  // outro tubo ao projeto mudaria a família padrão de quem desenha sem escolher uma (o teste com tubo de fixture, por exemplo).
  const pecas = regras ? [...Object.entries(regras).filter(([chave]) => chave !== 'tubo').map(([, id]) => id), ...familiasDeReducaoEspeciais(regras.tubo)] : [];
  const ids = new Set<string>([ctx.familia.id, ...pecas, ...(regras ? curvasVerticaisDe([regras.curva90, regras.curva45]) : [])]);
  for (const id of ids) {
    if (env.project().componentFamilies?.[id] !== undefined) continue;
    const f = familiaDaBiblioteca(id);
    if (f) env.exec({ type: 'upsertFamily', family: structuredClone(f) });
  }
}

/** Acerta o giro dos trechos em pé de calha, leito e duto retangular ligados aos de planta (inclusive os que já existiam). */
export function acertarRolagem(env: ToolEnv): void {
  const projeto = env.project();
  for (const [id, giro] of rolagensDeSecao(Object.values(projeto.elements)).giros) {
    const c = projeto.elements[id];
    if (isComponent(c)) env.exec({ type: 'updateComponent', id, patch: { inclinacao: [c.inclinacao?.[0] ?? 0, giro] } });
  }
}
