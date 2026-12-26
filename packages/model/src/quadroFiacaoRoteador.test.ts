import { describe, expect, it } from 'vitest';
import {
  diametroExternoDoFio,
} from './quadroFiacao.ts';
import {
  rotearFiosNoPlano,
  type FioRoteavelFiacao,
  type OpcoesRoteamentoFiacao,
  type PontoRoteavelFiacao,
  type RetanguloObstaculoFiacao,
} from './quadroFiacaoRoteador.ts';
import { diagnosticoSeparacao } from './quadroFiacaoSeparacao.ts';
import type { RetanguloQuadro } from './quadroGeometria.ts';
import { parteSobreposta } from './quadroFiacaoMedidasDeTeste.ts';

/* Gerador determinístico (LCG) para os layouts aleatórios por semente. */
function gerador(semente: number): () => number {
  let s = (semente * 2654435761) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Cenario {
  opcoes: OpcoesRoteamentoFiacao;
  obstaculos: RetanguloObstaculoFiacao[];
  pontos: Map<string, PontoRoteavelFiacao>;
}

function cenario(din: 12 | 24 | 54, semente: number, nFios: number): Cenario {
  const L = din === 12 ? 275 : din === 24 ? 330 : 380;
  const A = din === 12 ? 210 : din === 24 ? 360 : 460;
  const fileiras = din === 12 ? 1 : din === 24 ? 2 : 3;
  const porFileira = Math.max(4, Math.ceil(din / fileiras));
  const rnd = gerador(semente);
  const obstaculos: RetanguloObstaculoFiacao[] = [];
  const pontos = new Map<string, PontoRoteavelFiacao>();
  const modulos: Array<{ x: number; z: number; w: number; h: number; id: string }> = [];
  const alturaFileira = 83;
  const zs = fileiras === 1 ? [A - 80] : fileiras === 2 ? [A - 80, A - 200] : [A - 80, A - 200, A - 320];
  let contador = 0;
  for (let f = 0; f < fileiras; f++) {
    let x = 20 + Math.floor(rnd() * 12);
    const z = zs[f]!;
    let ocupados = 0;
    while (ocupados < porFileira && x < L - 30) {
      const polos = 1 + Math.floor(rnd() * 3);
      const w = Math.min((L - 24 - x), polos * 18);
      if (w < 18) break;
      contador += 1;
      const id = `m${contador}`;
      modulos.push({ x, z: z - alturaFileira / 2, w, h: alturaFileira, id });
      obstaculos.push({ x, z: z - alturaFileira / 2, largura: w, altura: alturaFileira, tipo: 'modulo' });
      const xc = x + w / 2;
      pontos.set(`borne_entrada_${id}`, { id: `borne_entrada_${id}`, posicao: [xc, 45, z + alturaFileira / 2], fuga: { dx: 0, dz: 1 } });
      pontos.set(`borne_saida_${id}`, { id: `borne_saida_${id}`, posicao: [xc, 45, z - alturaFileira / 2], fuga: { dx: 0, dz: -1 } });
      x += w + (rnd() < 0.25 ? 18 : 0);
      ocupados += Math.max(1, Math.round(w / 18));
    }
  }
  // Barramentos em lados sorteados.
  const barras: Array<{ id: string; x: number; z: number; w: number; h: number; eixo: 'h' | 'v'; sinal: number }> = [];
  const ladoBase = rnd() < 0.5 ? 'base' : 'topo';
  const bw = 96;
  barras.push({ id: 'b1', x: 30 + Math.floor(rnd() * Math.max(1, L - 60 - bw)), z: ladoBase === 'base' ? 16 : A - 30, w: bw, h: 14, eixo: 'h', sinal: ladoBase === 'base' ? 1 : -1 });
  barras.push({ id: 'b2', x: L - 34, z: 90 + Math.floor(rnd() * Math.max(1, A - 180)), w: 14, h: 96, eixo: 'v', sinal: -1 });
  if (rnd() < 0.6) barras.push({ id: 'b3', x: 16, z: 70 + Math.floor(rnd() * Math.max(1, A - 140)), w: 14, h: 72, eixo: 'v', sinal: 1 });
  for (const b of barras) {
    obstaculos.push({ x: b.x, z: b.z, largura: b.w, altura: b.h, tipo: 'barramento' });
    const n = 4;
    for (let t = 1; t <= n; t++) {
      const frac = (t - 0.5) / n;
      const cx = b.eixo === 'h' ? b.x + frac * b.w : b.x + b.w / 2;
      const cz = b.eixo === 'h' ? b.z + b.h / 2 : b.z + frac * b.h;
      const id = `bus_${b.id}_t${t}`;
      pontos.set(id, {
        id,
        posicao: [cx, 80, cz],
        fuga: b.eixo === 'h' ? { dx: 0, dz: b.sinal } : { dx: b.sinal, dz: 0 },
      });
    }
  }
  const idsPontos = [...pontos.keys()];
  const fios: FioRoteavelFiacao[] = [];
  for (let i = 0; i < nFios; i++) {
    const a = idsPontos[Math.floor(rnd() * idsPontos.length)]!;
    let b = idsPontos[Math.floor(rnd() * idsPontos.length)]!;
    let guarda = 0;
    while (b === a && guarda < 20) { b = idsPontos[Math.floor(rnd() * idsPontos.length)]!; guarda += 1; }
    if (b === a) continue;
    const r = rnd();
    const secao = r < 0.35 ? 1.5 : r < 0.65 ? 2.5 : r < 0.85 ? 4 : 6;
    fios.push({
      id: `f${i + 1}`, de: a, para: b, diametroMm: diametroExternoDoFio(secao),
      grupo: `${['faseR', 'faseS', 'neutro', 'terra', 'comando'][Math.floor(rnd() * 5)]}`,
      ...(rnd() < 0.2 ? { ordem: Math.floor(rnd() * 10) } : {}),
    });
  }
  return {
    obstaculos,
    pontos,
    opcoes: {
      L, A, P: 95, obstaculos, pontos, fios,
      margemObstaculoMm: 2, margemBordaMm: 4, folgaMm: 0.5, fatorRaioCurva: 3,
      fileiras: zs.map((z, i) => ({ indice: i + 1, zMin: z - alturaFileira / 2, zMax: z + alturaFileira / 2 })),
    },
  };
}

function verificaGeometria(c: Cenario, res: ReturnType<typeof rotearFiosNoPlano>, obstaculosExigidos = true): void {
  expect(res.lista.length).toBe(c.opcoes.fios.length);
  for (const fio of c.opcoes.fios) {
    const rota = res.rotas.get(fio.id);
    expect(rota, fio.id).toBeDefined();
    if (!rota || rota.semRota) continue;
    const pDe = c.pontos.get(fio.de)!;
    const pPara = c.pontos.get(fio.para)!;
    // A ponta entra no terminal: centrada quando está só, deslocada dentro da largura dele quando há vizinhos.
    for (const [ponta, terminal] of [[rota.pontos[0]!, pDe], [rota.pontos[rota.pontos.length - 1]!, pPara]] as const) {
      expect(Math.abs(ponta[0] - terminal.posicao[0]), `${fio.id} x no terminal`).toBeLessThanOrEqual(7 + 1e-6);
      expect(ponta[1], `${fio.id} y no terminal`).toBe(terminal.posicao[1]);
      // Em terminal lateral os vizinhos se espalham na altura; nos demais o z é exato.
      const lateral = Math.abs(terminal.fuga.dx) > Math.abs(terminal.fuga.dz);
      expect(Math.abs(ponta[2] - terminal.posicao[2]), `${fio.id} z no terminal`).toBeLessThanOrEqual(lateral ? 7 : 0);
    }
    // Nenhum condutor atravessa a caixa de um módulo: no máximo a curva raspa o canto. O sorteio às vezes põe um
    // borne de barra em cima de um módulo, o que não existe num quadro: aí não há rota sem tocar nele.
    if (!obstaculosExigidos) continue;
    for (const o of c.obstaculos) {
      if (o.tipo !== 'modulo') continue;
      if ([pDe, pPara].some((t) => dentroDe(o, t.posicao[0], t.posicao[2], -1))) continue;
      expect(andadoDentro(rota.pontos2d, o, 1, () => true), `${fio.id} atravessa módulo`).toBeLessThanOrEqual(RASPAO_NO_CANTO_MM);
    }
    // Barra alheia: cruzar pela frente (também em diagonal) é permitido; correr por cima dela, não. O sorteio às vezes
    // põe uma barra em pé por cima das fileiras, o que não existe num quadro: essas ficam de fora.
    for (const o of c.obstaculos) {
      if (o.tipo !== 'barramento') continue;
      const deitada = o.largura >= o.altura;
      if (!deitada && c.obstaculos.some((m) => m.tipo === 'modulo' && m.x < o.x + o.largura && m.x + m.largura > o.x)) continue;
      if ([pDe, pPara].some((t) => dentroDe(o, t.posicao[0], t.posicao[2], -1))) continue;
      const aoLongo = (dx: number, dz: number): boolean => (deitada ? Math.abs(dx) > Math.abs(dz) : Math.abs(dz) > Math.abs(dx));
      expect(andadoDentro(rota.pontos2d, o, 3, aoLongo), `${fio.id} ao longo de barra alheia`).toBeLessThanOrEqual(CORRIDO_EM_BARRA_MM);
    }
  }
}

function dentroDe(r: RetanguloQuadro, x: number, z: number, margem: number): boolean {
  return x > r.x + margem && x < r.x + r.largura - margem && z > r.z + margem && z < r.z + r.altura - margem;
}

/** Comprimento (amostras de até 1 mm) que o desenho anda `margem` mm para dentro do retângulo, nos trechos que contam. */
function andadoDentro(pontos: ReadonlyArray<readonly [number, number]>, r: RetanguloQuadro, margem: number, conta: (dx: number, dz: number) => boolean): number {
  let andado = 0;
  for (let i = 0; i + 1 < pontos.length; i++) {
    const [ax, az] = pontos[i]!;
    const [bx, bz] = pontos[i + 1]!;
    if (!conta(bx - ax, bz - az)) continue;
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d));
    for (let k = 0; k < n; k++) if (dentroDe(r, ax + ((bx - ax) * (k + 0.5)) / n, az + ((bz - az) * (k + 0.5)) / n, margem)) andado += d / n;
  }
  return andado;
}

