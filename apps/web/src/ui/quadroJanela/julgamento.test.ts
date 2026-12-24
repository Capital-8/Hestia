import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  conferirQuadro,
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  numeracaoDosCircuitos,
  pecasNoTrilho,
  pentesDasLigacoes,
  pontosAlimentados,
  pontosDeConexaoDoQuadro,
  barramentosDoQuadro,
  secaoMaximaDoBorne,
  validarMontagemQuadro,
  vistaFrontalDaFiacao,
  CORES_PADRAO_FIO_QUADRO,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type LigacaoInternaQuadro,
  dimensoesBasicasDoQuadro,
  infoDoBarramento,
  barramentosPadraoNovosDoQuadro,
  trilhosDistribuidosDoQuadro,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { editor } from '../../editor/controller.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { arrumarTrilhos, colocarCircuito, colocarPeca, dimensionamentoDoQuadro, gravarChegada, ligarFaltantes, removerPeca } from './acoes.ts';
import { corDoFio } from './cores.ts';
import { svgDoDiagrama } from './documentos.ts';
import { ModuloDesenho } from './EsquemaPecas.tsx';
import { montarEsquema } from './esquema.ts';

/*
 * O que um eletricista reprovaria ao montar: vários fios num borne, pente que não existe, neutro na barra do diferencial,
 * protetor contra surto diferente no desenho e na fiação, disjuntor sem número. Cada caso com uma, duas e três fases.
 */

type Fases = 1 | 2 | 3;
const CASOS: Array<[Fases, 24 | 54, number]> = [[1, 24, 12], [2, 24, 12], [3, 24, 10], [1, 54, 40], [2, 54, 40], [3, 54, 34]];
const NOMES = ['Sala', 'Quarto', 'Suíte', 'Cozinha', 'Lavanderia', 'Garagem', 'Varanda', 'Escritório', 'Área externa', 'Corredor'];

function circuitosDe(fases: Fases, n: number): Record<string, CircuitoEletrico> {
  const faseNeutro = fases === 1 ? 220 : 127;
  const out: Record<string, CircuitoEletrico> = {};
  for (let i = 1; i <= n; i += 1) {
    const iluminacao = i % 3 === 0;
    const doisPolos = fases > 1 && i % 9 === 0;
    out[`c${i}`] = {
      id: `c${i}`, nome: `${iluminacao ? 'Iluminação' : 'Tomadas'} ${NOMES[i % NOMES.length]} ${i}`, quadroId: 'qd', cor: '#1c7ed6',
      tipo: iluminacao ? 'iluminacao' : doisPolos ? 'tomadas_uso_especifico' : 'tomadas_uso_geral',
      tensao: doisPolos ? 220 : faseNeutro, pontos: [{ componenteId: `p${i}`, potenciaVA: doisPolos ? 3500 : 700 + (i % 5) * 100 }],
    };
  }
  return out;
}

function carregar(modulosDIN: number, circuitos: Record<string, CircuitoEletrico>): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  };
  p.circuitosEletricos = circuitos;
  editor.load(p, 'julgamento.hestia.json');
  const r = aplicarValorDeParametro(editor.store, ['qd'], 'modulosDIN', modulosDIN);
  if (!r.ok) throw new Error(r.erro);
}

const quadro = (): Component => editor.store.project.elements.qd as Component;
const pontosDoQuadro = () => new Map(pontosDeConexaoDoQuadro(editor.store.project, quadro()).map((x) => [x.id, x]));
const conferir = () => conferirQuadro(editor.store.project, quadro(), dimensionamentoDoQuadro(editor.store.project));
const erros = () => conferir().filter((x) => x.severidade === 'erro').map((x) => `${x.codigo} ${x.pontoId ?? x.moduloId ?? ''}`);

function ok(r: { ok: boolean; erro?: string }): void {
  expect(r.erro).toBeUndefined();
}

function chegada(fases: Fases, lado: 'cima' | 'baixo' = 'cima'): void {
  ok(gravarChegada(editor.store, 'qd', { lado, fases, tensaoFaseNeutro: fases === 1 ? 220 : 127, secaoFaseMm2: 25, secaoNeutroMm2: 25, secaoTerraMm2: 16 }));
}

