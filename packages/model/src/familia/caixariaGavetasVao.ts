import { addAfim, afim, avaliarAfim, formatarAfim, idUnico, limparId, scaleAfim, subAfim, type Afim, type CaixaAfim } from './caixariaAfim.ts';
import { linhaCorredica, linhaPuxadorGaveta, pecasCorredica, pecasPuxador, type EscolhaPuxadorTela } from './caixariaFerragensCompilar.ts';
import { ferragensDaGaveta } from './ferragensMoveis.ts';
import {
  ALTURA_FRENTE_INTERNA_BAIXA_MM,
  RECUO_GAVETA_INTERNA_MAX_MM,
  RECUO_GAVETA_INTERNA_PADRAO_MM,
  REGRA_GAVETA_COM_FRENTE,
  REGRA_GAVETA_INTERNA,
  corredicaParaProfundidade,
  pecasDaGaveta,
  profCaixaLegado,
  profCaixaPorCorredica,
  profUtilAfim,
} from './gavetaCaixa.ts';
import type { Ferragem, Peca } from './tipos.ts';
import type { FerragensPadraoCaixaria, PreenchimentoVao, Vao } from './tiposCaixaria.ts';

/*
 * Gavetas de um espaço (preenchimento `gavetas`): a gaveta com frente de sempre e a gaveta INTERNA sem frente (E4). As
 * duas montam as peças pela rotina única `pecasDaGaveta` (`gavetaCaixa.ts`), a mesma da gaveta da fachada.
 */

type PreenchimentoGavetas = Extract<PreenchimentoVao, { tipo: 'gavetas' }>;

/** Retângulo (fórmulas) da frente das gavetas do espaço e o plano y dela. */
export interface FrenteAfim {
  x0: Afim;
  x1: Afim;
  z0: Afim;
  z1: Afim;
  y: string;
}

/** Medidas de referência (mm) usadas só para escolher o nome da corrediça na lista; as peças seguem em fórmulas. */
export interface ReferenciaMm {
  L: number;
  A: number;
  P: number;
  esp: number;
}

function limitarQuantidade(p: PreenchimentoGavetas): { qty: number; gavetoes: number } {
  const qty = Math.max(1, Math.min(24, Math.round(p.quantidade)));
  return { qty, gavetoes: Math.max(0, Math.min(qty, Math.round(p.gavetoes ?? 0))) };
}

/**
 * Gaveta com frente (por espaço): `quantidade` gavetas iguais (peças repetidas) ou, com gavetões, uma peça por gaveta com
 * peso 2 nos gavetões. Corrediça e puxador por gaveta. Profundidade `min(500, útil)`: igual ao que sempre foi.
 */
