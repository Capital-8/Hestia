import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, ProjectStore, type Component, type Id, type Project } from '@hestia/model';
import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { planejarLigacao } from './ligarRota.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { meioDeTubo } from './tuboMeio.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * MATRIZ de portas elétricas (ficha e-rotas 029): para cada elemento (caixa 4×2, 4×4, octogonal, tomada, interruptor,
 * luminária com caixa e quadro) e cada porta de eletroduto (cima, baixo, esquerda, direita, fundo), liga com as três
 * formas do programa — Ligar, Ligar ao quadro e Eletroduto à mão — até o quadro (entradas de cima e de baixo), outra
 * caixa na mesma parede (lado a lado, acima, abaixo), caixa na parede perpendicular, caixa no forro e um trecho
 * existente (união na ponta e no meio). Em cada caso confere: rota encontrada, pontas do trajeto fechadas, cada
 * conexão com as duas bocas coincidindo com a direção do trecho que chega, e nenhuma união sem conexão.
 *
 * As posições são de espaço livre (sem parede) para a matriz medir o ROTEAMENTO e as peças, não a hospedagem: a
 * orientação da porta e a cota são as mesmas de uma caixa embutida. Os casos de parede perpendicular e forro usam a
 * mesma geometria (y e z), e o quadro é sempre o de distribuição com 12 entradas (topo e base).
 */

const CAIXA_4X2 = 'fam_caixa_4x2';
const CAIXA_4X4 = 'fam_caixa_4x4';
const OCTOGONAL = 'fam_caixa_octogonal';
const TOMADA = 'fam_tomada_2p_t';
const INTERRUPTOR = 'fam_interruptor_simples';
const LUMINARIA = 'fam_luminaria_arandela';
const QUADRO = 'fam_quadro_distribuicao_eletrico';
const FAMILIA_REDUCAO = 'fam_eletroduto_reducao';

type Ctx = ReturnType<typeof makeEnv>;

interface Elemento {
  nome: string;
  familyId: string;
  /** Portas de eletroduto por sentido, como no cadastro da família. */
  portas: ReadonlyArray<{ id: string; lado: 'cima' | 'baixo' | 'esquerda' | 'direita' | 'fundo' }>;
}

const CAIXA_PORTAS = [
  { id: 'a', lado: 'esquerda' },
  { id: 'b', lado: 'direita' },
  { id: 'c', lado: 'cima' },
  { id: 'd', lado: 'baixo' },
  { id: 'e', lado: 'fundo' },
] as const;

const DISPOSITIVO_PORTAS = [
  { id: 'eletroduto_esq', lado: 'esquerda' },
  { id: 'eletroduto_dir', lado: 'direita' },
  { id: 'eletroduto_topo', lado: 'cima' },
  { id: 'eletroduto_base', lado: 'baixo' },
  { id: 'eletroduto', lado: 'fundo' },
] as const;

const ELEMENTOS: readonly Elemento[] = [
  { nome: 'caixa 4×2', familyId: CAIXA_4X2, portas: CAIXA_PORTAS },
  { nome: 'caixa 4×4', familyId: CAIXA_4X4, portas: CAIXA_PORTAS },
  { nome: 'caixa octogonal', familyId: OCTOGONAL, portas: CAIXA_PORTAS },
  { nome: 'tomada', familyId: TOMADA, portas: DISPOSITIVO_PORTAS },
  { nome: 'interruptor', familyId: INTERRUPTOR, portas: DISPOSITIVO_PORTAS },
  { nome: 'luminária com caixa', familyId: LUMINARIA, portas: DISPOSITIVO_PORTAS },
  { nome: 'quadro', familyId: QUADRO, portas: Array.from({ length: 12 }, (_, i) => ({ id: 'abcdefghijkl'[i]!, lado: (i < 6 ? 'cima' : 'baixo') as 'cima' | 'baixo' })) },
];

const QUADRO_TOPO = ['a', 'b', 'e', 'f', 'g', 'h'];
const QUADRO_BASE = ['c', 'd', 'i', 'j', 'k', 'l'];

const CODIGOS_CRITICOS = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida', 'curvatura_fechada']);
const FAMILIA_CONEXAO = /(curva|luva|joelho|reducao|juncao|_te_)/;

