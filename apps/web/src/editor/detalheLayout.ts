import { LIGHT, partsOf, type DesenhoDetalhe, type DetalheElemento, type SheetText, type ViewportParts } from '@hestia/render';

const MARGEM_MM = 12;
const ESPACO_MM = 10;
const FOLGA_CELULA_MM = 4;
const CABECALHO_MM = 10;
const TITULO_MM = 3.2;
const ESCALA_MM = 2.2;
const LARGURA_MIN_COLUNA_MM = 60;

export interface AlcaNoPapel {
  x: number;
  y: number;
  acao: NonNullable<DesenhoDetalhe['alcas']>[number]['acao'];
  /** Milímetros de papel por metro do desenho (para converter o arraste em metros). */
  mmPorM: number;
}

export interface DesenhoNoPapel {
  id: string;
  /** Tipo do desenho (para a lista de partes da aba). */
  tipo: DesenhoDetalhe['tipo'];
  titulo: string;
  textoEscala: string;
  /** Canto inferior esquerdo do desenho na folha virtual (mm, y para cima). */
  x: number;
  y: number;
  w: number;
  h: number;
  coluna: number;
  linha: number;
  alcas?: AlcaNoPapel[];
}

export interface DetalheEmPapel {
  widthMm: number;
  heightMm: number;
  colunas: number;
  linhas: number;
  desenhos: DesenhoNoPapel[];
  /** Lista de desenho convertida para mm de papel e reunida numa só camada (o renderizador 2D já existente a desenha). */
  partes: ViewportParts;
}

interface Medida {
  desenho: DesenhoDetalhe;
  w: number;
  h: number;
  k: number;
}

function medidasDe(desenho: DesenhoDetalhe): Medida {
  const escala = Number.isFinite(desenho.escala) && desenho.escala > 0 ? desenho.escala : 50;
  const k = 1000 / escala;
  const w = Math.max(1, (desenho.caixa.maxX - desenho.caixa.minX) * k);
  const h = Math.max(1, (desenho.caixa.maxY - desenho.caixa.minY) * k);
  return { desenho, w, h, k };
}

function alcasNoPapel(d: DesenhoDetalhe, drawX: number, drawY: number, k: number): AlcaNoPapel[] | undefined {
  if (!d.alcas || d.alcas.length === 0) return undefined;
  return d.alcas.map((a) => ({ x: drawX + (a.x - d.caixa.minX) * k, y: drawY + (a.y - d.caixa.minY) * k, acao: a.acao, mmPorM: k }));
}

function vazio(): ViewportParts {
  return { fills: [], paths: [], texts: [] };
}

/** Caixa de foco, com uma pequena margem, para enquadrar um desenho da lista lateral no palco. */
export function caixaDeFocoDoDesenho(d: Pick<DesenhoNoPapel, 'x' | 'y' | 'w' | 'h'>): { x: number; y: number; w: number; h: number } {
  return { x: d.x - 3, y: d.y - 3, w: d.w + 6, h: d.h + 6 };
}

/**
 * Organiza os desenhos do detalhamento em colunas e linhas de uma folha virtual em mm de papel: cada célula leva
 * título, escala e o desenho na escala própria (convertido pelo mesmo `partsOf` que alimenta a prancha). Função pura:
 * só roda quando o detalhe gerado muda; pan, zoom e redesenho reaproveitam o resultado.
 */
