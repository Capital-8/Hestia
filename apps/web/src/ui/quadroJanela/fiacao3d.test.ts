import { describe, expect, it } from 'vitest';
import {
  barramentosDoQuadro,
  corDoFioQuadro,
  corEfetivaDoFio,
  fiosEfetivosDoQuadro,
  createEmptyProject,
  ehBarraDeDistribuicao,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  infoDoBarramento,
  materialDoBarramento,
  resultadoFiacaoDoQuadro,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type FuncaoFioQuadro,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { arrumarTrilhos, colocarCircuito, colocarPeca, gravarChegada, ligarFaltantes } from './acoes.ts';
import { montarEsquema } from './esquema.ts';
import { listaDeFios } from './listaDeFios.ts';
import { listaDeMaterial } from './documentos.ts';
import { t } from '../../editor/i18n.ts';

/*
 * O 3D do quadro diz o mesmo que a janela, a lista de fios e o diagrama: cada ligação sai do borne certo e chega no
 * borne certo, com a ponta dentro dele, e a barra de distribuição fica no mesmo lugar na janela e no 3D. O desenho do
 * caminho dentro da caixa (cabos que se encostam ou passam por barras) não é conferido aqui.
 */

type Fases = 1 | 2 | 3;
const traduzir = ((k: string, v?: Record<string, string | number>) => t('pt', k as never, v)) as never;
const CASOS: Array<[Fases, 24 | 54, number]> = [[1, 24, 6], [2, 24, 6], [3, 24, 6], [1, 54, 30], [2, 54, 30], [3, 54, 30]];
const NOMES = ['Sala', 'Quarto', 'Suíte', 'Cozinha', 'Lavanderia', 'Garagem', 'Varanda', 'Escritório', 'Área externa', 'Corredor'];

function circuitosDe(fases: Fases, n: number): Record<string, CircuitoEletrico> {
  const out: Record<string, CircuitoEletrico> = {};
  for (let i = 1; i <= n; i += 1) {
    const iluminacao = i % 3 === 0;
    const doisPolos = fases > 1 && i % 9 === 2;
    out[`c${i}`] = {
      id: `c${i}`, nome: `${iluminacao ? 'Iluminação' : 'Tomadas'} ${NOMES[i % NOMES.length]} ${i}`, quadroId: 'qd', cor: '#1c7ed6',
      tipo: iluminacao ? 'iluminacao' : doisPolos ? 'tomadas_uso_especifico' : 'tomadas_uso_geral',
      tensao: doisPolos ? 220 : fases === 1 ? 220 : 127, pontos: [{ componenteId: `p${i}`, potenciaVA: doisPolos ? 3500 : 700 + (i % 5) * 100 }],
    };
  }
  return out;
}

const quadro = (): Component => editor.store.project.elements.qd as Component;
const ok = (r: { ok: boolean; erro?: string }): void => expect(r.erro).toBeUndefined();

function montar(fases: Fases, modulosDIN: number, n: number): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  };
  p.circuitosEletricos = circuitosDe(fases, n);
  editor.load(p, 'fiacao3d.hestia.json');
  ok(aplicarValorDeParametro(editor.store, ['qd'], 'modulosDIN', modulosDIN));
  ok(gravarChegada(editor.store, 'qd', { lado: 'cima', fases, tensaoFaseNeutro: fases === 1 ? 220 : 127, secaoFaseMm2: 16, secaoNeutroMm2: 16, secaoTerraMm2: 16 }));
  for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(editor.store, 'qd', peca));
  for (let i = 1; i <= n; i += 1) ok(colocarCircuito(editor.store, 'qd', `c${i}`));
  ok(arrumarTrilhos(editor.store, 'qd'));
  ok(ligarFaltantes(editor.store, 'qd'));
}