function garantirFamilias(ctx: Ctx, ids: readonly string[]): void {
  // Um projeto elétrico real tem a peça de redução do domínio: sem ela o snap do eletroduto não aceita porta de outra bitola
  // (a caixa 4×2/4×4 e o quadro têm entrada DN 25 e o eletroduto da matriz é DN 20).
  for (const id of [...ids, FAMILIA_REDUCAO]) {
    if (ctx.store.project.componentFamilies?.[id]) continue;
    const fam = familiaDaBiblioteca(id);
    if (fam) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  }
}

let contador = 0;
function colocar(ctx: Ctx, familyId: string, x: number, y: number, z: number, rot = 0): Id {
  garantirFamilias(ctx, [familyId]);
  const fam = familiaDaBiblioteca(familyId)!;
  const id = `m_${++contador}`;
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId,
      typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null,
      levelId: 'lv_0', x, y, z, rotation: rot, mirrored: false, values: { hInst: 0 }, mark: id,
    } as unknown as Component,
  });
  return id;
}

function porta(ctx: Ctx, compId: Id, ligacaoId: string): LigacaoAberta {
  const achada = ligacoesAbertas(ctx.store.project).find((l) => l.componentId === compId && l.lig.id === ligacaoId);
  if (!achada) throw new Error(`porta ausente: ${compId}.${ligacaoId}`);
  return achada;
}

const errosCriticos = (p: Project): string[] => diagnosticarRede(p).filter((d) => CODIGOS_CRITICOS.has(d.codigo)).map((d) => `${d.codigo}:${d.motivo ?? ''}`);

/** Nenhuma das duas portas usadas pela ligação pode continuar aberta. */
function pontasFechadas(p: Project, usadas: ReadonlyArray<{ componentId: Id; ligacaoId: string }>): string[] {
  const abertas = ligacoesAbertas(p);
  return usadas
    .filter((u) => abertas.some((a) => a.componentId === u.componentId && a.lig.id === u.ligacaoId))
    .map((u) => `ponta aberta: ${u.componentId}.${u.ligacaoId}`);
}

const dot = (u: readonly number[], v: readonly number[]): number => (u[0] ?? 0) * (v[0] ?? 0) + (u[1] ?? 0) * (v[1] ?? 0) + (u[2] ?? 0) * (v[2] ?? 0);

/**
 * Cada boca de conexão (joelho, luva, tê…) tem de estar ligada e apontar para o trecho que chega: direção praticamente
 * oposta à saída do trecho (dot ≈ 1) e eixo do tubo passando pela boca (desvio lateral ≈ 0). Também recusa conexão solta.
 */
function conexoesConferidas(p: Project): string[] {
  const erros: string[] = [];
  for (const c of Object.values(p.elements).filter(isComponent)) {
    const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
    if (!fam || !FAMILIA_CONEXAO.test(fam.id) || extremosDoTubo(p, c) !== null) continue;
    const res = resolverComponente(p, c);
    for (const l of res.ligacoes ?? []) {
      const alvo = c.ligacoes?.[l.id];
      if (!alvo) {
        erros.push(`${c.id} (${fam.id}) porta ${l.id} sem ligação`);
        continue;
      }
      const lm = ligacaoNoMundo(l, c);
      const outro = p.elements[alvo.componenteId];
      if (!isComponent(outro)) continue;
      const ext = extremosDoTubo(p, outro);
      if (!ext) continue;
      const fim = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
      const outra = alvo.ligacaoId === ext.idA ? ext.b : ext.a;
      const u = [outra[0] - fim[0], outra[1] - fim[1], outra[2] - fim[2]];
      const n = Math.hypot(u[0]!, u[1]!, u[2]!) || 1;
      const un = [u[0]! / n, u[1]! / n, u[2]! / n];
      const v = [lm.posicaoMundo[0] - fim[0], lm.posicaoMundo[1] - fim[1], lm.posicaoMundo[2] - fim[2]];
      const aoLongo = dot(v, un);
      const lateral = Math.hypot(v[0]! - aoLongo * un[0]!, v[1]! - aoLongo * un[1]!, v[2]! - aoLongo * un[2]!);
      const direcao = dot(lm.direcaoMundo, un);
      if (direcao < 0.98 || lateral > 1e-4 || aoLongo < -0.25 || aoLongo > 0.25) {
        erros.push(`${c.id} (${fam.id}) porta ${l.id}: direção ${direcao.toFixed(3)}, desvio ${lateral.toFixed(4)} m, avanço ${aoLongo.toFixed(3)} m`);
      }
    }
  }
  return erros;
}