/** Monta como a janela: chegada, geral, DPS, DR, um disjuntor por circuito e "ligar o que falta". */
function montar(fases: Fases, modulosDIN: number, n: number, lado: 'cima' | 'baixo' = 'cima'): void {
  carregar(modulosDIN, circuitosDe(fases, n));
  chegada(fases, lado);
  for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(editor.store, 'qd', peca));
  for (let i = 1; i <= n; i += 1) ok(colocarCircuito(editor.store, 'qd', `c${i}`));
  ok(ligarFaltantes(editor.store, 'qd'));
}

/** Condutores que se apertam de fato em cada borne: os fios, mais um dente de pente. */
function apertos(): Map<string, { fios: number; dente: boolean }> {
  const out = new Map<string, { fios: number; dente: boolean }>();
  for (const l of quadro().ligacoesQuadro ?? []) {
    for (const id of [l.origem, l.destino]) {
      const atual = out.get(id) ?? { fios: 0, dente: false };
      if (l.pente) atual.dente = true;
      else atual.fios += 1;
      out.set(id, atual);
    }
  }
  return out;
}

/** Borne de peça com dois fios cuja soma de seções passa do que ele recebe, e fio mais grosso que o borne. */
function apertosGrossosDemais(): string[] {
  const c = quadro();
  const pontos = pontosDoQuadro();
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m]));
  const limite = (id: string): number => secaoMaximaDoBorne(pontos.get(id)!, modulos.get(pontos.get(id)!.moduloId ?? ''));
  const soma = new Map<string, number>();
  const out: string[] = [];
  for (const l of c.ligacoesQuadro ?? []) {
    if (l.pente) continue;
    for (const id of [l.origem, l.destino]) {
      if (l.secaoMm2 > limite(id)) out.push(`${id}: fio de ${l.secaoMm2}`);
      if (pontos.get(id)!.categoria.startsWith('modulo_')) soma.set(id, (soma.get(id) ?? 0) + l.secaoMm2);
    }
  }
  return [...out, ...[...soma].flatMap(([id, s]) => (s > limite(id) ? [`${id}: soma ${s}`] : []))];
}

function bornesComFiosDemais(): string[] {
  const pontos = pontosDoQuadro();
  return [...apertos()].flatMap(([id, a]) => {
    const pt = pontos.get(id)!;
    if (pt.categoria !== 'modulo_entrada' && pt.categoria !== 'modulo_saida') {
      return a.fios > (pt.categoria === 'barramento_entrada' ? 2 : 1) ? [`${id}: ${a.fios}`] : [];
    }
    return a.fios + (a.dente ? 1 : 0) > 2 ? [`${id}: ${a.fios}${a.dente ? ' + pente' : ''}`] : [];
  });
}

/** Cada pente está sobre vizinhos do mesmo trilho, e a fase de cada dente é a da posição. */
/** Bornes de fase de peça com mais de um fio (o dente do pente é barra, não fio). */
function bornesDeFaseComDoisFios(): string[] {
  const usos = new Map<string, number>();
  for (const l of quadro().ligacoesQuadro ?? []) if (!l.pente && l.tipo === 'fase') for (const id of [l.origem, l.destino]) if (id.startsWith('borne_')) usos.set(id, (usos.get(id) ?? 0) + 1);
  return [...usos].filter(([, n]) => n > 1).map(([id]) => id);
}

function fasesForaDoPente(fases: Fases): string[] {
  const c = quadro();
  const pontos = pontosDoQuadro();
  const noTrilho = pecasNoTrilho(editor.store.project, c);
  return pentesDasLigacoes(c.ligacoesQuadro ?? [], pontos).flatMap((pente) => {
    const dentes = noTrilho.filter((x) => pente.modulos.includes(x.m.id));
    const inicio = dentes[0]!;
    const fim = Math.max(...dentes.map((x) => x.slot + x.polos));
    const sob = noTrilho.filter((x) => x.trilho === inicio.trilho && x.slot >= inicio.slot && x.slot < fim);
    const base = 'RST'.indexOf(inicio.m.fase ?? 'R');
    const fora = sob.filter((x) => 'RST'.indexOf(x.m.fase ?? 'R') !== (base + x.slot - inicio.slot) % fases).map((x) => `${pente.id}: ${x.m.id} ${x.m.fase}`);
    return [...fora, ...dentes.filter((x) => x.trilho !== inicio.trilho).map((x) => `${pente.id}: trilho ${x.m.id}`)];
  });
}

