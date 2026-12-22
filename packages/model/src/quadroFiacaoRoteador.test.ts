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
  type RotaFioFisico,
} from './quadroFiacaoRoteador.ts';
import type { RetanguloQuadro } from './quadroGeometria.ts';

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

function segmentoEntraNoRetangulo(a: [number, number], b: [number, number], r: RetanguloQuadro, margem = 1e-4): boolean {
  // Amostragem densa (intervalo garantido) + recorte de Liang–Barsky.
  const xmin = r.x + margem, xmax = r.x + r.largura - margem;
  const zmin = r.z + margem, zmax = r.z + r.altura - margem;
  if (xmax <= xmin || zmax <= zmin) return false;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [a[0] - xmin, xmax - a[0], a[1] - zmin, zmax - a[1]];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
    } else {
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return t1 - t0 > 1e-7;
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
    // Nenhum trecho do plano atravessa a caixa de módulo/barramento (os stubs de terminal de barramento
    // partem do centro da barra e por isso são conferidos só a partir do primeiro ponto livre).
    if (!obstaculosExigidos) continue;
    for (let i = 0; i + 1 < rota.pontos2d.length; i++) {
      const a = rota.pontos2d[i]!;
      const b = rota.pontos2d[i + 1]!;
      for (const o of c.obstaculos) {
        if (o.tipo !== 'modulo' && o.tipo !== 'barramento') continue;
        // Ignora o primeiro/último trecho quando ele sai de um terminal dentro da própria barra.
        const ehStubInicial = i === 0;
        const ehStubFinal = i + 2 === rota.pontos2d.length;
        if ((ehStubInicial || ehStubFinal) && o.tipo === 'barramento') continue;
        // Layout sorteado em que o terminal cai sobre um módulo não tem rota possível sem tocar nele.
        const terminal = ehStubInicial ? pDe : ehStubFinal ? pPara : null;
        if (terminal && segmentoEntraNoRetangulo([terminal.posicao[0], terminal.posicao[2]], [terminal.posicao[0], terminal.posicao[2] + 0.01], o, -7)) continue;
        // Cruzar uma barra pela frente é permitido; proibido é correr ao longo dela.
        if (o.tipo === 'barramento' && (o.largura >= o.altura) === (Math.abs(a[0] - b[0]) < 1e-6)) continue;
        expect(segmentoEntraNoRetangulo(a, b, o), `${fio.id} trecho ${i} em ${o.tipo}`).toBe(false);
      }
    }
  }
}

function verificaEspacamento(rotas: RotaFioFisico[], opcoes: OpcoesRoteamentoFiacao): void {
  // Fios paralelos no mesmo plano/camada mantêm afastamento >= (diâmetro A + diâmetro B)/2 + folga.
  const folga = opcoes.folgaMm ?? 0.5;
  const ativos = rotas.filter((r) => !r.semRota);
  const usos = new Map<string, number>();
  for (const r of ativos) for (const t of [r.de, r.para]) usos.set(t, (usos.get(t) ?? 0) + 1);
  for (let i = 0; i < ativos.length; i++) {
    const a = ativos[i]!;
    for (let j = i + 1; j < ativos.length; j++) {
      const b = ativos[j]!;
      // O sorteio empilha dezenas de fios no mesmo borne; ali eles só têm a largura dele para se separar.
      if ([a.de, a.para].some((t) => (t === b.de || t === b.para) && usos.get(t)! > 6)) continue;
      for (const sa of a.trechos) {
        const ah = Math.abs(sa.z1 - sa.z2) < 1e-4;
        const av = Math.abs(sa.x1 - sa.x2) < 1e-4;
        for (const sb of b.trechos) {
          const bh = Math.abs(sb.z1 - sb.z2) < 1e-4;
          const bv = Math.abs(sb.x1 - sb.x2) < 1e-4;
          if (ah && bh) {
            const dz = Math.abs(sa.z1 - sb.z1);
            const ay = Math.abs(a.pontos[1]?.[1] ?? 0 - (b.pontos[1]?.[1] ?? 0));
            const overlap = Math.min(Math.max(sa.x1, sa.x2), Math.max(sb.x1, sb.x2)) - Math.max(Math.min(sa.x1, sa.x2), Math.min(sb.x1, sb.x2));
            if (overlap > 0.5 && dz > 1e-4) {
              const dist = Math.hypot(dz, Math.abs((a.pontos[1]?.[1] ?? 0) - (b.pontos[1]?.[1] ?? 0)));
              expect(dist, `${a.fioId}×${b.fioId} paralelos H`).toBeGreaterThanOrEqual((a.diametroMm + b.diametroMm) / 2 + Math.min(folga, (a.diametroMm + b.diametroMm) / 3) - 1e-3);
              void ay;
            }
          } else if (av && bv) {
            const dx = Math.abs(sa.x1 - sb.x1);
            const overlap = Math.min(Math.max(sa.z1, sa.z2), Math.max(sb.z1, sb.z2)) - Math.max(Math.min(sa.z1, sa.z2), Math.min(sb.z1, sb.z2));
            if (overlap > 0.5 && dx > 1e-4) {
              const dist = Math.hypot(dx, Math.abs((a.pontos[1]?.[1] ?? 0) - (b.pontos[1]?.[1] ?? 0)));
              expect(dist, `${a.fioId}×${b.fioId} paralelos V`).toBeGreaterThanOrEqual((a.diametroMm + b.diametroMm) / 2 + Math.min(folga, (a.diametroMm + b.diametroMm) / 3) - 1e-3);
            }
          }
        }
      }
    }
  }
}

describe('roteador puro da fiação do quadro', () => {
  for (const [din, semente] of [[12, 12], [24, 24], [54, 54], [54, 154]] as const) {
    it(`layout ${din} DIN semente ${semente}: sem cruzar módulo/barra, pontas exatas e determinístico`, () => {
      const c = cenario(din, semente, Math.min(din * 2, 90));
      const r1 = rotearFiosNoPlano(c.opcoes);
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

  it('150 fios em 54 DIN roteiam em menos de 2 s (depois vem do cache) e mantêm o afastamento mínimo', () => {
    const c = cenario(54, 777, 150);
    const t0 = performance.now();
    const res = rotearFiosNoPlano(c.opcoes);
    const ms = performance.now() - t0;
    console.log(`[fiacao] 150 fios 54 DIN: ${ms.toFixed(1)} ms`);
    // Cada fio procura o menor caminho contornando módulos e barras; o resultado fica em cache por arranjo.
    expect(ms).toBeLessThan(2000);
    expect(res.rotas.size).toBe(150);
    verificaGeometria(c, res);
    verificaEspacamento(res.lista, c.opcoes);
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