function conferir(ctx: Ctx, usadas: ReadonlyArray<{ componentId: Id; ligacaoId: string }>): void {
  expect(errosCriticos(ctx.store.project), 'rede com erro crítico').toEqual([]);
  expect(pontasFechadas(ctx.store.project, usadas), 'ponta da ligação aberta').toEqual([]);
  expect(conexoesConferidas(ctx.store.project), 'conexão sem boca coincidente').toEqual([]);
}

/** Primeira porta de destino, entre as permitidas, que produz uma rota viável para a origem. */
function destinoViavel(p: Project, origem: LigacaoAberta, destinos: readonly LigacaoAberta[]): { alvo: LigacaoAberta; alt: ReturnType<typeof planejarLigacao>[number] } | null {
  for (const alvo of destinos) {
    const alt = planejarLigacao(p, origem, { tipo: 'porta', alvo })[0];
    if (alt && alt.bloqueado === undefined) return { alvo, alt };
  }
  return null;
}

const caixasPorPorta = (ctx: Ctx, comp: Id, ids: readonly string[]): LigacaoAberta[] => {
  const abertas = ligacoesAbertas(ctx.store.project);
  return ids.flatMap((id) => abertas.filter((l) => l.componentId === comp && l.lig.id === id));
};

function cenaElemento(el: Elemento): { ctx: Ctx; comp: Id } {
  const ctx = makeEnv();
  garantirFamilias(ctx, [el.familyId, FAMILIA_ELETRODUTO]);
  const comp = colocar(ctx, el.familyId, 0, 0, 0.6);
  return { ctx, comp };
}

function quadroEm(ctx: Ctx, x: number, y: number, z: number): Id {
  garantirFamilias(ctx, [QUADRO, FAMILIA_ELETRODUTO]);
  return colocar(ctx, QUADRO, x, y, z);
}

function caixaEm(ctx: Ctx, x: number, y: number, z: number, familyId = CAIXA_4X4): Id {
  garantirFamilias(ctx, [familyId, FAMILIA_ELETRODUTO]);
  return colocar(ctx, familyId, x, y, z);
}

/** Ligar: rota automática + gravação, uma vez por porta do elemento. */
function ligar(ctx: Ctx, origem: LigacaoAberta, destinos: readonly LigacaoAberta[]): void {
  const achado = destinoViavel(ctx.store.project, origem, destinos);
  expect(achado, 'sem rota viável (Ligar)').not.toBeNull();
  const res = aplicarPlanoTrecho(ctx.env, achado!.alt, 'matriz Ligar', { ensaiar: false });
  expect(res.ok, `apply Ligar: ${res.ok ? '' : res.motivo}`).toBe(true);
  conferir(ctx, [
    { componentId: origem.componentId, ligacaoId: origem.lig.id },
    { componentId: achado!.alvo.componentId, ligacaoId: achado!.alvo.lig.id },
  ]);
}

