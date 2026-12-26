import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeSection, definirGerenciadorDoKernel, gerenciadorDoKernel, prepararKernelEmNode, projetoTerreno, resolveLevel } from '@hestia/engine';
import { makeWall, ProjectStore, sectionLineOf, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import {
  assinaturaDoKernelDoDesenho,
  planPartsOf,
  sectionPartsOf,
  buildSheetLayers,
  semearViewportParts,
  sheetCacheStats,
  temViewportPartsCached,
  viewportPartsKey,
  type ViewportParts,
} from '@hestia/render';
import { packViewportParts, unpackViewportParts } from './sheetPartsPack.ts';
import { calcularViewportNoWorker, ControleDoWorkerDePrancha } from './sheetPartsWorker.ts';

function cenarioComTerreno(): { p: Project; vpPlanta: SheetViewport; vpCorte: SheetViewport; vpFachada: SheetViewport } {
  const s = new ProjectStore(projetoTerreno('T2'));
  const levelId = s.project.levels[0]!.id;
  // Edificação pequena apoiada acima do terreno T2 (0..20 x 0..20; cotas 10,25 a 12,25): enterrada, a elevação a esconderia.
  const pts = [
    { x: 6, y: 6 },
    { x: 14, y: 6 },
    { x: 14, y: 14 },
    { x: 6, y: 14 },
  ];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    const wall = makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId, a, b, locationLine: 'finishInterior' });
    s.exec({ type: 'addWall', wall: { ...wall, baseOffset: 12.5 } });
  });
  s.exec({
    type: 'addView',
    view: { id: 'corte_t2', name: 'Corte T2', kind: 'section', a: { x: -1, y: 10 }, b: { x: 21, y: 10 }, depth: 12 },
  });
  s.exec({
    type: 'addView',
    // Linha de elevação em frente à edificação (y=6..14), mas cruzando o terreno T2 (0..20), como nas fachadas reais com sítio maior que a obra.
    view: { id: 'fachada_t2', name: 'Fachada Sul', kind: 'elevation', role: 'south', a: { x: -2, y: 2 }, b: { x: 22, y: 2 }, depth: 30 },
  });
  const vpPlanta: SheetViewport = {
    id: 'vp_planta',
    view: { kind: 'plan', levelId },
    at: { x: 20, y: 20 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const vpCorte: SheetViewport = {
    id: 'vp_corte',
    view: { kind: 'section', sectionId: 'corte_t2' },
    at: { x: 240, y: 20 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const vpFachada: SheetViewport = {
    id: 'vp_fachada',
    view: { kind: 'section', sectionId: 'fachada_t2' },
    at: { x: 20, y: 200 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const sheet: Sheet = {
    id: 'sh_t2',
    number: 'A-101',
    name: 'Terreno e Vistas',
    size: 'A1',
    orientation: 'landscape',
    margin: 10,
    titleBlock: { project: 'Terreno T2', client: '', author: '', date: '23/12/2026', revision: '0' },
    viewports: [vpPlanta, vpCorte, vpFachada],
  };
  s.exec({ type: 'addSheet', sheet });
  return { p: s.project, vpPlanta, vpCorte, vpFachada };
}

function compararPartes(comWorker: ViewportParts, semWorker: ViewportParts): void {
  expect(comWorker.fills.length).toBe(semWorker.fills.length);
  expect(comWorker.paths.length).toBe(semWorker.paths.length);
  expect(comWorker.texts.length).toBe(semWorker.texts.length);
  for (let i = 0; i < semWorker.fills.length; i++) {
    const a = comWorker.fills[i]!;
    const b = semWorker.fills[i]!;
    expect(a.color).toBe(b.color);
    expect(a.polygons.length).toBe(b.polygons.length);
    for (let j = 0; j < b.polygons.length; j++) {
      expect(a.polygons[j]!.length).toBe(b.polygons[j]!.length);
      for (let k = 0; k < b.polygons[j]!.length; k++) {
        const ra = a.polygons[j]![k]!;
        const rb = b.polygons[j]![k]!;
        expect(ra.length).toBe(rb.length);
        for (let m = 0; m < rb.length; m++) {
          expect(ra[m]!.x).toBeCloseTo(rb[m]!.x, 6);
          expect(ra[m]!.y).toBeCloseTo(rb[m]!.y, 6);
        }
      }
    }
  }
  for (let i = 0; i < semWorker.paths.length; i++) {
    const a = comWorker.paths[i]!;
    const b = semWorker.paths[i]!;
    expect(a.color).toBe(b.color);
    expect(a.closed).toBe(b.closed);
    expect(a.widthMm).toBeCloseTo(b.widthMm, 6);
    expect(a.pts.length).toBe(b.pts.length);
    for (let m = 0; m < b.pts.length; m++) {
      expect(a.pts[m]!.x).toBeCloseTo(b.pts[m]!.x, 6);
      expect(a.pts[m]!.y).toBeCloseTo(b.pts[m]!.y, 6);
    }
  }
  for (let i = 0; i < semWorker.texts.length; i++) {
    const a = comWorker.texts[i]!;
    const b = semWorker.texts[i]!;
    expect(a.text).toBe(b.text);
    expect(a.at.x).toBeCloseTo(b.at.x, 6);
    expect(a.at.y).toBeCloseTo(b.at.y, 6);
  }
}

const KERNEL_PRONTO = '111111';

class SimuladorDeWorker {
  readonly controle = new ControleDoWorkerDePrancha();
  pedidos = 0;
  workerAtivo = true;
  private readonly assinaturaNoEnvio = new Map<string, string>();

  pedir(chave: string, assinatura: string): boolean {
    if (!this.workerAtivo) return false;
    if (!this.controle.podeTentar(chave, assinatura)) return false;
    this.controle.registrarTentativa(chave, assinatura);
    this.assinaturaNoEnvio.set(chave, assinatura);
    this.pedidos++;
    return true;
  }

  receber(p: Project, vp: SheetViewport, lang: 'pt', chave: string, parts: ViewportParts, kernelSig: string): { resultado: true | string; desligou: boolean } {
    const resultado = semearViewportParts(p, vp, lang, parts, undefined, false, kernelSig);
    if (resultado === true) {
      this.controle.aoAceitar(chave);
      return { resultado, desligou: false };
    }
    const assinaturaAgora = assinaturaDoKernelDoDesenho();
    const decisao = this.controle.aoRecusar(chave, resultado, {
      assinaturaNoEnvio: this.assinaturaNoEnvio.get(chave) ?? assinaturaAgora,
      assinaturaAgora,
      kernelPronto: assinaturaAgora === KERNEL_PRONTO,
    });
    if (decisao.desligarWorker) this.workerAtivo = false;
    return { resultado, desligou: decisao.desligarWorker };
  }
}

let gerReal: ReturnType<typeof gerenciadorDoKernel> = null;

describe('sheetPartsWorker — terreno e paridade com/sem worker', () => {
  beforeEach(() => {
    sheetCacheStats.clear();
    prepararKernelEmNode();
    if (gerReal?.ligado) definirGerenciadorDoKernel(gerReal);
    else gerReal = gerenciadorDoKernel();
  });

  afterEach(() => {
    if (gerReal?.ligado) definirGerenciadorDoKernel(gerReal);
  });

  it('fachada, corte e planta desenham o terreno idêntico com e sem worker', () => {
    const { p, vpPlanta, vpCorte, vpFachada } = cenarioComTerreno();
    const semTerreno: Project = {
      ...p,
      elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => e.kind !== 'terrain')),
    };

    const lvId = p.levels[0]!.id;
    const rn = resolveLevel(p, lvId);
    const secCorte = computeSection(p, sectionLineOf(p, p.views.find((v) => v.id === 'corte_t2')!));
    const secFachada = computeSection(p, sectionLineOf(p, p.views.find((v) => v.id === 'fachada_t2')!));

    // Garante que o cenário realmente tem terreno desenhável em fachada, corte e planta.
    const semWorkerFachada = sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt');
    const semTerrenoFachada = sectionPartsOf(semTerreno, 'fachada_t2', vpFachada, 'pt');
    // Na elevação o terreno é só a linha junto à fachada: um caminho a mais e nenhum preenchimento de solo.
    expect(semWorkerFachada.fills.length).toBe(semTerrenoFachada.fills.length);
    expect(semWorkerFachada.paths.length).toBe(semTerrenoFachada.paths.length + 1);

    const semWorkerCorte = sectionPartsOf(p, 'corte_t2', vpCorte, 'pt');
    const semTerrenoCorte = sectionPartsOf(semTerreno, 'corte_t2', vpCorte, 'pt');
    expect(semWorkerCorte.fills.length).toBeGreaterThan(semTerrenoCorte.fills.length);
    expect(semWorkerCorte.paths.length).toBeGreaterThan(semTerrenoCorte.paths.length);

    const semWorkerPlanta = planPartsOf(p, lvId, vpPlanta, 'pt');
    const semTerrenoPlanta = planPartsOf(semTerreno, lvId, vpPlanta, 'pt');
    expect(semWorkerPlanta.paths.length).toBeGreaterThan(semTerrenoPlanta.paths.length);

    const opcoes = {
      resolvedPorNivel: { [lvId]: rn },
      secoesPorId: { corte_t2: secCorte, fachada_t2: secFachada },
    };

    for (const [vp, semWorker] of [
      [vpFachada, semWorkerFachada],
      [vpCorte, semWorkerCorte],
      [vpPlanta, semWorkerPlanta],
    ] as const) {
      const calc = calcularViewportNoWorker(p, vp, 'pt', opcoes)!;
      expect(calc).not.toBeNull();
      expect(calc.kernelSig).toBe(assinaturaDoKernelDoDesenho());
      const { payload } = packViewportParts(calc.parts);
      const desempacotado = unpackViewportParts(payload);
      compararPartes(desempacotado, semWorker);
      expect(semearViewportParts(p, vp, 'pt', desempacotado, undefined, false, calc.kernelSig)).toBe(true);
      expect(temViewportPartsCached(p, vp, 'pt')).toBe(true);
    }
  });

  it('recusa semear cache quando o worker responde com assinatura de kernel sem terreno pronto', () => {
    const { p, vpFachada } = cenarioComTerreno();
    const semWorkerFachada = sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt');
    expect(assinaturaDoKernelDoDesenho()).not.toBe('100000');
    expect(semearViewportParts(p, vpFachada, 'pt', semWorkerFachada, undefined, false, '100000')).toBe('assinatura');
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(false);
  });

  it('semearViewportParts distingue assinatura, vazio e vista não guardável', () => {
    const { p, vpFachada } = cenarioComTerreno();
    const vazio: ViewportParts = { fills: [], paths: [], texts: [] };
    expect(semearViewportParts(p, vpFachada, 'pt', vazio, undefined, false, '100000')).toBe('assinatura');
    definirGerenciadorDoKernel(null);
    const sigSemKernel = assinaturaDoKernelDoDesenho();
    expect(semearViewportParts(p, vpFachada, 'pt', vazio, undefined, false, sigSemKernel)).toBe('vazio');
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(false);
    const vp3d: SheetViewport = { id: 'v3d', view: { kind: '3d' }, at: { x: 0, y: 0 }, size: { w: 10, h: 10 }, scale: 100 };
    expect(semearViewportParts(p, vp3d, 'pt', vazio, undefined, false, sigSemKernel)).toBe('nao-guardavel');
  });

  it('(a) worker pronto antes da tela: descarta, pede de novo quando a tela fica pronta e desenha com terreno sem desligar o worker', () => {
    const { p, vpFachada } = cenarioComTerreno();
    const semWorkerFachada = sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt');
    const semTerreno: Project = {
      ...p,
      elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => e.kind !== 'terrain')),
    };
    expect(assinaturaDoKernelDoDesenho()).toBe(KERNEL_PRONTO);
    const doWorker = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    expect(doWorker.kernelSig).toBe(KERNEL_PRONTO);
    definirGerenciadorDoKernel(null);
    const sigTelaCarregando = assinaturaDoKernelDoDesenho();
    expect(sigTelaCarregando).not.toBe(KERNEL_PRONTO);
    const chave = `100|0|${viewportPartsKey(vpFachada, 'pt')}`;
    const sim = new SimuladorDeWorker();
    expect(sim.pedir(chave, sigTelaCarregando)).toBe(true);
    const r1 = sim.receber(p, vpFachada, 'pt', chave, doWorker.parts, doWorker.kernelSig);
    expect(r1.resultado).toBe('assinatura');
    expect(r1.desligou).toBe(false);
    expect(sim.workerAtivo).toBe(true);
    expect(sim.pedidos).toBe(1);
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(false);
    expect(sim.pedir(chave, sigTelaCarregando)).toBe(false);
    definirGerenciadorDoKernel(gerReal);
    const sigTelaPronta = assinaturaDoKernelDoDesenho();
    expect(sigTelaPronta).toBe(KERNEL_PRONTO);
    expect(sim.pedir(chave, sigTelaPronta)).toBe(true);
    const doWorker2 = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    expect(doWorker2.kernelSig).toBe(sigTelaPronta);
    const r2 = sim.receber(p, vpFachada, 'pt', chave, doWorker2.parts, doWorker2.kernelSig);
    expect(r2.resultado).toBe(true);
    expect(sim.workerAtivo).toBe(true);
    expect(sim.pedidos).toBe(2);
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(true);
    const camada = buildSheetLayers(p, 'sh_t2', 'pt')!.layers[2]!.parts;
    compararPartes(camada, semWorkerFachada);
    expect(camada.paths.length).toBe(sectionPartsOf(semTerreno, 'fachada_t2', vpFachada, 'pt').paths.length + 1);
  });

  it('(b) tela pronta antes do worker: descarta o resultado sem terreno, repete e desenha com terreno', () => {
    const { p, vpFachada } = cenarioComTerreno();
    expect(assinaturaDoKernelDoDesenho()).toBe(KERNEL_PRONTO);
    definirGerenciadorDoKernel(null);
    const atrasado = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    expect(atrasado.kernelSig).not.toBe(KERNEL_PRONTO);
    definirGerenciadorDoKernel(gerReal);
    expect(assinaturaDoKernelDoDesenho()).toBe(KERNEL_PRONTO);
    const chave = `100|0|${viewportPartsKey(vpFachada, 'pt')}`;
    const sim = new SimuladorDeWorker();
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(true);
    const r1 = sim.receber(p, vpFachada, 'pt', chave, atrasado.parts, atrasado.kernelSig);
    expect(r1.resultado).toBe('assinatura');
    expect(r1.desligou).toBe(false);
    expect(sim.workerAtivo).toBe(true);
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(false);
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(true);
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(false);
    const pronta = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    expect(pronta.kernelSig).toBe(KERNEL_PRONTO);
    const r2 = sim.receber(p, vpFachada, 'pt', chave, pronta.parts, pronta.kernelSig);
    expect(r2.resultado).toBe(true);
    expect(sim.workerAtivo).toBe(true);
    expect(sim.pedidos).toBe(2);
    const camada = buildSheetLayers(p, 'sh_t2', 'pt')!.layers[2]!.parts;
    compararPartes(camada, sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt'));
  });

  it('(c) divergência permanente: desliga após duas recusas prontas e cai no caminho da tela', () => {
    const { p, vpFachada } = cenarioComTerreno();
    const semWorkerFachada = sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt');
    const pronta = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    const chave = `100|0|${viewportPartsKey(vpFachada, 'pt')}`;
    const sim = new SimuladorDeWorker();
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(true);
    const r1 = sim.receber(p, vpFachada, 'pt', chave, pronta.parts, '100000');
    expect(r1.resultado).toBe('assinatura');
    expect(r1.desligou).toBe(false);
    expect(sim.workerAtivo).toBe(true);
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(true);
    const r2 = sim.receber(p, vpFachada, 'pt', chave, pronta.parts, '100000');
    expect(r2.resultado).toBe('assinatura');
    expect(r2.desligou).toBe(true);
    expect(sim.workerAtivo).toBe(false);
    expect(sim.pedidos).toBe(2);
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(false);
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(false);
    const camada = buildSheetLayers(p, 'sh_t2', 'pt')!.layers[2]!.parts;
    compararPartes(camada, semWorkerFachada);
  });

  it('(d) sem laço: uma tentativa por assinatura e só uma confirmação quando as duas pontas já estão prontas', () => {
    const { p, vpFachada } = cenarioComTerreno();
    const pronta = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    const chave = `100|0|${viewportPartsKey(vpFachada, 'pt')}`;
    const sim = new SimuladorDeWorker();
    definirGerenciadorDoKernel(null);
    const sigCarregando = assinaturaDoKernelDoDesenho();
    expect(sigCarregando).not.toBe(KERNEL_PRONTO);
    expect(sim.pedir(chave, sigCarregando)).toBe(true);
    sim.receber(p, vpFachada, 'pt', chave, pronta.parts, KERNEL_PRONTO);
    for (let i = 0; i < 20; i++) expect(sim.pedir(chave, sigCarregando)).toBe(false);
    expect(sim.pedidos).toBe(1);
    definirGerenciadorDoKernel(gerReal);
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(true);
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(false);
    expect(sim.pedidos).toBe(2);
    sim.receber(p, vpFachada, 'pt', chave, pronta.parts, '100000');
    expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(true);
    expect(sim.pedidos).toBe(3);
    for (let i = 0; i < 20; i++) expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(false);
    sim.receber(p, vpFachada, 'pt', chave, pronta.parts, '100000');
    expect(sim.workerAtivo).toBe(false);
    for (let i = 0; i < 20; i++) expect(sim.pedir(chave, KERNEL_PRONTO)).toBe(false);
    expect(sim.pedidos).toBe(3);
  });

  it('kernel desligado nas duas pontas: assinaturas iguais, o resultado é aceito e o worker continua ligado', () => {
    const { p, vpFachada } = cenarioComTerreno();
    definirGerenciadorDoKernel(null);
    const sig = assinaturaDoKernelDoDesenho();
    expect(sig).not.toBe(KERNEL_PRONTO);
    const calc = calcularViewportNoWorker(p, vpFachada, 'pt')!;
    expect(calc.kernelSig).toBe(sig);
    expect(calc.parts.fills.length + calc.parts.paths.length).toBeGreaterThan(0);
    const chave = `100|0|${viewportPartsKey(vpFachada, 'pt')}`;
    const sim = new SimuladorDeWorker();
    expect(sim.pedir(chave, sig)).toBe(true);
    const r = sim.receber(p, vpFachada, 'pt', chave, calc.parts, calc.kernelSig);
    expect(r.resultado).toBe(true);
    expect(sim.workerAtivo).toBe(true);
    expect(sim.pedidos).toBe(1);
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(true);
  });
});
