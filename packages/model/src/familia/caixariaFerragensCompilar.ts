import { idUnico } from './caixariaAfim.ts';
import { MATERIAL_PE } from './caixariaPesCompilar.ts';
import { ferragensDaGaveta, ferragensDaPorta, geometriaPuxador, puxadorEhNenhum, type EscolhaFerragensMoveis, type SentidoPuxador } from './ferragensMoveis.ts';
import type { Ferragem, Peca } from './tipos.ts';
import type { FerragensPadraoCaixaria } from './tiposCaixaria.ts';

/*
 * Ferragens com forma no editor (E10). O puxador escolhido vira uma peça `cx_pux_*` — bloco simples de alumínio na
 * face da porta/gaveta, na posição certa (lado livre da porta, centro da gaveta; horizontal ou vertical; distância
 * da borda configurável) — e a corrediça vira um par de peças `cx_cor_*` na folga entre a caixa da gaveta e a
 * lateral. Como os pés (`cx_pe_*`): papel `generica`, material do projeto (`mat_aluminio`), sem chapa, fora do
 * plano de corte. As ferragens da LISTA (`cx_fer_*`) ganham `codigo` com o id do catálogo; `pux_nenhum` tira a
 * linha e a geometria (frente lisa).
 *
 * As fórmulas usam os textos já compilados da frente (x, z, w, h em L/A e esp) e o plano da face yFace: o puxador
 * fica de `yFace - saliência` a `yFace`, encostado na face sem atravessar (a frente também encosta no corpo).
 */

/** Grupo das peças de ferragem na árvore de peças (não entra no grupo do vão nem no das frentes). */
export const GRUPO_FERRAGENS = 'ferragens';
/** Folga (mm) que a geometria deixa entre o puxador e a borda da frente quando a frente é menor que o puxador. */
const MARGEM_FRENTE = 20;

/** Retângulo de uma porta/frente de gaveta em FÓRMULAS (x, w em L; z, h em A; yFace no plano da face externa). */
export interface RectFrenteFormulas {
  x: string;
  z: string;
  w: string;
  h: string;
  yFace: string;
}

/** Onde o puxador fica no sentido da largura: borda livre da porta (esquerda/direita) ou centro (gaveta, correr). */
export type LadoLivre = 'esquerda' | 'direita' | 'centro';

export interface EscolhaPuxadorTela {
  /** Id `pux_…` do catálogo. */
  modelo: string;
  sentido: SentidoPuxador;
  /** mm do eixo do puxador à borda de referência. */
  distancia: number;
  ladoLivre: LadoLivre;
}

const num = (n: number): string => String(Math.round(n * 1000) / 1000);

/** Fórmulas com espaço ou parêntese entram entre parênteses ao serem compostas em outra fórmula. */
const par = (expr: string): string => (/[ ()]/.test(expr.trim()) ? `(${expr})` : expr);

/**
 * Peças de puxador da frente `rect` (uma peça; gavetas repetem com `repetir`). Devolve `[]` para `pux_nenhum`
 * ou tipo sem forma. Nomes de peças vêm do catálogo (`geometriaPuxador`).
 */