export function compilarGavetasComFrente(
  vao: Vao,
  caixa: CaixaAfim,
  fr: FrenteAfim,
  p: PreenchimentoGavetas,
  pecas: Peca[],
  ferragens: Ferragem[],
  pecasUsadas: Set<string>,
  ferragensUsadas: Set<string>,
  padrao?: FerragensPadraoCaixaria,
): void {
  const vid = limparId(vao.id);
  const { qty, gavetoes } = limitarQuantidade(p);
  const folga = p.folga ?? 3;
  const regra = REGRA_GAVETA_COM_FRENTE;
  const pw = subAfim(fr.x1, fr.x0);
  const ph = subAfim(fr.z1, fr.z0);
  const profCaixa = profCaixaLegado(profUtilAfim(caixa.y0, caixa.y1));
  const base = { x0: caixa.x0, x1: caixa.x1, y0: caixa.y0, profCaixa };
  const xFrente = formatarAfim(fr.x0, 'L');
  const wFrente = formatarAfim(pw, 'L');
  const x0Str = formatarAfim(caixa.x0, 'L');
  const x1Str = formatarAfim(caixa.x1, 'L');
  const y0Str = formatarAfim(caixa.y0, 'P');
  const efG = ferragensDaGaveta(p, padrao);
  const escolhaG: EscolhaPuxadorTela = { modelo: efG.puxador, sentido: efG.sentido, distancia: efG.distancia, ladoLivre: 'centro' };

  if (gavetoes === 0) {
    const slotH = scaleAfim(ph, 1 / qty);
    const hFrente = subAfim(slotH, afim(0, 0, folga));
    const hCaixa = subAfim(hFrente, afim(0, 0, regra.descontoAlturaMm));
    const slotStr = formatarAfim(slotH, 'A');
    const zBaseFrente = formatarAfim(addAfim(fr.z0, afim(0, 0, folga / 2)), 'A');
    const zBaseCaixa = formatarAfim(addAfim(fr.z0, afim(0, 0, folga / 2 + regra.baseCaixaMm)), 'A');
    const zBaseFundo = formatarAfim(addAfim(fr.z0, afim(0, 0, folga / 2 + regra.baseFundoMm)), 'A');
    const rep = qty > 1 ? String(qty) : undefined;
    const zFrente = rep ? `${zBaseFrente} + (i - 1) * (${slotStr})` : zBaseFrente;
    const zCaixa = rep ? `${zBaseCaixa} + (i - 1) * (${slotStr})` : zBaseCaixa;
    const zFundo = rep ? `${zBaseFundo} + (i - 1) * (${slotStr})` : zBaseFundo;
    pecas.push(
      ...pecasDaGaveta({
        ids: {
          frente: idUnico(`cx_gav_frente_${vid}`, pecasUsadas),
          latE: idUnico(`cx_gav_latE_${vid}`, pecasUsadas),
          latD: idUnico(`cx_gav_latD_${vid}`, pecasUsadas),
          tras: idUnico(`cx_gav_tras_${vid}`, pecasUsadas),
          fundo: idUnico(`cx_gav_fundo_${vid}`, pecasUsadas),
        },
        nomes: { frente: 'Frente de gaveta', latE: 'Lateral esquerda gaveta', latD: 'Lateral direita gaveta', tras: 'Traseira gaveta', fundo: 'Fundo gaveta' },
        grupo: vao.id,
        ...(rep ? { repetir: rep } : {}),
        frente: { x: xFrente, y: fr.y, z: zFrente, w: wFrente, h: formatarAfim(hFrente, 'A') },
        caixa: { ...base, z: zCaixa, h: formatarAfim(hCaixa, 'A'), zFundo },
      }),
    );
    pecas.push(...pecasPuxador(`cx_pux_${vid}`, { x: xFrente, z: zFrente, w: wFrente, h: formatarAfim(hFrente, 'A'), yFace: fr.y }, escolhaG, rep, pecasUsadas));
    pecas.push(...pecasCorredica(`cx_cor_${vid}`, x0Str, x1Str, y0Str, zCaixa, profCaixa, rep, pecasUsadas));
  } else {
    const pesoTotal = qty + gavetoes;
    let offsetPeso = 0;
    for (let k = 0; k < qty; k++) {
      const peso = k < gavetoes ? 2 : 1;
      const zSlot = addAfim(fr.z0, scaleAfim(ph, offsetPeso / pesoTotal));
      const slotH = scaleAfim(ph, peso / pesoTotal);
      const hFrente = subAfim(slotH, afim(0, 0, folga));
      const hCaixa = subAfim(hFrente, afim(0, 0, regra.descontoAlturaMm));
      const zF = addAfim(zSlot, afim(0, 0, folga / 2));
      const zC = addAfim(zF, afim(0, 0, regra.baseCaixaMm));
      const zFd = addAfim(zF, afim(0, 0, regra.baseFundoMm));
      const sufixo = `${vid}_${k + 1}`;
      pecas.push(
        ...pecasDaGaveta({
          ids: {
            frente: idUnico(`cx_gav_frente_${sufixo}`, pecasUsadas),
            latE: idUnico(`cx_gav_latE_${sufixo}`, pecasUsadas),
            latD: idUnico(`cx_gav_latD_${sufixo}`, pecasUsadas),
            tras: idUnico(`cx_gav_tras_${sufixo}`, pecasUsadas),
            fundo: idUnico(`cx_gav_fundo_${sufixo}`, pecasUsadas),
          },
          nomes: {
            frente: `Frente gaveta ${k + 1}`,
            latE: `Lateral esq. gaveta ${k + 1}`,
            latD: `Lateral dir. gaveta ${k + 1}`,
            tras: `Traseira gaveta ${k + 1}`,
            fundo: `Fundo gaveta ${k + 1}`,
          },
          grupo: vao.id,
          frente: { x: xFrente, y: fr.y, z: formatarAfim(zF, 'A'), w: wFrente, h: formatarAfim(hFrente, 'A') },
          caixa: { ...base, z: formatarAfim(zC, 'A'), h: formatarAfim(hCaixa, 'A'), zFundo: formatarAfim(zFd, 'A') },
        }),
      );
      pecas.push(...pecasPuxador(`cx_pux_${sufixo}`, { x: xFrente, z: formatarAfim(zF, 'A'), w: wFrente, h: formatarAfim(hFrente, 'A'), yFace: fr.y }, escolhaG, undefined, pecasUsadas));
      pecas.push(...pecasCorredica(`cx_cor_${sufixo}`, x0Str, x1Str, y0Str, formatarAfim(zC, 'A'), profCaixa, undefined, pecasUsadas));
      offsetPeso += peso;
    }
  }
  ferragens.push(linhaCorredica(`cx_fer_corredica_${vid}`, String(qty), p, padrao, ferragensUsadas));
  const ferG = linhaPuxadorGaveta(`cx_fer_puxador_${vid}`, String(qty), p, padrao, ferragensUsadas);
  if (ferG !== null) ferragens.push(ferG);
}

