// Elementos de composição: entrada, painel de destaque, cobertura, volumetria, vidro alvo, hierarquia.
import {
  FACES, FACE_OPOSTA, ENTRADA_PREFERENCIA, PADRAO_RAZAO_VIDRO, PADRAO_FATOR_PAPEL, RIQUEZA_PAPEL,
  PADRAO_PLATIBANDA_ALTURA, PADRAO_RECUO_VOLUME, ID_JANELA_MEIA_LARGURA, PADRAO_JANELA_MEIA_LARGURA,
  valorOu, arredonda, CASAS_RAZAO,
} from './constantes.js';
import { papelDaFace } from './estilo.js';

/** Hierarquia por face: papel e riqueza (rua > lateral > fundos). */
export function elementosHierarquia(porFace, faceRua) {
  return Object.keys(porFace).sort().map((face) => {
    const papel = papelDaFace(face, faceRua);
    return { tipo: 'hierarquia', grupo: 'ritmo', face, papel, riqueza: RIQUEZA_PAPEL[papel], eixos: porFace[face].eixos.map((e) => e.id) };
  });
}

/** Razão alvo de vidro por face; face oeste real limitada por fachada.vidro_max_oeste. */
export function elementosVidro(densidade, porFace, faceRua, regras) {
  const base = valorOu(regras, `fachada.vidro_razao.${densidade}`, PADRAO_RAZAO_VIDRO[densidade]);
  return Object.keys(porFace).sort().map((face) => {
    const papel = papelDaFace(face, faceRua);
    let razao = base * valorOu(regras, `fachada.vidro_fator.${papel}`, PADRAO_FATOR_PAPEL[papel]);
    let limitada = false;
    if (face === 'O') {
      const max = regras.valor('fachada.vidro_max_oeste');
      if (razao > max) { razao = max; limitada = true; }
    }
    return { tipo: 'vidro_alvo', grupo: 'densidade', face, papel, razao: Math.round(razao * CASAS_RAZAO) / CASAS_RAZAO, limitada_por_regra: limitada };
  });
}

/** Escolhe o cômodo e a posição da porta de entrada na face da rua, térreo. */
export function elementoEntrada(layout, porFace, faceRua, regras) {
  const info = porFace[faceRua];
  if (!info || !layout.pavimentos.length) return null;
  const terreo = Math.min(...layout.pavimentos.map((p) => p.indice));
  const cands = info.trechos.filter((t) => t.pav === terreo && t.comodo.tipo !== 'escada');
  if (!cands.length) return null;
  const rank = (t) => { const i = ENTRADA_PREFERENCIA.indexOf(t.comodo.tipo); return i < 0 ? ENTRADA_PREFERENCIA.length : i; };
  cands.sort((a, b) => rank(a) - rank(b) || (b.fim - b.ini) - (a.fim - a.ini) || a.ini - b.ini);
  const t = cands[0];
  const centro = (t.ini + t.fim) / 2;
  const folga = regras.valor('porta.folga_canto');
  const meiaPorta = regras.valor('porta.largura_min') / 2 + folga;
  const meiaJanela = valorOu(regras, ID_JANELA_MEIA_LARGURA, PADRAO_JANELA_MEIA_LARGURA);
  const dentro = info.eixos.filter((e) => e.posicao >= t.ini && e.posicao <= t.fim)
    .sort((a, b) => Math.abs(a.posicao - centro) - Math.abs(b.posicao - centro));
  const eixo = dentro[0] ?? null;
  let pos = centro;
  if (eixo) {
    // A porta ocupa o lado do trecho com mais folga em relação à janela do eixo.
    const esq = [t.ini + meiaPorta, eixo.posicao - meiaJanela - meiaPorta];
    const dir = [eixo.posicao + meiaJanela + meiaPorta, t.fim - meiaPorta];
    const lados = [esq, dir].filter(([a, b]) => b >= a).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
    if (lados.length) pos = (lados[0][0] + lados[0][1]) / 2;
  }
  return {
    tipo: 'entrada', grupo: 'entrada', face: faceRua, comodo: t.comodo.id, pavimento: terreo,
    posicao: arredonda(pos), eixo_proximo: eixo?.id ?? null, trecho: [arredonda(t.ini), arredonda(t.fim)],
  };
}

/** Painel de material de destaque na face da rua, sobre o volume da entrada. */
export function elementoPainelDestaque(material, entrada, volumetria) {
  if (material === 'nenhum' || !entrada) return null;
  return {
    tipo: 'painel_destaque', grupo: 'material_destaque', face: entrada.face, material,
    alvo: volumetria === 'dois_volumes' ? 'volume_entrada' : 'trecho_entrada',
    de: entrada.trecho[0], ate: entrada.trecho[1], centro: entrada.posicao,
  };
}

/** Elemento de topo por face externa. */
export function elementosCobertura(cobertura, porFace, regras) {
  return Object.keys(porFace).sort().map((face) => {
    const el = { tipo: cobertura, grupo: 'cobertura', face };
    if (cobertura === 'platibanda') el.altura = valorOu(regras, 'fachada.platibanda_altura', PADRAO_PLATIBANDA_ALTURA);
    return el;
  });
}

/** Instrução de recuo (v1 só registra; não altera paredes). */
export function elementoVolumetria(volumetria, faceRua, porFace, regras) {
  if (volumetria === 'caixa' || !porFace[faceRua]) return null;
  return {
    tipo: volumetria, grupo: 'volumetria', face: faceRua,
    recuo: valorOu(regras, `fachada.recuo.${volumetria}`, PADRAO_RECUO_VOLUME[volumetria]),
    aplicado_na_geometria: false,
  };
}

export { FACES, FACE_OPOSTA };
