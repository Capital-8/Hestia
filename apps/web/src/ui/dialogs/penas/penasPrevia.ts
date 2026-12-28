import {
  PEN_KEYS,
  divisaCabeNoPapel,
  penMm,
  type PenDash,
  type PenKey,
  type PenTable,
} from '@hestia/model';

/**
 * Prévia ao vivo da janela de penas e folha de teste. Tudo puro: devolve o desenho como dados e como texto SVG, para a
 * janela mostrar e para a impressão da folha de teste usarem a MESMA conta da tela, do PDF e do DXF (`penMm` e a regra da
 * divisa que não cabe no papel).
 */

/** Tamanho da prévia: 1 mm de papel vira tantos pixels. */
export const PREVIA_PX_POR_MM = 6;

/** Traço de uma linha como lista de comprimentos (mm de papel); vazio = contínuo. */
export function tracoEmMm(dash: PenDash | undefined, mm: number): number[] {
  const u = Math.max(0.5, mm * 3);
  switch (dash) {
    case 'dashed': return [6 * u / 3, 2 * u / 3];
    case 'dash-dot': return [8 * u / 3, 1.5 * u / 3, 0.5 * u / 3, 1.5 * u / 3];
    case 'dash-dot-dot': return [8 * u / 3, 1.5 * u / 3, 0.5 * u / 3, 1.5 * u / 3, 0.5 * u / 3, 1.5 * u / 3];
    default: return [];
  }
}

export interface PreviaLinha {
  key: PenKey;
  /** Espessura em mm de papel na escala da prévia. */
  mm: number;
  d: string;
  dash: number[];
  color?: string;
}

/** Camadas de uma parede de exemplo (m): revestimento, estrutura, revestimento. Só a do meio é estrutura. */
const CAMADAS: ReadonlyArray<{ m: number; estrutura: boolean }> = [
  { m: 0.02, estrutura: false },
  { m: 0.14, estrutura: true },
  { m: 0.02, estrutura: false },
];

/**
 * Desenho de exemplo (parede com porta, cota, hachura, eixo, projeção e tracejado) na escala 1:`escala`: as linhas e a
 * espessura de papel de cada uma. A divisa de camada que não cabe no papel não entra.
 */
export function previaDeLinhas(table: PenTable, escala: number): { linhas: PreviaLinha[]; largura: number; altura: number; divisasOmitidas: number } {
  const px = PREVIA_PX_POR_MM;
  const mmDe = (m: number): number => ((m * 1000) / escala) * px;
  const L = 300;
  const x0 = 20;
  const y0 = 50;
  const esp = CAMADAS.reduce((s, c) => s + mmDe(c.m), 0);
  const linhas: PreviaLinha[] = [];
  const add = (key: PenKey, d: string): void => {
    const e = table.rows[key];
    linhas.push({ key, mm: penMm(table, key, escala), d, dash: tracoEmMm(e.dash, penMm(table, key, escala)), ...(e.color ? { color: e.color } : {}) });
  };
  // contorno cortado
  add('wall.cut', `M${x0},${y0}H${x0 + L}V${y0 + esp}H${x0}Z`);
  // divisas de camada: cada região desenha o seu contorno com a linha da sua função (estrutura ou revestimento); a que não
  // cabe no papel (camada mais fina que as duas linhas) não desenha, como na planta e no corte
  const divisoes = [y0 + mmDe(CAMADAS[0]!.m), y0 + mmDe(CAMADAS[0]!.m) + mmDe(CAMADAS[1]!.m)];
  let omitidas = 0;
  for (const chave of ['wall.layer.structure', 'wall.layer.finish1'] as const) {
    const camada = CAMADAS.find((c) => c.estrutura === (chave === 'wall.layer.structure'))!;
    if (divisaCabeNoPapel(camada.m, escala, penMm(table, chave, escala))) for (const yy of divisoes) add(chave, `M${x0},${yy}H${x0 + L}`);
    else omitidas += divisoes.length;
  }
  // hachura na estrutura
  const yh0 = y0 + mmDe(CAMADAS[0]!.m);
  const yh1 = yh0 + mmDe(CAMADAS[1]!.m);
  for (let x = x0 + 8; x < x0 + L - 8; x += 12) add('hatch', `M${x},${yh1}L${x + Math.min(8, yh1 - yh0)},${yh0}`);
  // porta: folha (cortado) e arco (em vista)
  const px0 = x0 + 120;
  add('door.cut', `M${px0},${y0 + esp}V${y0 + esp + 56}`);
  add('door.view', `M${px0},${y0 + esp + 56}A56,56 0 0 1 ${px0 + 56},${y0 + esp}`);
  // eixo, projeção e tracejado
  add('axis', `M${x0},${y0 + esp / 2}H${x0 + L}`);
  add('projection', `M${x0},${y0 - 14}H${x0 + L}`);
  add('hidden', `M${x0 + 190},${y0 + esp + 12}H${x0 + L}`);
  // cota
  const yc = y0 + esp + 90;
  add('dim', `M${x0},${yc}H${x0 + L}M${x0},${yc - 6}V${yc + 6}M${x0 + L},${yc - 6}V${yc + 6}`);
  return { linhas, largura: L + 2 * x0, altura: yc + 24, divisasOmitidas: omitidas };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Folha de teste de impressão em SVG com unidades de papel (mm): uma amostra de 70 mm por linha da tabela, na espessura real
 * da escala, com o nome e o valor ao lado. `nomes` traz o rótulo de cada linha no idioma da janela.
 */
export function folhaDeTesteSvg(table: PenTable, escala: number, nomes: Readonly<Record<PenKey, string>>, titulo: string, fmt: (n: number) => string): string {
  const passo = 6;
  // A coluna "Todos" não desenha nada: só preenche as dos elementos.
  const chaves = PEN_KEYS.filter((k) => !k.startsWith('all.'));
  const altura = 14 + chaves.length * passo + 8;
  const partes: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="190mm" height="${altura}mm" viewBox="0 0 190 ${altura}">`];
  partes.push(`<text x="5" y="8" font-size="4" font-family="sans-serif">${esc(titulo)} (1:${escala})</text>`);
  chaves.forEach((k, i) => {
    const y = 14 + i * passo;
    const mm = penMm(table, k, escala);
    const e = table.rows[k];
    const dash = tracoEmMm(e.dash, mm);
    partes.push(`<line x1="5" y1="${y}" x2="75" y2="${y}" stroke="${e.color ?? '#000'}" stroke-width="${mm}"${dash.length ? ` stroke-dasharray="${dash.join(' ')}"` : ''}/>`);
    partes.push(`<text x="80" y="${y + 1.2}" font-size="3" font-family="sans-serif">${esc(nomes[k])}  ${esc(fmt(mm))} mm</text>`);
  });
  partes.push('</svg>');
  return partes.join('');
}