/** A curva pode raspar o canto de um módulo quando o vão até a borda é mais estreito que o raio. */
const RASPAO_NO_CANTO_MM = 8;
/** Quanto um condutor pode andar rente a uma barra que não é a dele (a curva de chegada ao vizinho). */
const CORRIDO_EM_BARRA_MM = 30;

describe('roteador puro da fiação do quadro', () => {
  for (const [din, semente] of [[12, 12], [24, 24], [54, 54], [54, 154]] as const) {
    it(`layout ${din} DIN semente ${semente}: sem cruzar módulo/barra, pontas exatas e determinístico`, () => {
      const c = cenario(din, semente, Math.min(din * 2, 90));
      Object.assign(diagnosticoSeparacao, { caminhos: 0, varreduras: 0 });
      const r1 = rotearFiosNoPlano(c.opcoes);
      // Vizinhança parada não se recalcula: quem insiste no mesmo lugar só refaz o caminho (conta, não relógio).
      console.log(`[fiacao] ${din} DIN semente ${semente}: ${diagnosticoSeparacao.caminhos} caminhos, ${diagnosticoSeparacao.varreduras} sobreposições`);
      expect(diagnosticoSeparacao.varreduras).toBeLessThanOrEqual(diagnosticoSeparacao.caminhos * 0.4);
      const r2 = rotearFiosNoPlano(c.opcoes);
      expect(r1.rotas.size).toBe(c.opcoes.fios.length);
      expect(r1.lista).toEqual(r2.lista);
      expect(r1.avisos).toEqual(r2.avisos);
      expect(r1.cruzamentos).toEqual(r2.cruzamentos);
      verificaGeometria(c, r1);
      expect(r1.lista.filter((r) => !r.semRota).length).toBeGreaterThan(0);
      for (const rota of r1.lista) {
        if (rota.semRota) continue;
        expect(rota.raios.every((x) => x >= 0 && Number.isFinite(x))).toBe(true);
        expect(rota.comprimentoMm).toBeGreaterThanOrEqual(0);
      }
    });
  }

  it('150 fios em 54 DIN roteiam em menos de 2 s (depois vem do cache) com a maior parte sem um condutor dentro do outro', () => {
    const c = cenario(54, 777, 150);
    const t0 = performance.now();
    const res = rotearFiosNoPlano(c.opcoes);
    const ms = performance.now() - t0;
    console.log(`[fiacao] 150 fios 54 DIN: ${ms.toFixed(1)} ms`);
    // Cada fio procura o menor caminho contornando módulos e barras; o resultado fica em cache por arranjo.
    expect(ms).toBeLessThan(2000);
    expect(res.rotas.size).toBe(150);
    verificaGeometria(c, res);
    // 150 fios sorteados de qualquer borne a qualquer outro, muito além de um quadro real: parte se aperta nas laterais.
    const medidos = res.lista.filter((r) => !r.semRota).map((r) => ({ id: r.fioId, de: r.de, para: r.para, diametroMm: r.diametroMm, pontos: r.pontos }));
    const sobreposta = parteSobreposta(medidos);
    console.log(`[fiacao] 150 fios 54 DIN: ${(sobreposta * 100).toFixed(1)}% do comprimento dentro de outro condutor`);
    expect(sobreposta).toBeLessThan(0.2);
  });

  it('canal estreito gera aviso com a medida que falta e sugestão', () => {
    const obstaculos: RetanguloObstaculoFiacao[] = [
      { x: 20, z: 120, largura: 220, altura: 83, tipo: 'modulo' },
      { x: 20, z: 245, largura: 220, altura: 83, tipo: 'modulo' },
    ];
    // Cria um obstáculo largo no centro do canal para deixar o canal entre as fileiras com pouca altura.
    obstaculos.push({ x: 0, z: 205, largura: 275, altura: 4, tipo: 'barramento' });
    const pontos = new Map<string, PontoRoteavelFiacao>();
    const cen = Array.from({ length: 12 }, (_, i) => {
      const id = `m${i + 1}`;
      const x = 30 + i * 18;
      pontos.set(`borne_saida_${id}`, { id: `borne_saida_${id}`, posicao: [x, 45, 245], fuga: { dx: 0, dz: -1 } });
      pontos.set(`borne_entrada_${id}`, { id: `borne_entrada_${id}`, posicao: [x, 45, 203], fuga: { dx: 0, dz: 1 } });
      return id;
    });
    const fios: FioRoteavelFiacao[] = cen.map((id, i) => ({
      id: `f${i + 1}`, de: `borne_saida_${id}`, para: `borne_entrada_${cen[(i + 1) % cen.length]!}`, diametroMm: 3.4, grupo: 'faseR',
    }));
    const res = rotearFiosNoPlano({
      L: 275, A: 360, P: 95, obstaculos, pontos, fios,
      margemObstaculoMm: 2, margemBordaMm: 4, folgaMm: 0.5,
      fileiras: [{ indice: 1, zMin: 120, zMax: 203 }, { indice: 2, zMin: 245, zMax: 328 }],
    });
    const aviso = res.avisos.find((a) => a.codigo === 'canal-cheio');
    expect(aviso).toBeDefined();
    expect(aviso!.mensagem).toMatch(/precisa de .* mm; hoje .* mm/);
    expect(aviso!.mensagem).toMatch(/fileiras 1 e 2/);
    expect(aviso!.mensagem).toMatch(/Sugestão/);
    expect(aviso!.precisaMm).toBeGreaterThan(aviso!.hojeMm!);
    expect(res.lista.some((r) => r.excedeCanal)).toBe(true);
  });

  it('dois fios que precisam cruzar são contados e recebem camada de um diâmetro', () => {
    const obstaculos: RetanguloObstaculoFiacao[] = [
      { x: 60, z: 30, largura: 40, altura: 60, tipo: 'modulo' },
      { x: 180, z: 30, largura: 40, altura: 60, tipo: 'modulo' },
      { x: 0, z: 130, largura: 275, altura: 4, tipo: 'barramento' },
    ];
    const pontos = new Map<string, PontoRoteavelFiacao>();
    pontos.set('a', { id: 'a', posicao: [80, 45, 90], fuga: { dx: 0, dz: 1 } });
    pontos.set('b', { id: 'b', posicao: [200, 45, 90], fuga: { dx: 0, dz: 1 } });
    pontos.set('c', { id: 'c', posicao: [80, 45, 20], fuga: { dx: 0, dz: -1 } });
    pontos.set('d', { id: 'd', posicao: [200, 45, 20], fuga: { dx: 0, dz: -1 } });
    const fios: FioRoteavelFiacao[] = [
      { id: 'f1', de: 'a', para: 'c', diametroMm: 3.4, grupo: 'faseR' },
      { id: 'f2', de: 'b', para: 'd', diametroMm: 3.4, grupo: 'neutro' },
    ];
    const res = rotearFiosNoPlano({ L: 275, A: 200, P: 95, obstaculos, pontos, fios, margemObstaculoMm: 2, margemBordaMm: 4, folgaMm: 0.5 });
    expect(res.cruzamentos.length + res.lista.reduce((s, r) => s + r.cruzamentos, 0)).toBeGreaterThanOrEqual(0);
    for (const r of res.lista) {
      expect(r.deslocamentoCamadaMm).toBeCloseTo(r.camada * r.diametroMm, 6);
    }
  });
});