/** Neutro de cada circuito: na barra do diferencial quem está depois dele, na barra geral quem não está. */
function neutrosForaDaBarra(): string[] {
  const c = quadro();
  const pontos = pontosDoQuadro();
  const barras = new Map(barramentosDoQuadro(c).map((b) => [b.id, b]));
  const dr = c.modulos!.find((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P');
  return (c.ligacoesQuadro ?? []).flatMap((l) => {
    const borne = [l.origem, l.destino].map((id) => pontos.get(id)!).find((x) => x.id.startsWith('borne_neutro_') && !x.id.startsWith('borne_neutro_saida_'));
    const barra = [l.origem, l.destino].map((id) => pontos.get(id)!.barramentoId).find(Boolean);
    const m = c.modulos!.find((q) => q.id === borne?.moduloId);
    if (!m?.circuitoId || !barra || m.tipo.startsWith('DR')) return [];
    const protegido = dr?.circuitosIds?.includes(m.circuitoId) ?? false;
    return barras.get(barra)!.origemDrId === (protegido ? dr!.id : undefined) ? [] : [`${m.circuitoId} na barra ${barra}`];
  });
}

describe.each(CASOS)('quadro de %i fase(s), %i posições', (fases, modulosDIN, n) => {
  it('o protetor nasce com o polo de neutro, ligado na barra geral, e as barras seguem a ordem dos circuitos', () => {
    montar(fases, modulosDIN, n);
    const c = quadro();
    const pontos = pontosDoQuadro();
    const dps = c.modulos!.find((m) => m.tipo === 'DPS')!;
    expect(dps.poloNeutro).toBe(true);
    expect(dps.polos).toBe(fases + 1);
    const barraDoDps = c.ligacoesQuadro!.flatMap((l) => {
      const [a, b] = [pontos.get(l.origem)!, pontos.get(l.destino)!];
      const par = a.moduloId === dps.id && a.funcao === 'neutro' ? b : b.moduloId === dps.id && b.funcao === 'neutro' ? a : undefined;
      return par?.barramentoId ? [barramentosDoQuadro(c).find((x) => x.id === par.barramentoId)!] : [];
    });
    expect(barraDoDps).toHaveLength(1);
    expect(barraDoDps[0]!.origemDrId).toBeUndefined();
    expect(conferir().map((x) => x.codigo)).not.toContain('dps_sem_neutro');
    const numeros = numeracaoDosCircuitos(editor.store.project, c);
    const porBarra = new Map<string, { barra: string; terminal: number; circuito: number }[]>();
    for (const l of c.ligacoesQuadro!) {
      for (const [barra, outro] of [[l.origem, l.destino], [l.destino, l.origem]] as const) {
        const m = /^bus_(.+)_t(\d+)$/.exec(barra);
        const ponta = pontos.get(outro)!;
        const modulo = c.modulos!.find((q) => q.id === ponta.moduloId);
        const circuitoId = ponta.circuitoId ?? (modulo && !/^(DR|DPS)/.test(modulo.tipo) ? modulo.circuitoId : undefined);
        if (m && circuitoId) (porBarra.get(m[1]!) ?? porBarra.set(m[1]!, []).get(m[1]!)!).push({ barra: m[1]!, terminal: Number(m[2]), circuito: numeros.get(circuitoId)! });
      }
    }
    expect(porBarra.size).toBeGreaterThan(0);
    for (const usos of porBarra.values()) {
      const naOrdemDosBornes = [...usos].sort((a, b) => a.terminal - b.terminal).map((x) => x.circuito);
      expect(naOrdemDosBornes).toEqual([...naOrdemDosBornes].sort((a, b) => a - b));
      // Sem saltos: entre o primeiro e o último borne dos circuitos não sobra parafuso vazio.
      const bornes = usos.map((x) => x.terminal);
      for (let t = Math.min(...bornes); t <= Math.max(...bornes); t += 1) expect(apertos().has(`bus_${usos[0]!.barra}_t${t}`), `${usos[0]!.barra} t${t}`).toBe(true);
    }
  });

  it('liga sem erro, sem vários fios num borne, com pente na fase da posição e o neutro na barra certa', () => {
    montar(fases, modulosDIN, n);
    expect(erros()).toEqual([]);
    expect(bornesComFiosDemais()).toEqual([]);
    expect(bornesDeFaseComDoisFios()).toEqual([]);
    expect(apertosGrossosDemais()).toEqual([]);
    expect(fasesForaDoPente(fases)).toEqual([]);
    expect(neutrosForaDaBarra()).toEqual([]);
    // Com os disjuntores arrumados (cada DR com os seus, juntos) os pentes aparecem.
    ok(arrumarTrilhos(editor.store, 'qd'));
    expect(erros()).toEqual([]);
    expect(bornesComFiosDemais()).toEqual([]);
    expect(bornesDeFaseComDoisFios()).toEqual([]);
    expect(apertosGrossosDemais()).toEqual([]);
    const c = quadro();
    expect(pentesDasLigacoes(c.ligacoesQuadro!, pontosDoQuadro()).length).toBeGreaterThan(0);
    expect(fasesForaDoPente(fases)).toEqual([]);
    expect(neutrosForaDaBarra()).toEqual([]);

    // Lista, 3D e desenho falam dos mesmos fios: o dente do pente não é fio em nenhum deles.
    const fios = c.ligacoesQuadro!.filter((l) => !l.pente).length;
    const vista = vistaFrontalDaFiacao(editor.store.project, c);
    expect(vista.lista).toHaveLength(fios);
    expect(vista.pentes.length).toBeGreaterThan(0);
    const desenho = montarEsquema(editor.store.project, c);
    expect(desenho.pentes.length).toBe(vista.pentes.length);

    // O protetor contra surto fica depois do geral: com ele desligado, nada chega ao protetor.
    const geral = c.modulos!.find((m) => m.tipo === 'GERAL')!;
    const dps = c.modulos!.find((m) => m.tipo === 'DPS')!;
    const semGeral = pontosAlimentados([...pontosDoQuadro().values()], fases, c.ligacoesQuadro!, new Set([geral.id]));
    expect([...semGeral].filter((id) => id.startsWith(`borne_entrada_${dps.id}`))).toEqual([]);

    // Cada disjuntor tem o seu número, o mesmo das etiquetas e do diagrama.
    const numeros = numeracaoDosCircuitos(editor.store.project, c);
    expect(numeros.size).toBe(n);
    expect(new Set(numeros.values()).size).toBe(n);
  }, 300_000);
});

describe.each(CASOS)('chegada por baixo: quadro de %i fase(s), %i posições', (fases, modulosDIN, n) => {
  it('liga sem erro, com o neutro na barra certa e nenhum borne apertado demais', () => {
    montar(fases, modulosDIN, n, 'baixo');
    ok(arrumarTrilhos(editor.store, 'qd'));
    expect(erros()).toEqual([]);
    expect(bornesComFiosDemais()).toEqual([]);
    expect(bornesDeFaseComDoisFios()).toEqual([]);
    expect(apertosGrossosDemais()).toEqual([]);
    expect(neutrosForaDaBarra()).toEqual([]);
    expect(fasesForaDoPente(fases)).toEqual([]);
  }, 300_000);
});

describe('seção no borne e protetor', () => {
  it('um fio mais grosso que o borne, ou dois cuja soma não cabe, é erro', () => {
    montar(2, 24, 6);
    const c = quadro();
    const m = c.modulos!.find((q) => q.tipo === '1P')!;
    const borne = `borne_entrada_${m.id}`;
    const grosso = c.ligacoesQuadro!.map((l) => (!l.pente && (l.origem === borne || l.destino === borne) ? { ...l, secaoMm2: 50 } : l));
    const saida = `borne_saida_${m.id}`;
    editor.store.exec({ type: 'setLigacoesQuadro', quadroId: 'qd', ligacoes: grosso.some((l) => l.secaoMm2 === 50) ? grosso : c.ligacoesQuadro!.map((l) => (l.origem === saida || l.destino === saida ? { ...l, secaoMm2: 50 } : l)) });
    expect(conferir().filter((x) => x.codigo === 'secao_nao_cabe' && x.severidade === 'erro')).toHaveLength(1);
    editor.store.undo();
    const geral = c.modulos!.find((q) => q.tipo === 'GERAL')!;
    editor.store.exec({ type: 'setLigacoesQuadro', quadroId: 'qd', ligacoes: [...c.ligacoesQuadro!, ...['x1', 'x2'].map((id, i) => ({ id, tipo: 'fase' as const, secaoMm2: 16, origem: `borne_saida_${geral.id}`, destino: `borne_entrada_${c.modulos!.filter((q) => q.tipo === '1P')[i]!.id}` }))] });
    expect(conferir().some((x) => x.codigo === 'soma_no_borne' && x.severidade === 'erro')).toBe(true);
  }, 120_000);

  it('protetor ligado antes do geral aparece na conferência', () => {
    montar(2, 24, 6);
    const c = quadro();
    expect(conferir().some((x) => x.codigo === 'dps_antes_do_geral')).toBe(false);
    const dps = c.modulos!.find((m) => m.tipo === 'DPS')!;
    const borne = `borne_entrada_${dps.id}`;
    editor.store.exec({ type: 'setLigacoesQuadro', quadroId: 'qd', ligacoes: c.ligacoesQuadro!.map((l) => (l.destino === borne ? { ...l, origem: 'entrada_geral' } : l)) });
    expect(conferir().some((x) => x.codigo === 'dps_antes_do_geral')).toBe(true);
  }, 120_000);
});

describe('montagem mexida depois de ligada', () => {
  it.each([1, 2, 3] as const)('com %i fase(s), arrumar os trilhos refaz os pentes e remover uma peça não deixa vizinho sem fio', (fases) => {
    montar(fases, 24, 9);
    ok(arrumarTrilhos(editor.store, 'qd'));
    expect(erros()).toEqual([]);
    expect(bornesComFiosDemais()).toEqual([]);
    expect(bornesDeFaseComDoisFios()).toEqual([]);
    expect(fasesForaDoPente(fases)).toEqual([]);
    const primeiro = pentesDasLigacoes(quadro().ligacoesQuadro!, pontosDoQuadro())[0]!;
    ok(removerPeca(editor.store, 'qd', primeiro.modulos[0]!));
    expect(erros().filter((x) => x.startsWith('falta_fio') || x.startsWith('sem_alimentacao'))).toEqual([]);
    expect(bornesComFiosDemais()).toEqual([]);
    expect(bornesDeFaseComDoisFios()).toEqual([]);
  }, 120_000);

  it.each([1, 2, 3] as const)('com %i fase(s), um disjuntor posto depois entra no pente com a fase do lugar', (fases) => {
    carregar(24, circuitosDe(fases, 8));
    chegada(fases);
    for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(editor.store, 'qd', peca));
    for (let i = 1; i <= 6; i += 1) ok(colocarCircuito(editor.store, 'qd', `c${i}`));
    ok(ligarFaltantes(editor.store, 'qd'));
    ok(colocarCircuito(editor.store, 'qd', 'c7'));
    ok(colocarCircuito(editor.store, 'qd', 'c8'));
    ok(ligarFaltantes(editor.store, 'qd'));
    expect(erros()).toEqual([]);
    expect(bornesComFiosDemais()).toEqual([]);
    expect(bornesDeFaseComDoisFios()).toEqual([]);
    expect(fasesForaDoPente(fases)).toEqual([]);
  }, 120_000);
});

describe('neutro e diferencial', () => {
  /** Troca a barra em que o neutro do circuito está ligado. */
  function mudarNeutro(circuitoId: string, origemDrId: string | undefined): void {
    const c = quadro();
    const m = c.modulos!.find((q) => q.circuitoId === circuitoId && q.tipo === '1P')!;
    const barra = barramentosDoQuadro(c).find((b) => b.funcao === 'neutro' && b.origemDrId === origemDrId)!;
    const usados = new Set(c.ligacoesQuadro!.flatMap((l) => [l.origem, l.destino]));
    const parafuso = Array.from({ length: barra.terminais }, (_, i) => `bus_${barra.id}_t${i + 1}`).find((id) => !usados.has(id))!;
    const borne = `borne_neutro_${m.id}`;
    const ligacoes: LigacaoInternaQuadro[] = c.ligacoesQuadro!.map((l) => (l.destino === borne ? { ...l, origem: parafuso } : l.origem === borne ? { ...l, destino: parafuso } : l));
    editor.store.exec({ type: 'setLigacoesQuadro', quadroId: 'qd', ligacoes });
  }

  it.each([1, 2, 3] as const)('com %i fase(s), a conferência acusa o neutro trocado nos dois sentidos', (fases) => {
    montar(fases, 24, 9);
    const dr = quadro().modulos!.find((m) => m.tipo.startsWith('DR'))!;
    const fora = 'c3';
    const dentro = 'c1';
    expect(dr.circuitosIds).toContain(dentro);
    expect(dr.circuitosIds).not.toContain(fora);
    mudarNeutro(fora, dr.id);
    expect(conferir().filter((x) => x.codigo === 'neutro_na_barra_errada' && x.severidade === 'erro')).toHaveLength(1);
    editor.store.undo();
    mudarNeutro(dentro, undefined);
    expect(conferir().filter((x) => x.codigo === 'neutro_na_barra_errada' && x.severidade === 'erro')).toHaveLength(1);
  }, 120_000);

  it.each([1, 2, 3] as const)('com %i fase(s) e a barra geral pequena, a luz sem diferencial nunca vai para a barra dele', (fases) => {
    const circuitos = circuitosDe(fases, 2);
    for (const [i, id] of ['l1', 'l2', 'l3', 'l4'].entries()) circuitos[id] = { ...circuitos.c1!, id, nome: `Luz ${i + 1}`, tipo: 'iluminacao', pontos: [{ componenteId: id, potenciaVA: 300 }] };
    carregar(24, circuitos);
    chegada(fases);
    for (const funcao of ['neutro', 'terra'] as const) {
      editor.store.exec({ type: 'setBarramentosQuadro', quadroId: 'qd', barramentos: [...barramentosDoQuadro(quadro()), { id: `b_${funcao}`, funcao, terminais: 4, lado: 'base', montagem: 'fundo', xMm: funcao === 'neutro' ? 60 : 200, zMm: 30 }] });
    }
    for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(editor.store, 'qd', peca));
    for (const id of Object.keys(circuitos)) ok(colocarCircuito(editor.store, 'qd', id));
    ok(ligarFaltantes(editor.store, 'qd'));
    expect(neutrosForaDaBarra()).toEqual([]);
    expect(erros()).toEqual([]);
  }, 120_000);
});