/** Ligar ao quadro: o plano de uma rota explícita (a mesma que o "Ligar circuitos ao quadro" grava) para cada porta. */
function ligarAoQuadro(ctx: Ctx, origem: LigacaoAberta, destinos: readonly LigacaoAberta[], qd: Id): void {
  let escolhido: LigacaoAberta | null = null;
  let recusa: string | null = null;
  for (const alvo of destinos) {
    const rascunho = makeEnv(new ProjectStore(ctx.store.project));
    const plano = {
      circuitoId: 'C1', quadroId: qd,
      rotas: [{ circuitoId: 'C1', de: { componentId: origem.componentId, ligacaoId: origem.lig.id, xyz: origem.lig.posicaoMundo, direcao: origem.lig.direcaoMundo }, para: { componentId: alvo.componentId, ligacaoId: alvo.lig.id, xyz: alvo.lig.posicaoMundo, direcao: alvo.lig.direcaoMundo }, distanciaM: 0 }],
      jaLigados: [], semLigacao: [], dn: 20, cotaM: 2.75,
    };
    const res = gravarLigacoes(rascunho.store, 'lv_0', [plano]);
    if (res.recusados.length === 0 && res.gravados > 0) { escolhido = alvo; break; }
    recusa ??= res.recusados[0]?.motivo ?? 'nada gravado';
  }
  expect(escolhido, `sem rota viável (Ligar ao quadro): ${recusa ?? ''}`).not.toBeNull();
  // Repete a gravação no projeto real (o rascunho foi só a escolha da porta).
  const plano = {
    circuitoId: 'C1', quadroId: qd,
    rotas: [{ circuitoId: 'C1', de: { componentId: origem.componentId, ligacaoId: origem.lig.id, xyz: origem.lig.posicaoMundo, direcao: origem.lig.direcaoMundo }, para: { componentId: escolhido!.componentId, ligacaoId: escolhido!.lig.id, xyz: escolhido!.lig.posicaoMundo, direcao: escolhido!.lig.direcaoMundo }, distanciaM: 0 }],
    jaLigados: [], semLigacao: [], dn: 20, cotaM: 2.75,
  };
  const res = gravarLigacoes(ctx.store, 'lv_0', [plano]);
  expect(res.recusados, 'Ligar ao quadro recusou').toEqual([]);
  expect(res.gravados).toBeGreaterThan(0);
  conferir(ctx, [
    { componentId: origem.componentId, ligacaoId: origem.lig.id },
    { componentId: escolhido!.componentId, ligacaoId: escolhido!.lig.id },
  ]);
}

/** Eletroduto à mão: dois cliques nas portas (como o usuário). */
function eletrodutoAMao(ctx: Ctx, origem: LigacaoAberta, destinos: readonly LigacaoAberta[]): void {
  let err: string | null = null;
  for (const alvo of destinos) {
    const rascunho = makeEnv(new ProjectStore(ctx.store.project));
    const antes = Object.keys(rascunho.store.project.elements).length;
    opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
    opcoesEletroduto.dn = 20;
    opcoesEletroduto.z = origem.lig.posicaoMundo[2];
    opcoesEletroduto.embutido = false;
    opcoesEletroduto.declividade = 0;
    const t = tool('eletroduto', rascunho.env);
    clickAt(t, origem.lig.posicaoMundo[0], origem.lig.posicaoMundo[1]);
    // Entradas de topo e de base do mesmo elemento coincidem em planta: o painel de altura escolhe qual o clique pega, como o usuário.
    opcoesEletroduto.z = alvo.lig.posicaoMundo[2];
    clickAt(t, alvo.lig.posicaoMundo[0], alvo.lig.posicaoMundo[1]);
    t.cancel();
    const novos = Object.keys(rascunho.store.project.elements).length > antes;
    const abertaOrigem = ligacoesAbertas(rascunho.store.project).some((l) => l.componentId === origem.componentId && l.lig.id === origem.lig.id);
    const abertaAlvo = ligacoesAbertas(rascunho.store.project).some((l) => l.componentId === alvo.componentId && l.lig.id === alvo.lig.id);
    if (!novos || abertaOrigem || abertaAlvo) { err ??= `não ligou ${origem.lig.id}→${alvo.lig.id}`; continue; }
    err = null;
    // Grava o mesmo traçado no projeto real.
    const t2 = tool('eletroduto', ctx.env);
    opcoesEletroduto.z = origem.lig.posicaoMundo[2];
    clickAt(t2, origem.lig.posicaoMundo[0], origem.lig.posicaoMundo[1]);
    opcoesEletroduto.z = alvo.lig.posicaoMundo[2];
    clickAt(t2, alvo.lig.posicaoMundo[0], alvo.lig.posicaoMundo[1]);
    t2.cancel();
    conferir(ctx, [
      { componentId: origem.componentId, ligacaoId: origem.lig.id },
      { componentId: alvo.componentId, ligacaoId: alvo.lig.id },
    ]);
    return;
  }
  throw new Error(`Eletroduto à mão sem rota viável: ${err ?? ''}`);
}

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.modoCota = 'subir_primeiro';
  opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
  opcoesEletroduto.embutido = false;
});

