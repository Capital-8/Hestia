import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  estriboRetangular2D,
  formaTrechosDaBarra,
  migrateProject,
  posicoesComBarrasDoElemento,
  type ArmaduraBarra,
  type PosicaoBarra,
  type Project,
} from '@hestia/model';
import { alturaDaForma, desenharFormaNaCelula } from './formaCelula.ts';
import { desenharDetalheDobramento } from './formaDetalhe.ts';
import { formaDaPosicao, type FormaTrechos } from './formaTrechos.ts';
import { Pincel } from './pincel.ts';
import { larguraTextoMm } from './estilo.ts';

type P3 = [number, number, number];
const barra = (pontos: P3[], bitolaMm = 10, ganchos?: ArmaduraBarra['ganchos']): ArmaduraBarra => ({
  id: 'b',
  papel: 'longitudinal',
  bitolaMm,
  material: 'CA-50',
  pontos,
  comprimentoM: pontos.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pontos[i]![0], p[1] - pontos[i]![1], p[2] - pontos[i]![2]), 0),
  pesoKg: 0,
  ...(ganchos ? { ganchos } : {}),
});

const normalizado = (x: number, y: number): [number, number] => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};

const direcoesDaForma = (f: FormaTrechos): [number, number][] =>
  f.trechos.map((_, k) => normalizado(f.vertices[k + 1]!.x - f.vertices[k]!.x, f.vertices[k + 1]!.y - f.vertices[k]!.y));