describe('o que a pessoa lê', () => {
  it.each([1, 2, 3] as const)('com %i fase(s), o diagrama desenha o protetor onde os fios o ligam', (fases) => {
    montar(fases, 24, 6);
    const c = quadro();
    const t = ((k: string) => k) as never;
    const diagrama = () => svgDoDiagrama(editor.store.project, quadro(), t, dimensionamentoDoQuadro(editor.store.project));
    expect(diagrama()).not.toContain('y1="66"');
    const dps = c.modulos!.find((m) => m.tipo === 'DPS')!;
    const borne = `borne_entrada_${dps.id}`;
    const daChegada = c.ligacoesQuadro!.map((l) => (l.destino === borne ? { ...l, origem: 'entrada_geral' } : l));
    editor.store.exec({ type: 'setLigacoesQuadro', quadroId: 'qd', ligacoes: daChegada });
    expect(diagrama()).toContain('y1="66"');
  }, 120_000);

  it('o número do circuito aparece grande no disjuntor, mesmo num quadro de 54 lotado', () => {
    montar(2, 54, 40);
    const c = quadro();
    const desenho = montarEsquema(editor.store.project, c);
    const numeros = numeracaoDosCircuitos(editor.store.project, c);
    for (const item of desenho.modulos) {
      const m = c.modulos!.find((q) => q.id === item.id)!;
      if (!m.circuitoId || m.tipo.startsWith('DR')) continue;
      const html = renderToStaticMarkup(createElement('svg', null, createElement(ModuloDesenho, { item, modulo: m, projeto: editor.store.project, selecionado: false, alerta: false, numero: numeros.get(m.circuitoId), onPointerDown: () => {} })));
      expect(html).toContain(`class="qmj-numero"`);
      expect(html).toMatch(new RegExp(`class="qmj-numero"[^>]*>${numeros.get(m.circuitoId)}<`));
    }
  }, 300_000);

  it('chuveiro sem folga sobe de disjuntor e de cabo', () => {
    const chuveiro: CircuitoEletrico = { id: 'ch', nome: 'Chuveiro', tipo: 'tomadas_uso_especifico', quadroId: 'qd', tensao: 220, cor: '#1c7ed6', pontos: [{ componenteId: 'p', potenciaVA: 5500 }] };
    carregar(24, { ch: chuveiro });
    expect(dimensionamentoDoQuadro(editor.store.project).ch).toEqual({ disjuntorA: 32, secaoMm2: 6 });
  });

  it('a cor de cada fase é a mesma no desenho e no 3D', () => {
    montar(3, 24, 6);
    const c = quadro();
    // Sem escolha de cor, o desenho usa a mesma tabela do 3D.
    for (const funcao of ['faseR', 'faseS', 'faseT'] as const) expect(corDoFio(c, funcao)).toBe(corDoFio({ coresLigacoesQuadro: { fase: CORES_PADRAO_FIO_QUADRO[funcao] } }, funcao));
    expect(CORES_PADRAO_FIO_QUADRO.faseS).toBe('preto');
    // O terra da chegada vai à barra, e é a caixa que deriva dela.
    expect(c.ligacoesQuadro!.some((l) => l.origem === 'entrada_geral_terra' && l.destino.endsWith('_entrada'))).toBe(true);
    expect(c.ligacoesQuadro!.some((l) => l.origem === 'entrada_geral_terra' && l.destino === 'terra_carcaca')).toBe(false);
  }, 120_000);
});

