/** Leitura dos BYTES do PDF e do texto do DXF exportados: só o que foi gravado, sem olhar o que se mandou gravar. */

export interface TracoLido {
  /** Espessura em mm de papel. */
  mm: number;
  /** Pontos do traço, em mm. */
  pontos: { x: number; y: number }[];
}

const PT_POR_MM = 72 / 25.4;

/** Fluxos de conteúdo das páginas (as imagens têm outro cabeçalho e ficam de fora). */
function conteudos(pdf: string): string[] {
  const out: string[] = [];
  const cab = /<< \/Length (\d+) >>\nstream\n/g;
  for (let m = cab.exec(pdf); m; m = cab.exec(pdf)) out.push(pdf.slice(cab.lastIndex, cab.lastIndex + Number(m[1])));
  return out;
}

/** Cada operador `S` do PDF com o `w` em vigor. Setas de texto (pontas redondas, `1 J`) não são linhas do desenho. */
export function tracosDoPdf(bytes: Uint8Array): TracoLido[] {
  let texto = '';
  for (let i = 0; i < bytes.length; i += 8192) texto += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const out: TracoLido[] = [];
  for (const fluxo of conteudos(texto)) {
    const pilha: { w: number; ponta: number }[] = [];
    let estado = { w: 1, ponta: 0 };
    let args: string[] = [];
    let pontos: { x: number; y: number }[] = [];
    for (const m of fluxo.matchAll(/\((?:\\.|[^\\)])*\)|\S+/g)) {
      const t = m[0];
      if (t === 'q') pilha.push({ ...estado });
      else if (t === 'Q') estado = pilha.pop() ?? estado;
      else if (t === 'w') estado.w = Number(args.at(-1));
      else if (t === 'J') estado.ponta = Number(args.at(-1));
      else if (t === 'm' || t === 'l') pontos.push({ x: Number(args.at(-2)) / PT_POR_MM, y: Number(args.at(-1)) / PT_POR_MM });
      else if (t === 'S') {
        if (estado.ponta !== 1 && pontos.length >= 2) out.push({ mm: estado.w / PT_POR_MM, pontos });
        pontos = [];
      } else if (t === 'f*' || t === 'n') pontos = [];
      if (/^[A-Za-z*]+$/.test(t)) args = [];
      else args.push(t);
    }
  }
  return out;
}

export interface LinhaDxf {
  /** Espessura em mm: código 370 da entidade ou, na falta, da camada. */
  mm: number;
  /** A entidade não tinha 370 próprio. */
  daCamada: boolean;
  /** Largura desenhada (grupo 40), nas unidades do arquivo; 0 quando a entidade não a tem. */
  largura: number;
  pontos: { x: number; y: number }[];
}

/** 370 negativo ("padrão") vale 0,25 mm, o padrão do formato. */
const emMm = (v: number): number => (v < 0 ? 0.25 : v / 100);

/** Polilinhas e linhas do DXF com a espessura gravada. Coordenadas nas unidades do arquivo. */
export function linhasDoDxf(dxf: string): LinhaDxf[] {
  const l = dxf.split(/\r?\n/);
  const pares: [number, string][] = [];
  for (let i = 0; i + 1 < l.length; i += 2) pares.push([Number(l[i]!.trim()), l[i + 1]!.trim()]);
  const registros: { tipo: string; campos: [number, string][] }[] = [];
  for (const [c, v] of pares) {
    if (c === 0) registros.push({ tipo: v, campos: [] });
    else registros.at(-1)?.campos.push([c, v]);
  }
  const campo = (r: { campos: [number, string][] }, c: number): string | undefined => r.campos.find((x) => x[0] === c)?.[1];
  const camadas = new Map<string, number>();
  for (const r of registros) if (r.tipo === 'LAYER') camadas.set(campo(r, 2) ?? '', Number(campo(r, 370) ?? -3));
  const out: LinhaDxf[] = [];
  let aberta: LinhaDxf | null = null;
  let entidades = false;
  for (const r of registros) {
    if (r.tipo === 'SECTION') entidades = campo(r, 2) === 'ENTITIES';
    if (!entidades) continue;
    const proprio = campo(r, 370);
    const mm = emMm(Number(proprio ?? camadas.get(campo(r, 8) ?? '') ?? -3));
    const daCamada = proprio === undefined;
    const largura = Number(campo(r, r.tipo === 'LWPOLYLINE' ? 43 : 40) ?? 0);
    if (r.tipo === 'POLYLINE') aberta = { mm, daCamada, largura, pontos: [] };
    else if (r.tipo === 'VERTEX') aberta?.pontos.push({ x: Number(campo(r, 10)), y: Number(campo(r, 20)) });
    else if (r.tipo === 'SEQEND') {
      if (aberta) out.push(aberta);
      aberta = null;
    } else if (r.tipo === 'LWPOLYLINE') {
      const xs = r.campos.filter((x) => x[0] === 10);
      const ys = r.campos.filter((x) => x[0] === 20);
      out.push({ mm, daCamada, largura, pontos: xs.map((x, i) => ({ x: Number(x[1]), y: Number(ys[i]?.[1]) })) });
    } else if (r.tipo === 'LINE') {
      out.push({ mm, daCamada, largura: 0, pontos: [{ x: Number(campo(r, 10)), y: Number(campo(r, 20)) }, { x: Number(campo(r, 11)), y: Number(campo(r, 21)) }] });
    }
  }
  return out;
}