type Resultado = ReturnType<typeof resultadoFiacaoDoQuadro>;

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** Pontas que não param dentro do borne para onde vão: antes dele, depois dele ou no borne vizinho. */
function pontasForaDoBorne(res: Resultado): string[] {
  const c = quadro();
  const barras = new Map(barramentosDoQuadro(c).map((b) => [b.id, infoDoBarramento(editor.store.project, c, b, res.trilhos)]));
  const out: string[] = [];
  for (const f of res.fios) {
    const rota = res.rotas.get(f.id)!;
    for (const [id, q, ponta] of [[f.de, rota.pontos[0]!, 'de'], [f.para, rota.pontos[rota.pontos.length - 1]!, 'para']] as const) {
      const pt = res.pontos.get(id);
      const fisica = res.pontas.get(f.id)![ponta];
      let fora: boolean;
      // Boca de eletroduto: o condutor de saída ou de chegada termina no lugar dele na boca.
      if (fisica.id.includes('~')) fora = dist(q, fisica.posicao) > 0.5;
      else if (pt?.barramentoId !== undefined) {
        // Dentro do corpo da barra, no terminal dele (o passo entre terminais é de 12 mm).
        const i = barras.get(pt.barramentoId)!;
        const face = i.yCentroMm - i.profundidadeMm / 2;
        fora = Math.abs(q[0] - pt.posicao[0]) > 5 || Math.abs(q[2] - pt.posicao[2]) > 5 || q[1] < face - 0.5 || q[1] > face + i.profundidadeMm;
      } else if (pt?.moduloId !== undefined) fora = Math.abs(q[0] - pt.posicao[0]) > 6 || Math.abs(q[2] - pt.posicao[2]) > 1 || Math.abs(q[1] - pt.posicao[1]) > 8;
      else fora = !pt || dist(q, pt.posicao) > 2;
      if (fora) out.push(`${f.de}>${f.para}: ponta em ${id} parou em ${q.map(Math.round)} (borne em ${pt?.posicao.map(Math.round)})`);
    }
  }
  return out;
}

/** Cada ligação como texto, para comparar uma a uma. */
const ligacao = (id: string, de: string, para: string, secao: number): string => `${id}: ${de} > ${para} (${secao} mm²)`;
const ordenar = (v: string[]): string[] => [...v].sort();

/**
 * As ligações que o 3D desenha: os condutores e os elos feitos pelo pente (os dois bornes com dente na mesma barra).
 * Todo dente fica no borne dele, e nenhum dente sobra sem ligação.
 */
function ligacoesDo3d(res: Resultado): Map<string, { de: string; para: string; secaoMm2: number }> {
  const out = new Map(res.fios.map((f) => [f.id, { de: f.de, para: f.para, secaoMm2: f.secaoMm2 }] as const));
  const comDente = res.pentes.map((barra) => new Set(barra.dentes.map((d) => {
    const borne = [...res.pontos.values()].find((q) => q.moduloId === d.moduloId && q.funcao === barra.funcao && q.posicao[0] === d.x && q.posicao[2] === d.z);
    expect(borne, `dente de ${barra.id} fora de um borne`).toBeDefined();
    return borne!.id;
  })));
  const usados = new Set<string>();
  for (const f of fiosEfetivosDoQuadro(editor.store.project, quadro())) {
    if (out.has(f.id)) continue;
    expect(comDente.some((bornes) => bornes.has(f.de) && bornes.has(f.para)), `${f.de} > ${f.para} sem condutor nem pente`).toBe(true);
    usados.add(f.de).add(f.para);
    out.set(f.id, { de: f.de, para: f.para, secaoMm2: f.secaoMm2 });
  }
  expect(comDente.flatMap((b) => [...b]).filter((id) => !usados.has(id))).toEqual([]);
  return out;
}