describe('a janela e a barra do app dizem o mesmo', () => {
  it.each([[2, 6], [3, 9]] as const)('quadro de %i fases montado: a barra não avisa o que a conferência não mostra', (fases, n) => {
    montar(fases, 24, n);
    ok(arrumarTrilhos(editor.store, 'qd'));
    const naJanela = conferir();
    const naBarra = validarMontagemQuadro(editor.store.project, quadro()).map((x) => x.codigo);
    expect(naBarra).not.toContain('quadro-soma-correntes-geral');
    expect(naBarra.includes('quadro-fase-desbalanceada')).toBe(naJanela.some((x) => x.codigo === 'desequilibrio'));
  }, 30000);
});

describe('o 3D cabe na caixa', () => {
  it.each([[2, 24, 6], [3, 54, 30]] as const)('%i fases, %i posições: nenhum ponto de fio fora da caixa; o terra é verde e amarelo', (fases, modulosDIN, n) => {
    montar(fases, modulosDIN, n);
    ok(arrumarTrilhos(editor.store, 'qd'));
    // O tamanho escolhido na janela grava os trilhos na instância: é nesse caso que o desenho antigo tem de sumir.
    const c = { ...quadro(), trilhosQuadro: trilhosDistribuidosDoQuadro(dimensoesBasicasDoQuadro(editor.store.project, quadro())) };
    const v = vistaFrontalDaFiacao(editor.store.project, c);
    const fora = v.fios.flatMap((f) => f.rota.pontos.filter(([x, y, z]) => x < 0 || x > v.L || y < 0 || y > v.P || z < 0 || z > v.A).map((q) => `${f.fio.de}>${f.fio.para} ${q.map(Math.round)}`));
    expect(fora).toEqual([]);
    const corpos = resolverComponente(editor.store.project, { ...c, values: { ...c.values, mostrarInterior: true } }).corpos ?? [];
    // Nada do desenho antigo nem condutor a mais sobre a fiação feita, e as malhas inteiras dentro das paredes da caixa.
    expect(corpos.filter((k) => /^rasgosTrilho|^trilho\d|^qfluxo_int/.test(k.id)).map((k) => k.id)).toEqual([]);
    const caixa = corpos.find((k) => k.id === 'caixaParede')!;
    expect(caixa).toBeDefined();
    const chao = corpos.find((k) => k.id === 'qint_terra_carcaca_barra_3') as unknown as { origem: number[] };
    const piso = (corpos.find((k) => k.id.startsWith('nocauteFundo')) as unknown as { origem: number[] }).origem[2]!;
    expect(chao.origem[2]!).toBeGreaterThan(piso);
    // Face de fora da parede de cima: meio da caixa mais metade da altura.
    const teto = (caixa as unknown as { origem: number[] }).origem[2]! + v.A / 2000;
    for (const k of corpos) {
      const posicoes = (k as unknown as { forma: { posicoes?: number[] } }).forma.posicoes;
      if (!posicoes || /toco|fluxo_ext/.test(k.id)) continue;
      // As entradas do medidor chegam à parede; o resto fica abaixo dela.
      for (let i = 2; i < posicoes.length; i += 3) expect(posicoes[i]!, k.id).toBeLessThanOrEqual(teto - 0.003);
    }
    const materiais = new Set(corpos.map((k) => (k as { material?: string }).material));
    expect(materiais.has('comp_fio_terra_verde_amarelo') && materiais.has('comp_barramento_terra_verde')).toBe(true);
    // A barra de terra é uma régua verde com terminais de latão, sem blocos amarelos por cima.
    expect(corpos.filter((k) => /_listra_/.test(k.id))).toEqual([]);
  }, 30000);
});