describe('matriz de portas elétricas: Ligar e Eletroduto à mão até o quadro', () => {
  for (const el of ELEMENTOS.filter((e) => e.familyId !== QUADRO)) {
    for (const p of el.portas) {
      for (const grupo of ['topo', 'base'] as const) {
        const ids = grupo === 'topo' ? QUADRO_TOPO : QUADRO_BASE;
        it(`${el.nome}, porta ${p.lado} (${p.id}) → quadro ${grupo}: Ligar`, () => {
          const { ctx, comp } = cenaElemento(el);
          const qd = quadroEm(ctx, 2.4, 0, 0.6);
          ligar(ctx, porta(ctx, comp, p.id), caixasPorPorta(ctx, qd, ids));
        });
        it(`${el.nome}, porta ${p.lado} (${p.id}) → quadro ${grupo}: Ligar ao quadro`, () => {
          const { ctx, comp } = cenaElemento(el);
          const qd = quadroEm(ctx, 2.4, 0, 0.6);
          ligarAoQuadro(ctx, porta(ctx, comp, p.id), caixasPorPorta(ctx, qd, ids), qd);
        });
        it(`${el.nome}, porta ${p.lado} (${p.id}) → quadro ${grupo}: Eletroduto à mão`, () => {
          const { ctx, comp } = cenaElemento(el);
          const qd = quadroEm(ctx, 2.4, 0, 0.6);
          eletrodutoAMao(ctx, porta(ctx, comp, p.id), caixasPorPorta(ctx, qd, ids));
        });
      }
    }
  }
});

describe('matriz de portas elétricas: caixas em volta (mesma parede, perpendicular e forro)', () => {
  for (const el of ELEMENTOS.filter((e) => e.familyId !== QUADRO)) {
    for (const p of el.portas) {
      const destinos = [
        { nome: 'lado a lado', x: 1.4, y: 0, z: 0.6, portas: ['a', 'b', 'c', 'd', 'e'] },
        { nome: 'acima', x: 0, y: 0, z: 1.6, portas: ['c', 'd', 'a', 'b', 'e'] },
        { nome: 'abaixo', x: 0, y: 0, z: 0.0, portas: ['d', 'c', 'a', 'b', 'e'] },
        { nome: 'parede perpendicular', x: 0, y: 1.4, z: 0.6, portas: ['a', 'b', 'c', 'd', 'e'] },
        { nome: 'forro', x: 0, y: 0, z: 2.4, portas: ['c', 'd', 'a', 'b', 'e'] },
      ] as const;
      for (const d of destinos) {
        it(`${el.nome}, porta ${p.lado} (${p.id}) → ${d.nome}: Ligar`, () => {
          const { ctx, comp } = cenaElemento(el);
          const cx = caixaEm(ctx, d.x, d.y, d.z);
          ligar(ctx, porta(ctx, comp, p.id), caixasPorPorta(ctx, cx, d.portas));
        });
        it(`${el.nome}, porta ${p.lado} (${p.id}) → ${d.nome}: Eletroduto à mão`, () => {
          const { ctx, comp } = cenaElemento(el);
          const cx = caixaEm(ctx, d.x, d.y, d.z);
          eletrodutoAMao(ctx, porta(ctx, comp, p.id), caixasPorPorta(ctx, cx, d.portas));
        });
      }
    }
  }
});

describe('matriz de portas do quadro', () => {
  for (const p of ELEMENTOS.find((e) => e.familyId === QUADRO)!.portas) {
    it(`quadro, porta ${p.lado} (${p.id}) → caixa ao lado: Ligar`, () => {
      const ctx = makeEnv();
      const qd = quadroEm(ctx, 0, 0, 0.6);
      const cx = caixaEm(ctx, 1.6, 0, 0.6);
      ligar(ctx, porta(ctx, qd, p.id), caixasPorPorta(ctx, cx, ['a', 'b', 'c', 'd', 'e']));
    });
    it(`quadro, porta ${p.lado} (${p.id}) → caixa ao lado: Eletroduto à mão`, () => {
      const ctx = makeEnv();
      const qd = quadroEm(ctx, 0, 0, 0.6);
      const cx = caixaEm(ctx, 1.6, 0, 0.6);
      eletrodutoAMao(ctx, porta(ctx, qd, p.id), caixasPorPorta(ctx, cx, ['a', 'b', 'c', 'd', 'e']));
    });
  }
});