export function pecasPuxador(base: string, rect: RectFrenteFormulas, escolha: EscolhaPuxadorTela, repetir?: string, usadas?: Set<string>): Peca[] {
  const geom = geometriaPuxador(escolha.modelo);
  if (geom.tipo === 'nenhum') return [];
  const x = par(rect.x);
  const z = par(rect.z);
  const w = par(rect.w);
  const h = par(rect.h);
  const d = num(escolha.distancia);
  const comp = num(geom.comprimento);
  const sec = num(geom.secao);
  const sal = num(geom.saliencia);
  const y = `${par(rect.yFace)} - ${sal}`;
  const nome = geom.tipo === 'cava' ? 'Puxador cava / perfil' : geom.tipo === 'botao' ? 'Puxador botão' : geom.tipo === 'embutido' ? 'Puxador embutido' : 'Puxador barra';

  let tx: string;
  let tz: string;
  let px: string;
  let pz: string;
  if (geom.tipo === 'cava') {
    // Perfil: tira horizontal no topo da frente, centrada na largura.
    tx = `min(${comp}, ${w})`;
    tz = sec;
    px = `${x} + (${w} - ${tx}) / 2`;
    pz = `${z} + ${h} - ${sec}`;
  } else if (geom.tipo === 'botao') {
    // Botão: bloco quadrado centrado no ponto de pegada (o sentido não muda a forma).
    tx = comp;
    tz = comp;
    px = escolha.ladoLivre === 'centro'
      ? `${x} + (${w} - ${comp}) / 2`
      : escolha.ladoLivre === 'esquerda'
        ? `${x} + ${d} - ${comp} / 2`
        : `${x} + ${w} - ${d} - ${comp} / 2`;
    pz = `${z} + (${h} - ${comp}) / 2`;
  } else if (escolha.sentido === 'horizontal') {
    // Barra / embutido na horizontal: comprimento na largura, distância à borda livre no centro.
    tx = `min(${comp}, ${w} - ${num(MARGEM_FRENTE)})`;
    tz = sec;
    px = escolha.ladoLivre === 'centro'
      ? `${x} + (${w} - ${tx}) / 2`
      : escolha.ladoLivre === 'esquerda'
        ? `${x} + ${d} - ${tx} / 2`
        : `${x} + ${w} - ${d} - ${tx} / 2`;
    pz = `${z} + (${h} - ${sec}) / 2`;
  } else {
    // Barra / embutido na vertical (padrão da porta): comprimento na altura, junto à borda livre.
    tx = sec;
    tz = `min(${comp}, ${h} - ${num(MARGEM_FRENTE)})`;
    px = escolha.ladoLivre === 'centro'
      ? `${x} + (${w} - ${sec}) / 2`
      : escolha.ladoLivre === 'esquerda'
        ? `${x} + ${d} - ${sec} / 2`
        : `${x} + ${w} - ${d} - ${sec} / 2`;
    pz = `${z} + (${h} - ${tz}) / 2`;
  }

  const peca: Peca = {
    id: idUnico(base, usadas ?? new Set<string>()),
    nome,
    papel: 'generica',
    eixo: 'y',
    origem: [px, y, pz],
    tamanho: [tx, tz],
    espessura: sal,
    material: MATERIAL_PE,
    grupo: GRUPO_FERRAGENS,
    ...(repetir !== undefined ? { repetir } : {}),
  };
  return [peca];
}

/**
 * Par de corrediças da caixa de gaveta: blocos na folga entre a lateral da caixa e a lateral do móvel
 * (12 mm de cada lado, 20 mm de altura, encostados no fundo da frente). `repetir` acompanha o das peças da caixa.
 */
export function pecasCorredica(base: string, xEsq: string, xDir: string, y: string, z: string, prof: string, repetir?: string, usadas?: Set<string>): Peca[] {
  const comum = {
    nome: 'Corrediça',
    papel: 'generica' as const,
    eixo: 'z' as const,
    tamanho: ['12', par(prof)] as [string, string],
    espessura: '20',
    material: MATERIAL_PE,
    grupo: GRUPO_FERRAGENS,
    ...(repetir !== undefined ? { repetir } : {}),
  };
  return [
    { id: idUnico(`${base}_e`, usadas ?? new Set<string>()), ...comum, origem: [`${par(xEsq)} + 1`, par(y), par(z)] },
    { id: idUnico(`${base}_d`, usadas ?? new Set<string>()), ...comum, origem: [`${par(xDir)} - 13`, par(y), par(z)] },
  ];
}

/** Linha de puxador da lista de ferragens; `null` quando a escolha é frente lisa (`pux_nenhum`). */
export function linhaPuxador(base: string, quantidade: string, escolha: EscolhaFerragensMoveis | undefined, padrao: FerragensPadraoCaixaria | undefined, usadas: Set<string>): Ferragem | null {
  const modelo = ferragensDaPorta(escolha, padrao).puxador;
  if (puxadorEhNenhum(modelo)) return null;
  return { id: idUnico(base, usadas), nome: 'Puxador', quantidade, codigo: modelo };
}

/** Linha de puxador de gaveta (usa o padrão de gaveta do móvel). */
export function linhaPuxadorGaveta(base: string, quantidade: string, escolha: EscolhaFerragensMoveis | undefined, padrao: FerragensPadraoCaixaria | undefined, usadas: Set<string>): Ferragem | null {
  const modelo = ferragensDaGaveta(escolha, padrao).puxador;
  if (puxadorEhNenhum(modelo)) return null;
  return { id: idUnico(base, usadas), nome: 'Puxador', quantidade, codigo: modelo };
}

/** Linha de corrediça da lista: nome e código do item escolhido (telescópica, oculta, com amortecedor). */
export function linhaCorredica(base: string, quantidade: string, escolha: EscolhaFerragensMoveis | undefined, padrao: FerragensPadraoCaixaria | undefined, usadas: Set<string>): Ferragem {
  const ef = ferragensDaGaveta(escolha, padrao);
  const nome = ef.corredica === 'cor_telescopica_450' || ef.corredica === 'cor_telescopica_amort_450' ? 'Corrediça telescópica' : 'Corrediça';
  return { id: idUnico(base, usadas), nome, quantidade, codigo: ef.corredica };
}