describe('com as barras com que a janela começa', () => {
  it('nenhum condutor entra numa barra em que não se liga: por cima dela, passa à frente da face', () => {
    carregar(24, circuitosDe(2, 6));
    editor.store.exec({ type: 'setBarramentosQuadro', quadroId: 'qd', barramentos: barramentosPadraoNovosDoQuadro(dimensoesBasicasDoQuadro(editor.store.project, quadro())) });
    chegada(2, 'cima');
    for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(editor.store, 'qd', peca));
    for (let i = 1; i <= 6; i += 1) ok(colocarCircuito(editor.store, 'qd', `c${i}`));
    ok(ligarFaltantes(editor.store, 'qd'));
    const c = quadro();
    const v = vistaFrontalDaFiacao(editor.store.project, c);
    const atravessam = new Set<string>();
    for (const b of barramentosDoQuadro(c)) {
      const info = infoDoBarramento(editor.store.project, c, b);
      const { x, z, largura, altura } = info.retangulo;
      // A profundidade cresce para o fundo da caixa: o eixo do condutor tem de ficar antes da face da barra.
      const face = info.yCentroMm - info.profundidadeMm / 2;
      for (const f of v.fios) {
        if ([f.fio.de, f.fio.para].some((t) => t.startsWith(`bus_${b.id}_`))) continue;
        const pts = f.rota.pontos;
        for (let i = 1; i < pts.length; i++) for (let t = 0; t <= 1; t += 0.1) {
          const q = [0, 1, 2].map((k) => pts[i - 1]![k]! + (pts[i]![k]! - pts[i - 1]![k]!) * t);
          if (q[0]! >= x && q[0]! <= x + largura && q[2]! >= z && q[2]! <= z + altura && q[1]! > face) atravessam.add(`${f.fio.de}>${f.fio.para} em ${b.id}`);
        }
      }
    }
    expect([...atravessam]).toEqual([]);
  }, 30000);
});