describe('matriz de portas elétricas: união a trecho existente', () => {
  /** Trecho reto ao lado do elemento, na cota das portas. */
  function trecho(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, z: number): Id {
    garantirFamilias(ctx, [FAMILIA_ELETRODUTO]);
    const antes = new Set(Object.keys(ctx.store.project.elements));
    opcoesEletroduto.z = z;
    opcoesEletroduto.embutido = false;
    const t = tool('eletroduto', ctx.env);
    clickAt(t, x0, y0);
    clickAt(t, x1, y1);
    t.cancel();
    const novo = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => !antes.has(c.id) && extremosDoTubo(ctx.store.project, c) !== null);
    if (!novo) throw new Error('trecho não criado');
    return novo.id;
  }

  for (const el of ELEMENTOS.filter((e) => e.familyId !== QUADRO)) {
    for (const p of el.portas) {
      it(`${el.nome}, porta ${p.lado} (${p.id}) → ponta de trecho existente: Ligar`, () => {
        const { ctx, comp } = cenaElemento(el);
        opcoesEletroduto.z = 0.6;
        const idTrecho = trecho(ctx, 1.6, 0, 2.6, 0, 0.6);
        const ext = extremosDoTubo(ctx.store.project, ctx.store.project.elements[idTrecho] as Component)!;
        const abertas = ligacoesAbertas(ctx.store.project);
        const ponta = [ext.idA, ext.idB].map((lid) => abertas.find((l) => l.componentId === idTrecho && l.lig.id === lid)).find((l): l is LigacaoAberta => l !== undefined);
        expect(ponta, 'ponta do trecho já ocupada').toBeDefined();
        ligar(ctx, porta(ctx, comp, p.id), [ponta!]);
      });
      it(`${el.nome}, porta ${p.lado} (${p.id}) → ponta de trecho existente: Eletroduto à mão`, () => {
        const { ctx, comp } = cenaElemento(el);
        opcoesEletroduto.z = 0.6;
        const idTrecho = trecho(ctx, 1.6, 0, 2.6, 0, 0.6);
        const ext = extremosDoTubo(ctx.store.project, ctx.store.project.elements[idTrecho] as Component)!;
        const abertas = ligacoesAbertas(ctx.store.project);
        const ponta = [ext.idA, ext.idB].map((lid) => abertas.find((l) => l.componentId === idTrecho && l.lig.id === lid)).find((l): l is LigacaoAberta => l !== undefined);
        expect(ponta).toBeDefined();
        eletrodutoAMao(ctx, porta(ctx, comp, p.id), [ponta!]);
      });
    }
  }

  it('no meio de um trecho o eletroduto rígido não inventa tê: oferece a caixa de passagem e, aceita, a rede fecha', () => {
    const ctx = makeEnv();
    const comp = colocar(ctx, CAIXA_4X4, 0, 0, 0.6);
    opcoesEletroduto.z = 0.6;
    const t1 = tool('eletroduto', ctx.env);
    clickAt(t1, 1.2, 0);
    clickAt(t1, 2.8, 0);
    t1.cancel();
    const abertas = ligacoesAbertas(ctx.store.project);
    const orig = abertas.find((l) => l.componentId === comp && l.lig.id === 'b')!;
    const meio = meioDeTubo(ctx.store.project, FAMILIA_ELETRODUTO, { x: 2, y: 0 }, 0.6, 0.2, 0.2, 1)!;
    const alts = planejarLigacao(ctx.store.project, orig, { tipo: 'meio', meio });
    expect(alts[0]!.bloqueado).toMatch(/tê|deriva/i);
    // A ferramenta Ligar oferece a caixa de passagem no ponto (tecla C).
    const tl = tool('ligar', ctx.env);
    clickAt(tl, orig.lig.posicaoMundo[0], orig.lig.posicaoMundo[1]);
    clickAt(tl, 2, 0);
    tl.key?.('c');
    tl.cancel();
    const caixas = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => c.familyId === 'fam_caixa_passagem');
    expect(caixas.length).toBe(1);
    expect(errosCriticos(ctx.store.project)).toEqual([]);
  });
});