/** Recuo (mm) da gaveta interna: o pedido, entre 0 e o máximo; sem pedido, o padrão. */
export function recuoDaGavetaInterna(recuo: number | undefined): number {
  if (recuo === undefined || !Number.isFinite(recuo)) return RECUO_GAVETA_INTERNA_PADRAO_MM;
  return Math.max(0, Math.min(RECUO_GAVETA_INTERNA_MAX_MM, recuo));
}

/**
 * Gaveta INTERNA sem frente aparente (atrás de porta, inclusive de correr): `quantidade` caixas empilhadas no espaço, cada
 * uma com laterais, frente interna (alta, ou baixa com `frenteBaixa`), traseira e fundo, recuadas `recuo` mm da frente do
 * espaço (folga para a porta e a dobradiça). Corrediça por gaveta; sem puxador. Profundidade pela corrediça.
 */
export function compilarGavetasInternas(
  vao: Vao,
  caixa: CaixaAfim,
  p: PreenchimentoGavetas,
  pecas: Peca[],
  ferragens: Ferragem[],
  pecasUsadas: Set<string>,
  ferragensUsadas: Set<string>,
  ref?: ReferenciaMm,
  padrao?: FerragensPadraoCaixaria,
): void {
  const vid = limparId(vao.id);
  const { qty, gavetoes } = limitarQuantidade(p);
  const folga = p.folga ?? 3;
  const regra = REGRA_GAVETA_INTERNA;
  const y0 = addAfim(caixa.y0, afim(0, 0, recuoDaGavetaInterna(p.interna?.recuo)));
  const util = profUtilAfim(y0, caixa.y1);
  const profCaixa = profCaixaPorCorredica(util);
  const base = { x0: caixa.x0, x1: caixa.x1, y0, profCaixa };
  const x0Str = formatarAfim(caixa.x0, 'L');
  const x1Str = formatarAfim(caixa.x1, 'L');
  const y0Str = formatarAfim(y0, 'P');
  const hVao = subAfim(caixa.z1, caixa.z0);
  const pesoTotal = qty + gavetoes;
  let offsetPeso = 0;
  for (let k = 0; k < qty; k++) {
    const peso = k < gavetoes ? 2 : 1;
    const zSlot = addAfim(caixa.z0, scaleAfim(hVao, offsetPeso / pesoTotal));
    const hEspaco = subAfim(scaleAfim(hVao, peso / pesoTotal), afim(0, 0, folga));
    const zB = addAfim(zSlot, afim(0, 0, folga / 2));
    const zCaixa = formatarAfim(addAfim(zB, afim(0, 0, regra.baseCaixaMm)), 'A');
    const hCaixa = formatarAfim(subAfim(hEspaco, afim(0, 0, regra.descontoAlturaMm)), 'A');
    const sufixo = `${vid}_${k + 1}`;
    pecas.push(
      ...pecasDaGaveta({
        ids: {
          latE: idUnico(`cx_gav_latE_${sufixo}`, pecasUsadas),
          latD: idUnico(`cx_gav_latD_${sufixo}`, pecasUsadas),
          frenteInterna: idUnico(`cx_gav_fint_${sufixo}`, pecasUsadas),
          tras: idUnico(`cx_gav_tras_${sufixo}`, pecasUsadas),
          fundo: idUnico(`cx_gav_fundo_${sufixo}`, pecasUsadas),
        },
        nomes: {
          latE: `Lateral esq. gaveta interna ${k + 1}`,
          latD: `Lateral dir. gaveta interna ${k + 1}`,
          frenteInterna: `Frente interna gaveta ${k + 1}`,
          tras: `Traseira gaveta interna ${k + 1}`,
          fundo: `Fundo gaveta interna ${k + 1}`,
        },
        grupo: vao.id,
        pontaAVista: true,
        caixa: {
          ...base,
          z: zCaixa,
          h: hCaixa,
          zFundo: formatarAfim(addAfim(zB, afim(0, 0, regra.baseFundoMm)), 'A'),
          frenteInternaH: p.interna?.frenteBaixa === true ? `min(${ALTURA_FRENTE_INTERNA_BAIXA_MM}, ${hCaixa})` : hCaixa,
        },
      }),
    );
    pecas.push(...pecasCorredica(`cx_cor_${sufixo}`, x0Str, x1Str, y0Str, zCaixa, profCaixa, undefined, pecasUsadas));
    offsetPeso += peso;
  }
  const comprimento = ref === undefined ? null : corredicaParaProfundidade(avaliarAfim(util, ref.P, ref.esp));
  const efG = ferragensDaGaveta(p, padrao);
  ferragens.push({
    id: idUnico(`cx_fer_corredica_${vid}`, ferragensUsadas),
    nome: comprimento === null ? 'Corrediça telescópica' : `Corrediça telescópica ${comprimento}`,
    codigo: efG.corredica,
    quantidade: String(qty),
  });
}