/** Os diferenciais por onde a fase de uma peça passa, voltando pelas ligações do 3D até a chegada. */
function diferenciaisAte(moduloId: string, res: Resultado, tres: ReturnType<typeof ligacoesDo3d>): Set<string> {
  const drs = new Set((quadro().modulos ?? []).filter((m) => m.tipo.startsWith('DR')).map((m) => m.id));
  const fases = [...tres.values()].filter((l) => !['neutro', 'terra'].includes(res.pontos.get(l.para)?.papel ?? ''));
  const achados = new Set<string>();
  const vistos = new Set<string>();
  const fila = [...res.pontos.values()].filter((q) => q.moduloId === moduloId && q.categoria === 'modulo_entrada' && q.papel === 'fase').map((q) => q.id);
  while (fila.length > 0) {
    const id = fila.pop()!;
    if (vistos.has(id)) continue;
    vistos.add(id);
    const pt = res.pontos.get(id);
    // Na barra, todos os terminais são o mesmo metal; na peça, a saída vem da entrada.
    if (pt?.barramentoId !== undefined) for (const q of res.pontos.values()) if (q.barramentoId === pt.barramentoId) fila.push(q.id);
    if (pt?.moduloId !== undefined && pt.categoria === 'modulo_saida') {
      if (drs.has(pt.moduloId)) achados.add(pt.moduloId);
      for (const q of res.pontos.values()) if (q.moduloId === pt.moduloId && q.categoria === 'modulo_entrada' && q.papel === 'fase') fila.push(q.id);
    }
    for (const l of fases) {
      if (l.para === id) fila.push(l.de);
      if (l.de === id) fila.push(l.para);
    }
  }
  return achados;
}

