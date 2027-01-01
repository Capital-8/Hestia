import type { MalhaControle } from '../../obra/packages/model/src/familia/malhaEditavel.ts';
import { limitar, suave } from '../../obra/packages/model/src/familia/estofadoSimulacaoBase.ts';

/*
 * Edredom da cama da Biblioteca: malha congelada, gerada uma vez na carga, como a colcha e o travesseiro. É um pano grosso que
 * cobre o colchão, dobra em curva larga na borda, cai pelos dois lados e pelo pé e termina em barra ondulada. As dobras nascem
 * na borda e crescem até a barra; no canto do pé o pano sobrando vira uma prega maior. Medidas em metros.
 */

export interface OpcoesEdredom {
  /** Tamanho por fora do edredom na cama (largura e comprimento em planta). */
  largura: number;
  comprimento: number;
  /** Altura da barra até o ponto mais alto. */
  queda: number;
  espessura: number;
  /** Raio da curva na borda do colchão. */
  raio: number;
  /** Quanto as dobras avançam na barra. */
  dobra: number;
  /** Também cai pelo pé da cama (falso no virado do lençol, que só cai pelos lados). */
  caiNoPe: boolean;
  /** Distância do pé onde o pano começa: faz as dobras do virado acompanharem as do edredom de baixo. */
  inicio?: number;
}

type P3 = [number, number, number];
const DIV_CURVA = 5;
const DIV_QUEDA = 5;

/** Distâncias ao longo do pano, da borda reta do topo até a barra: pontos juntos na curva, soltos na queda. */
function passosDaQueda(o: OpcoesEdredom): number[] {
  const arco = (o.raio * Math.PI) / 2;
  const reta = o.queda - o.raio;
  return [
    ...Array.from({ length: DIV_CURVA }, (_, k) => (arco * (k + 1)) / DIV_CURVA),
    ...Array.from({ length: DIV_QUEDA }, (_, k) => arco + (reta * (k + 1)) / DIV_QUEDA),
  ];
}

/** Ondulação da barra ao longo do perímetro `t`: três ondas de passos diferentes, para não ficar repetida. De 0 a 1. */
const onda = (t: number): number =>
  0.5 + 0.3 * Math.sin(t * 21.3 + 0.7) + 0.14 * Math.sin(t * 34.1 + 2.1) + 0.06 * Math.sin(t * 8.7 + 4.2);

/** Ponto do pano para a posição (`u`, `v`) do pano aberto; `dentro` recua a face de baixo pela espessura. */
function ponto(o: OpcoesEdredom, u: number, v: number, dentro: number): P3 {
  const meio = o.largura / 2 - o.raio - o.dobra;
  const pe = o.caiNoPe ? o.raio + o.dobra : 0;
  const du = Math.max(0, Math.abs(u) - meio);
  const dv = Math.max(0, pe - v);
  const ladoU = u < 0 ? -1 : 1;
  // No canto o caminho pelo pano é o maior dos dois lados: a barra fica nivelada, só um pouco mais baixa na ponta.
  const d = Math.max(du, dv);
  const h = Math.hypot(du, dv) || 1;
  const canto = du > 0 && dv > 0 ? (2 * Math.min(du, dv)) / (du + dv) : 0;
  const nx = (du / h) * ladoU;
  const ny = -dv / h;
  const arco = (o.raio * Math.PI) / 2;
  const a = Math.min(d, arco) / o.raio;
  const r = o.raio - dentro;
  const cai = Math.max(0, d - arco);
  const fim = suave(-o.raio * 0.6, o.queda - o.raio, d - arco);
  const y = v + (o.inicio ?? 0);
  const t = du > 0 && dv === 0 ? y + 1.3 * ladoU : u * 1.07 + 0.4;
  const avanca = o.dobra * fim * limitar(canto > 0 ? 0.35 + 0.65 * canto * canto + 0.25 * onda(t) : onda(t), 0, 1);
  // Relevo do topo sempre para cima, de 0 a 12 mm, para o colchão não aparecer.
  const topo = 0.006 + 0.004 * Math.sin(u * 5.1 + y * 2.3) * Math.cos(y * 4.3 - 0.8) + 0.002 * Math.sin(u * 12 - y * 9) * Math.cos(y * 7);
  const some = 1 - Math.min(1, d / arco);
  const fora = r * Math.sin(a) + avanca;
  return [
    ladoU * Math.min(Math.abs(u), meio) + nx * fora,
    Math.max(v, pe) + ny * fora,
    o.queda - o.raio + r * Math.cos(a) - cai * (1 + 0.05 * canto) + topo * some,
  ];
}

const intervalos = (de: number, ate: number, n: number): number[] => Array.from({ length: n + 1 }, (_, k) => de + ((ate - de) * k) / n);

/** Malha fechada do edredom, normalizada pela própria caixa (x = largura, y = 0 no pé, z = 0 na barra). */
export function malhaEdredom(o: OpcoesEdredom): MalhaControle {
  const queda = passosDaQueda(o);
  const meio = o.largura / 2 - o.raio - o.dobra;
  const pe = o.caiNoPe ? o.raio + o.dobra : 0;
  const us = [...[...queda].reverse().map((q) => -meio - q), ...intervalos(-meio, meio, 16), ...queda.map((q) => meio + q)];
  const nv0 = Math.max(4, Math.round((o.comprimento - pe) / 0.045));
  const vs = [...(o.caiNoPe ? [...queda].reverse().map((q) => pe - q) : []), ...intervalos(pe, o.comprimento, nv0)];
  const nu = us.length;
  const nv = vs.length;
  const pontos: P3[] = [];
  for (const dentro of [0, o.espessura]) for (const v of vs) for (const u of us) pontos.push(ponto(o, u, v, dentro));
  const n = nu * nv;
  const faces: number[][] = [];
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu - 1; i++) {
      const a = j * nu + i;
      faces.push([a, a + 1, a + nu + 1, a + nu], [n + a, n + a + nu, n + a + nu + 1, n + a + 1]);
    }
  }
  // Barra: fecha a face de cima com a de baixo em toda a volta.
  const volta = [
    ...Array.from({ length: nu - 1 }, (_, i) => i),
    ...Array.from({ length: nv - 1 }, (_, j) => j * nu + nu - 1),
    ...Array.from({ length: nu - 1 }, (_, i) => n - 1 - i),
    ...Array.from({ length: nv - 1 }, (_, j) => (nv - 1 - j) * nu),
  ];
  volta.forEach((a, k) => {
    const b = volta[(k + 1) % volta.length]!;
    faces.push([b, a, n + a, n + b]);
  });
  const min = [0, 1, 2].map((k) => Math.min(...pontos.map((p) => p[k]!)));
  const max = [0, 1, 2].map((k) => Math.max(...pontos.map((p) => p[k]!)));
  return { vertices: pontos.flatMap((p) => p.map((c, k) => Number(((c - min[k]!) / (max[k]! - min[k]!)).toFixed(5)))), faces };
}