export function layoutDetalheEmPapel(detalhe: DetalheElemento): DetalheEmPapel {
  if (detalhe.composicao && detalhe.desenhos.length > 0 && detalhe.desenhos.every((d) => d.posicao)) return layoutComposicao(detalhe);
  const medidas = detalhe.desenhos.map(medidasDe);
  const n = medidas.length;
  const partes = vazio();
  if (n === 0) return { widthMm: 180, heightMm: 60, colunas: 1, linhas: 0, desenhos: [], partes };

  const colunas = n === 1 ? 1 : n <= 4 ? 2 : Math.min(4, Math.ceil(Math.sqrt(n)));
  const larguraCelula = Math.max(LARGURA_MIN_COLUNA_MM, ...medidas.map((m) => m.w + 2 * FOLGA_CELULA_MM));
  const linhas = Math.ceil(n / colunas);
  const alturasLinha: number[] = [];
  for (let r = 0; r < linhas; r++) {
    const daLinha = medidas.slice(r * colunas, (r + 1) * colunas);
    alturasLinha.push(Math.max(1, ...daLinha.map((m) => m.h)) + CABECALHO_MM + 2 * FOLGA_CELULA_MM);
  }
  const widthMm = 2 * MARGEM_MM + colunas * larguraCelula + (colunas - 1) * ESPACO_MM;
  const heightMm = 2 * MARGEM_MM + alturasLinha.reduce((s, h) => s + h, 0) + (linhas - 1) * ESPACO_MM;

  const desenhos: DesenhoNoPapel[] = [];
  const texts: SheetText[] = [];
  let linhaTopo = heightMm - MARGEM_MM;
  for (let r = 0; r < linhas; r++) {
    const alturaLinha = alturasLinha[r]!;
    for (let c = 0; c < colunas; c++) {
      const i = r * colunas + c;
      const m = medidas[i];
      if (!m) continue;
      const celulaX = MARGEM_MM + c * (larguraCelula + ESPACO_MM);
      const celulaY = linhaTopo - alturaLinha;
      // Moldura discreta da célula: deixa as colunas e linhas visíveis no papel.
      partes.paths.push({
        pts: [
          { x: celulaX, y: celulaY },
          { x: celulaX + larguraCelula, y: celulaY },
          { x: celulaX + larguraCelula, y: linhaTopo },
          { x: celulaX, y: linhaTopo },
        ],
        closed: true,
        widthMm: 0.15,
        color: LIGHT.gridMajor,
      });
      const titulo = m.desenho.titulo || m.desenho.id;
      const escala = m.desenho.textoEscala;
      texts.push({
        at: { x: celulaX + FOLGA_CELULA_MM, y: linhaTopo - 4 },
        text: titulo,
        sizeMm: TITULO_MM,
        rotation: 0,
        center: false,
        color: LIGHT.ink,
      });
      if (escala) {
        texts.push({
          at: { x: celulaX + FOLGA_CELULA_MM, y: linhaTopo - 7.5 },
          text: escala,
          sizeMm: ESCALA_MM,
          rotation: 0,
          center: false,
          color: LIGHT.inkSoft,
        });
      }
      const drawX = celulaX + (larguraCelula - m.w) / 2;
      const drawY = linhaTopo - CABECALHO_MM - FOLGA_CELULA_MM - m.h;
      const minX = m.desenho.caixa.minX;
      const minY = m.desenho.caixa.minY;
      const convertido = partsOf(
        m.desenho.lista,
        (q) => ({ x: drawX + (q.x - minX) * m.k, y: drawY + (q.y - minY) * m.k }),
        LIGHT,
      );
      partes.fills.push(...convertido.fills);
      partes.paths.push(...convertido.paths);
      texts.push(...convertido.texts);
      if (convertido.images?.length) {
        partes.images = [...(partes.images ?? []), ...convertido.images];
      }
      if (convertido.hachuras?.length) {
        partes.hachuras = [...(partes.hachuras ?? []), ...convertido.hachuras];
      }
      desenhos.push({
        id: m.desenho.id,
        tipo: m.desenho.tipo,
        titulo,
        textoEscala: escala,
        x: drawX,
        y: drawY,
        w: m.w,
        h: m.h,
        coluna: c,
        linha: r,
        ...(m.desenho.alcas ? { alcas: alcasNoPapel(m.desenho, drawX, drawY, m.k) } : {}),
      });
    }
    linhaTopo -= alturaLinha + ESPACO_MM;
  }
  partes.texts.push(...texts);
  return { widthMm, heightMm, colunas, linhas, desenhos, partes };
}

const MARGEM_COMPOSICAO_MM = 8;

/**
 * Composição contínua do elemento: um só conjunto, sem molduras de caixa, com cada desenho na `posicao` que o gerador
 * deu (os títulos já vão dentro dos desenhos). A folha virtual é a composição mais uma margem.
 */
function layoutComposicao(detalhe: DetalheElemento): DetalheEmPapel {
  const comp = detalhe.composicao!;
  const widthMm = comp.larguraMm + 2 * MARGEM_COMPOSICAO_MM;
  const heightMm = comp.alturaMm + 2 * MARGEM_COMPOSICAO_MM;
  const partes = vazio();
  const desenhos: DesenhoNoPapel[] = [];
  for (const d of detalhe.desenhos) {
    const m = medidasDe(d);
    const drawX = MARGEM_COMPOSICAO_MM + d.posicao!.x;
    const drawY = MARGEM_COMPOSICAO_MM + d.posicao!.y;
    const { minX, minY } = d.caixa;
    const convertido = partsOf(d.lista, (q) => ({ x: drawX + (q.x - minX) * m.k, y: drawY + (q.y - minY) * m.k }), LIGHT);
    partes.fills.push(...convertido.fills);
    partes.paths.push(...convertido.paths);
    partes.texts.push(...convertido.texts);
    if (convertido.images?.length) partes.images = [...(partes.images ?? []), ...convertido.images];
    if (convertido.hachuras?.length) partes.hachuras = [...(partes.hachuras ?? []), ...convertido.hachuras];
    desenhos.push({ id: d.id, tipo: d.tipo, titulo: d.titulo || d.id, textoEscala: d.textoEscala, x: drawX, y: drawY, w: m.w, h: m.h, coluna: 0, linha: 0, ...(d.alcas ? { alcas: alcasNoPapel(d, drawX, drawY, m.k) } : {}) });
  }
  return { widthMm, heightMm, colunas: 1, linhas: 1, desenhos, partes };
}