describe.each(CASOS)('3D do quadro de %i fase(s), %i posições', (fases, modulosDIN, n) => {
  it('barras de distribuição no vão entre as fileiras, iguais na janela, no 3D e na lista de material', () => {
    montar(fases, modulosDIN, n);
    const c = quadro();
    const res = resultadoFiacaoDoQuadro(editor.store.project, c);
    const distribuicao = barramentosDoQuadro(c).filter(ehBarraDeDistribuicao);
    expect(distribuicao.length).toBeGreaterThanOrEqual(fases);
    const desenho = montarEsquema(editor.store.project, c);
    const z3d = new Map(distribuicao.map((b) => [b.id, infoDoBarramento(editor.store.project, c, b, res.trilhos).zCentroMm]));
    for (const b of distribuicao) {
      const z = z3d.get(b.id)!;
      const acima = res.trilhos.filter((t) => t.z > z).length;
      expect(acima, `${b.id} fora de um vão`).toBeGreaterThan(0);
      expect(acima, `${b.id} fora de um vão`).toBeLessThan(res.trilhos.length);
      const naJanela = desenho.barras.find((x) => x.id === b.id)!;
      expect(desenho.trilhos.filter((t) => t.y < naJanela.y), `${b.id} na janela`).toHaveLength(acima);
      expect(materialDoBarramento(b)).toBe('comp_cobre_barramento_pente');
    }
    const ordem3d = [...distribuicao].sort((a, b) => z3d.get(b.id)! - z3d.get(a.id)!);
    const yNaJanela = ordem3d.map((b) => desenho.barras.find((x) => x.id === b.id)!.y);
    for (let i = 1; i < ordem3d.length; i += 1) if (z3d.get(ordem3d[i]!.id)! < z3d.get(ordem3d[i - 1]!.id)!) expect(yNaJanela[i]!).toBeGreaterThan(yNaJanela[i - 1]!);

    // Barras não se sobrepõem.
    const caixas = barramentosDoQuadro(c).map((b) => ({ id: b.id, r: infoDoBarramento(editor.store.project, c, b, res.trilhos).retangulo }));
    for (const [i, a] of caixas.entries()) {
      for (const b of caixas.slice(i + 1)) {
        const sobre = a.r.x < b.r.x + b.r.largura && b.r.x < a.r.x + a.r.largura && a.r.z < b.r.z + b.r.altura && b.r.z < a.r.z + a.r.altura;
        expect(sobre, `${a.id} sobre ${b.id}`).toBe(false);
      }
    }

    // Todas as barras de distribuição entram na lista de material, pelo nome e com os terminais.
    const material = listaDeMaterial(editor.store.project, c, traduzir);
    const barrasNoMaterial = material.filter((x) => x.descricao.startsWith('Geral L') || x.descricao.startsWith('DR L'));
    expect(barrasNoMaterial.reduce((s, x) => s + Number(x.quantidade), 0)).toBe(distribuicao.length);
    for (let k = 1; k <= fases; k += 1) expect(barrasNoMaterial.some((x) => x.descricao.startsWith(`Geral L${k}`)), `barra Geral L${k}`).toBe(true);
  }, 300_000);

  it('cada fio sai do borne certo e chega no borne certo, com as mesmas ligações da janela, da lista e do diagrama', () => {
    montar(fases, modulosDIN, n);
    const p = editor.store.project;
    const c = quadro();
    const res = resultadoFiacaoDoQuadro(p, c);
    expect(res.avisos.filter((a) => a.severidade === 'erro')).toEqual([]);
    expect(pontasForaDoBorne(res)).toEqual([]);

    const tres = ligacoesDo3d(res);
    const quadroTem = ordenar((c.ligacoesQuadro ?? []).map((l) => ligacao(`f_${l.id}`, l.origem, l.destino, l.secaoMm2)));
    expect(ordenar([...tres].map(([id, l]) => ligacao(id, l.de, l.para, l.secaoMm2)))).toEqual(quadroTem);

    const janela = montarEsquema(p, c, { todosOsFios: true });
    expect(janela.fiosForaDaVista).toEqual([]);
    const semBar = (id: string): string => id.replace(/^bar_/, 'bus_');
    const ponto = (id: string): string => (res.pontos.has(id) ? id : semBar(id));
    expect(ordenar(janela.fios.map((f) => ligacao(`f_${f.id}`, f.de, f.para, f.secaoMm2)))).toEqual(ordenar([...tres].map(([id, l]) => ligacao(id, ponto(l.de), ponto(l.para), l.secaoMm2))));

    // Cor do isolamento: a de cada condutor do 3D (e de cada pente) é a que a janela desenha para a mesma ligação.
    const config = res.config;
    const naJanela = new Map<string, string>(janela.fios.map((f) => [`f_${f.id}`, corDoFioQuadro(f.funcao as FuncaoFioQuadro, config)] as const));
    expect(res.fios.map((f) => `${f.id} ${corEfetivaDoFio(f, config)}`)).toEqual(res.fios.map((f) => `${f.id} ${naJanela.get(f.id)}`));
    for (const barra of res.pentes) {
      for (const f of janela.fios.filter((x) => x.oculto === 'pente' && x.id.length > 0)) {
        if (!barra.dentes.some((d) => d.fioId === `f_${f.id}`)) continue;
        expect(corDoFioQuadro(barra.funcao, config), `pente ${barra.id}`).toBe(naJanela.get(`f_${f.id}`));
      }
    }

    // A lista de fios cita cada condutor do 3D uma vez; os dentes de pente saem na linha da peça.
    const lista = listaDeFios(p, c, janela, traduzir).filter((g) => g.chave !== 'pentes').flatMap((g) => g.linhas.map((l) => `f_${l.ligacaoId}`));
    expect(ordenar(lista)).toEqual(ordenar(res.fios.map((f) => f.id)));

    // Um condutor de fase por borne de peça.
    const porBorne = new Map<string, number>();
    for (const f of res.fios) {
      for (const id of [f.de, f.para]) {
        const pt = res.pontos.get(id);
        if (pt?.moduloId !== undefined && pt.papel === 'fase') porBorne.set(id, (porBorne.get(id) ?? 0) + 1);
      }
    }
    expect([...porBorne].filter(([, q]) => q > 1)).toEqual([]);

    // Diagrama: o que ele pendura no diferencial é o que o 3D alimenta por ele, e o resto não passa por ele.
    const dr = (c.modulos ?? []).find((m) => m.tipo.startsWith('DR'))!;
    const noDr = new Set([dr.circuitoId, ...(dr.circuitosIds ?? [])].filter(Boolean));
    const ramais = (c.modulos ?? []).filter((m) => m.circuitoId !== undefined && !m.tipo.startsWith('DR'));
    expect(ramais.length).toBe(n);
    for (const m of ramais) expect(diferenciaisAte(m.id, res, tres).has(dr.id), `${m.circuitoId} no diferencial`).toBe(noDr.has(m.circuitoId!));
  }, 300_000);
});