/** Compara cada trecho da forma com a direção do mesmo trecho do caminho 3D, projetada num quadro declarado no teste. */
function conferirContraProjecao3D(pontos: P3[], f: FormaTrechos, projetar: (dx: number, dy: number, dz: number) => [number, number]): void {
  expect(f.trechos).toHaveLength(pontos.length - 1);
  const obtidas = direcoesDaForma(f);
  for (let k = 0; k + 1 < pontos.length; k++) {
    const a = pontos[k]!;
    const b = pontos[k + 1]!;
    const [ex, ey] = projetar(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const [enx, eny] = normalizado(ex, ey);
    expect(obtidas[k]![0], `trecho ${k} x`).toBeCloseTo(enx, 5);
    expect(obtidas[k]![1], `trecho ${k} y`).toBeCloseTo(eny, 5);
  }
}

const projecaoElevacaoXZ = (dx: number, _dy: number, dz: number): [number, number] => [dx, dz];
const projecaoPlantaXY = (dx: number, dy: number, _dz: number): [number, number] => [dx, dy];
const projecaoDeitadaXZ = (dx: number, _dy: number, dz: number): [number, number] => [dz, -dx];

function estriboNoPlanoXZ(W: number, H: number, angulo = 135): { b: ArmaduraBarra; f: FormaTrechos; raw: ReturnType<typeof estriboRetangular2D> } {
  const raw = estriboRetangular2D(W, H, 0.0125, 0, angulo, 0.05, 0.0125);
  const pontos = raw.pontos.map((p) => [p.x, 0, p.y] as P3);
  const ganchos: ArmaduraBarra['ganchos'] = raw.ganchos.map((g) => ({ anguloGraus: g.anguloGraus, comprimentoRetoM: g.comprimentoRetoM, raioDobraM: g.raioDobraM }));
  const b = barra(pontos, 5, ganchos);
  const f = formaTrechosDaBarra(b)!;
  return { b, f, raw };
}

function posicaoDaBarra(numero: number, comprimentoCm: number): PosicaoBarra {
  return {
    numero,
    posicao: `N${numero}`,
    chave: `k${numero}`,
    papel: 'estribo',
    bitolaMm: 5,
    material: 'CA-50',
    quantidade: 1,
    quantidadeTotal: 1,
    comprimentoUnitarioM: comprimentoCm / 100,
    comprimentoUnitarioCm: comprimentoCm,
    comprimentoTotalM: comprimentoCm / 100,
    pesoUnitarioKg: 0,
    pesoTotalKg: 0,
    forma: { codigo: 'estriboRetangular', cotas: [], cotasMm: [] },
    chamada: '',
    manual: false,
  };
}

const bbox = (pts: readonly { x: number; y: number }[]): { w: number; h: number; cx: number; cy: number } => {
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

describe('orientação da forma: mesma posição do projeto', () => {
  it('U para cima e U para baixo: as pernas saem para o lado real do caminho 3D', () => {
    const uCima: P3[] = [[-0.3, 0, 0.15], [-0.3, 0, 0], [0.3, 0, 0], [0.3, 0, 0.15]];
    const uBaixo: P3[] = [[-0.3, 0, 0], [-0.3, 0, 0.15], [0.3, 0, 0.15], [0.3, 0, 0]];
    conferirContraProjecao3D(uCima, formaTrechosDaBarra(barra(uCima))!, projecaoElevacaoXZ);
    conferirContraProjecao3D(uBaixo, formaTrechosDaBarra(barra(uBaixo))!, projecaoElevacaoXZ);
    const fCima = formaTrechosDaBarra(barra(uCima))!;
    const fBaixo = formaTrechosDaBarra(barra(uBaixo))!;
    // Pontas (pernas) acima do trecho principal no primeiro; abaixo no segundo.
    expect(fCima.vertices[0]!.y).toBeGreaterThan(fCima.vertices[1]!.y);
    expect(fBaixo.vertices[0]!.y).toBeLessThan(fBaixo.vertices[1]!.y);
  });

  it('L nas duas pontas e Z: pontas e lado esquerdo/direito iguais ao caminho 3D', () => {
    const lDireita: P3[] = [[0, 0, 0], [0.8, 0, 0], [0.8, 0, 0.2]];
    const lEsquerda: P3[] = [[0, 0, 0.2], [0, 0, 0], [0.8, 0, 0]];
    const z: P3[] = [[0, 0, 0.5], [0.5, 0, 0.5], [0.2, 0, 0.1], [0.7, 0, 0.1]];
    conferirContraProjecao3D(lDireita, formaTrechosDaBarra(barra(lDireita))!, projecaoElevacaoXZ);
    conferirContraProjecao3D(lEsquerda, formaTrechosDaBarra(barra(lEsquerda))!, projecaoElevacaoXZ);
    conferirContraProjecao3D(z, formaTrechosDaBarra(barra(z))!, projecaoElevacaoXZ);
  });

  it('barra em planta (sem vertical): usa a direção do desenho em planta', () => {
    const planta: P3[] = [[0, 0, 0], [0.6, 0, 0], [0.6, 0.25, 0]];
    conferirContraProjecao3D(planta, formaTrechosDaBarra(barra(planta))!, projecaoPlantaXY);
  });

  it('arranque: trecho principal vertical deita com o topo do projeto para a direita, sem espelhar', () => {
    const arranque: P3[] = [[0.15, 0, 0], [0, 0, 0], [0, 0, 1], [0.12, 0, 1.1], [0.12, 0, 1.5]];
    const f = formaTrechosDaBarra(barra(arranque))!;
    conferirContraProjecao3D(arranque, f, projecaoDeitadaXZ);
    expect(f.vertices[f.vertices.length - 1]!.x).toBeGreaterThan(f.vertices[0]!.x);
  });

  it('barra inclinada: a inclinação real do caminho 3D é mantida', () => {
    const a = (32 * Math.PI) / 180;
    const inclinada: P3[] = [[0, 0, 0], [0.2, 0, 0], [0.2 + 0.6 * Math.cos(a), 0, 0.6 * Math.sin(a)], [0.2 + 0.6 * Math.cos(a) + 0.2, 0, 0.6 * Math.sin(a)]];
    const f = formaTrechosDaBarra(barra(inclinada))!;
    conferirContraProjecao3D(inclinada, f, projecaoElevacaoXZ);
    const central = direcoesDaForma(f)[1]!;
    expect(Math.abs(central[1])).toBeCloseTo(0.5299, 3);
    expect(Math.abs(central[0])).toBeCloseTo(0.848, 3);
  });

  it('estribo alto fica vertical e estribo largo fica horizontal na forma, na célula e no desenho grande', () => {
    const alto = estriboNoPlanoXZ(0.1, 0.35);
    const largo = estriboNoPlanoXZ(0.45, 0.1);
    expect(alto.f.trechos).toHaveLength(6);
    expect(largo.f.trechos).toHaveLength(6);
    const bAlto = bbox(alto.f.vertices);
    const bLargo = bbox(largo.f.vertices);
    expect(bAlto.h).toBeGreaterThan(bAlto.w);
    expect(bLargo.w).toBeGreaterThan(bLargo.h);
    // Gancho no canto superior direito do caminho 3D (corner 0 do quadro local x-z).
    for (const { f } of [alto, largo]) {
      const v = f.vertices;
      const b = bbox(v);
      const hx = (v[1]!.x + v[5]!.x) / 2;
      const hy = (v[1]!.y + v[5]!.y) / 2;
      expect(hx).toBeGreaterThan(b.cx);
      expect(hy).toBeGreaterThan(b.cy);
    }
    for (const [caso, maisAlto] of [[alto, true], [largo, false]] as const) {
      const pc = new Pincel(1, 'mono');
      desenharFormaNaCelula(pc, caso.f, { x0: 0, y0: 0, x1: 52, y1: alturaDaForma(caso.f) }, 'forma', 'pt');
      const stroke = pc.lista().strokes.find((s) => s.role === 'forma')!;
      const b = bbox(stroke.pts);
      if (maisAlto) expect(b.h).toBeGreaterThan(b.w);
      else expect(b.w).toBeGreaterThan(b.h);

      const pos = posicaoDaBarra(1, caso.f.totalCm);
      const detalhe = desenharDetalheDobramento(pos, caso.b, 'pt', 'mono', false, false, false, 25)!;
      const traco = detalhe.lista.strokes.find((s) => s.role === 'estribo-corte')!;
      const bg = bbox(traco.pts);
      if (maisAlto) expect(bg.h).toBeGreaterThan(bg.w);
      else expect(bg.w).toBeGreaterThan(bg.h);
    }
  });

  it('o gancho do estribo na célula usa o ângulo real da barra', () => {
    const a = estriboNoPlanoXZ(0.1, 0.35, 135);
    const b = estriboNoPlanoXZ(0.1, 0.35, 100);
    const desenhar = (f: FormaTrechos): string => {
      const pc = new Pincel(1, 'mono');
      desenharFormaNaCelula(pc, f, { x0: 0, y0: 0, x1: 52, y1: alturaDaForma(f) }, 'forma', 'pt');
      return JSON.stringify(pc.lista().strokes.map((s) => s.pts));
    };
    expect(desenhar(a.f)).not.toBe(desenhar(b.f));
  });

  it('comprimento da barra reta e ângulo de 9,5° ficam dentro da célula, sem encostar na linha', () => {
    const reta = formaTrechosDaBarra(barra([[0, 0, 0], [7.72, 0, 0]], 8))!;
    const pcR = new Pincel(1, 'mono');
    const hR = alturaDaForma(reta);
    desenharFormaNaCelula(pcR, reta, { x0: 0, y0: 0, x1: 52, y1: hR }, 'forma', 'pt');
    const LR = pcR.lista();
    const labelR = LR.labels.find((l) => l.text === '772')!;
    expect(labelR).toBeTruthy();
    const largR = larguraTextoMm(labelR.text, labelR.papel?.fontMm ?? 2.1);
    expect(labelR.at.x * 1000 - largR / 2).toBeGreaterThan(0);
    expect(labelR.at.x * 1000 + largR / 2).toBeLessThan(52);
    const yBaseR = labelR.at.y * 1000;
    const yTopoR = yBaseR + (labelR.papel?.fontMm ?? 2.1) * 0.8;
    expect(yBaseR).toBeGreaterThanOrEqual(-hR);
    expect(yTopoR).toBeLessThanOrEqual(0);
    const linha = LR.strokes.find((s) => s.role === 'forma')!;
    const yLinha = linha.pts[0]!.y * 1000;
    expect(yBaseR - yLinha).toBeGreaterThan(0.35);

    const t = Math.tan((9.5 * Math.PI) / 180);
    const ramp: P3[] = [[0.15, 0, 0], [0, 0, 0], [0, 0, 0.64], [0.14 * t, 0, 0.78], [0.14 * t, 0, 1.14]];
    const fr = formaTrechosDaBarra(barra(ramp, 12.5))!;
    expect(fr.dobras.some((d) => Math.abs(d.anguloGraus - 9.5) < 0.5)).toBe(true);
    const pc = new Pincel(1, 'mono');
    const h = alturaDaForma(fr);
    desenharFormaNaCelula(pc, fr, { x0: 0, y0: 0, x1: 52, y1: h }, 'forma', 'pt');
    const labels = pc.lista().labels;
    const ang = labels.find((l) => /9[.,]5°/.test(l.text));
    expect(ang).toBeTruthy();
    for (const l of labels) {
      const f = l.papel?.fontMm ?? 2.1;
      const w = larguraTextoMm(l.text, f);
      const x0 = l.at.x * 1000 - w / 2;
      const x1 = l.at.x * 1000 + w / 2;
      const y0 = l.at.y * 1000;
      const y1 = y0 + f * 0.8;
      expect(x0).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(52);
      expect(y0).toBeGreaterThanOrEqual(-h);
      expect(y1).toBeLessThanOrEqual(0);
    }
  });

  it('todas as posições do modelo: zero orientações invertidas', () => {
    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
    const project = migrateProject(bruto) as Project;
    let posicoes = 0;
    const problemas: string[] = [];
    for (const el of Object.values(project.elements) as never[]) {
      for (const { posicao, barra } of posicoesComBarrasDoElemento(project, el)) {
        if (!barra) continue;
        const f = formaDaPosicao(barra, posicao.comprimentoUnitarioCm);
        if (!f) continue;
        posicoes++;
        const id = `${(el as { id?: string }).id} N${posicao.numero}`;
        const vs = f.vertices;
        if (vs.some((q) => !Number.isFinite(q.x) || !Number.isFinite(q.y))) problemas.push(`${id}: vértice inválido`);
        const pts = barra.pontos;
        const ext = [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k]!)) - Math.min(...pts.map((q) => q[k]!)));
        const su = bbox(vs);
        // Barra retangular fechada: o lado maior do projeto fica no mesmo eixo na forma.
        if (f.trechos.length === 6 && f.dobras.length === 5 && ext[2]! > 0.02) {
          const rawAlto = ext[2]! > Math.max(ext[0]!, ext[1]!);
          if (rawAlto && !(su.h > su.w)) problemas.push(`${id}: estribo alto deitado`);
          if (!rawAlto && !rawAlto && ext[2]! < Math.max(ext[0]!, ext[1]!) * 0.95 && !(su.w > su.h)) problemas.push(`${id}: estribo largo em pé`);
        }
        // Barra vertical principal (não fechada): o topo do projeto fica à direita.
        const fechada = f.trechos.length >= 6 && Math.hypot(vs[0]!.x - vs[vs.length - 1]!.x, vs[0]!.y - vs[vs.length - 1]!.y) < Math.hypot(su.w, su.h) * 0.25;
        if (!fechada && ext[2]! > Math.max(ext[0]!, ext[1]!) * 4 && su.w > su.h * 2) {
          const dz = pts[pts.length - 1]![2] - pts[0]![2];
          const dx = vs[vs.length - 1]!.x - vs[0]!.x;
          if (Math.abs(dz) > 1e-6 && Math.sign(dz) !== Math.sign(dx)) problemas.push(`${id}: barra vertical com topo para a esquerda`);
        }
        // U/L deitados no plano vertical (trecho principal horizontal): a perna mantém o sinal vertical real.
        if ((f.trechos.length === 2 || f.trechos.length === 3) && f.dobras.every((d) => Math.abs(d.anguloGraus - 90) < 5)) {
          const normalV = (() => {
            for (let i = 2; i < pts.length; i++) {
              const ax = pts[1]![0] - pts[0]![0], ay = pts[1]![1] - pts[0]![1], az = pts[1]![2] - pts[0]![2];
              const bx = pts[i]![0] - pts[0]![0], by = pts[i]![1] - pts[0]![1], bz = pts[i]![2] - pts[0]![2];
              const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
              if (Math.hypot(cx, cy, cz) > 1e-9) return Math.abs(cz) / Math.hypot(cx, cy, cz);
            }
            return 0;
          })();
          if (normalV < 0.2 && ext[2]! > 0.02 && Math.max(ext[0]!, ext[1]!) > ext[2]!) {
            const yMain = f.trechos.length === 3 ? vs[1]!.y : vs[0]!.y;
            const zMain = pts.reduce((m, q) => (Math.abs(q[0] - pts[0]![0]) + Math.abs(q[1] - pts[0]![1]) > Math.abs(m[0] - pts[0]![0]) + Math.abs(m[1] - pts[0]![1]) ? q : m), pts[0]!)[2]!;
            const pernaY = vs[vs.length - 1]!.y - yMain;
            const pernaZ = pts[pts.length - 1]![2] - zMain;
            if (Math.abs(pernaZ) > 0.05 && Math.abs(pernaY) > 1e-4 && Math.sign(pernaY) !== Math.sign(pernaZ)) problemas.push(`${id}: perna de U/L invertida`);
          }
        }
      }
    }
    // 41 posições de laje com as lajes inteiras; 154 com as lajes divididas pelas vigas (uma delas: barras de L-SUP_5 que
    // entram na viga e dobram, agora que a cota vale pelo topo do concreto). O resto (308) não muda.
    // Somam-se as duas esperas (N3) dos pilares P20 e P21 que nascem sobre viga e as três da viga de chegada da escada (V-B10).
    // P20 e P21 têm arranque nas 6 barras, em L reto e todas iguais: uma posição de arranque por pilar (um pé que sobe
    // um diâmetro para não cruzar outro leva o mesmo comprimento).
    expect(posicoes).toBe(467);
    expect(problemas).toEqual([]);
  });
});