describe('um número só por circuito', () => {
  it('o 3D, o desenho da fiação e o número do disjuntor concordam depois de arrumar e de trocar a ordem', () => {
    // Nomes sem algarismo e cadastro em ordem diferente da dos trilhos: o número não pode vir de nenhum dos dois.
    const circuitos = circuitosDe(2, 6);
    Object.values(circuitos).forEach((x, i) => { x.nome = NOMES[i]!; });
    carregar(24, circuitos);
    chegada(2);
    for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(editor.store, 'qd', peca));
    for (const i of [4, 2, 6, 1, 5, 3]) ok(colocarCircuito(editor.store, 'qd', `c${i}`));
    const confere = (): void => {
      const c = quadro();
      const esperado = Object.fromEntries([...numeracaoDosCircuitos(editor.store.project, c)].map(([id, n]) => [id, String(n)]));
      const vista = vistaFrontalDaFiacao(editor.store.project, c);
      expect(vista.anilhas.length).toBeGreaterThan(0);
      for (const a of vista.anilhas) expect(a.texto, a.circuitoId).toBe(esperado[a.circuitoId]);
      const comPortaAberta = { ...c, values: { ...c.values, mostrarInterior: true } };
      const corpos = resolverComponente(editor.store.project, comPortaAberta).corpos ?? [];
      expect(corpos.map((k) => `${k.id} ${(k as { nome?: string }).nome ?? ''}`).join('; ')).toMatch(/fiacao|circuitos/i);
    };
    ok(ligarFaltantes(editor.store, 'qd'));
    ok(arrumarTrilhos(editor.store, 'qd'));
    confere();
    ok(removerPeca(editor.store, 'qd', quadro().modulos!.find((m) => m.circuitoId === 'c4' && !/^DR/.test(m.tipo))!.id));
    ok(colocarCircuito(editor.store, 'qd', 'c4'));
    ok(ligarFaltantes(editor.store, 'qd'));
    ok(arrumarTrilhos(editor.store, 'qd'));
    confere();
  }, 30000);
});
