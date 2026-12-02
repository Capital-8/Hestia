// Módulo de escadas: preenche `layout.escadas` a partir dos vazios `tipo: "escada"` reservados
// pelo motor de layout. Puro e determinístico; não altera comodos/paredes/aberturas.
//
// Convenção: `comprimento` = (n-1)*piso (corrida em planta). O patamar de chegada fica à parte
// (`patamar`) e não entra no comprimento; a escada encosta na borda de partida do vazio.
import { retDoComodo, sobrepos, TOL } from './geometria.js';
import { escolherDirecao } from './direcao.js';
import { vaziosCoincidem } from './verificacao.js';

/** Razão patamar de chegada / largura quando a regra ainda não está no JSON. */
export const PATAMAR_RAZAO_LARGURA_PADRAO = 1; // TODO regra: escada.patamar_razao_largura
/** Espessura de parede usada como folga de vizinhança se o layout não tem paredes. */
const ID_ESPESSURA_EXTERNA = 'estrutura.espessura_externa';

const area = (a, b) => Math.max(0, sobrepos(a.x0, a.x1, b.x0, b.x1)) * Math.max(0, sobrepos(a.y0, a.y1, b.y0, b.y1));

/**
 * @returns {{ layout: object, avisos: {regra:string, mensagem:string}[] }}
 */
export function colocarEscadasComRelatorio(layout, brief, regras) {
  const saida = structuredClone(layout);
  const avisos = [];
  saida.escadas = [];
  const pavs = [...saida.pavimentos].sort((a, b) => a.indice - b.indice);
  if (pavs.length < 2) return { layout: saida, avisos };

  const lim = {
    espelhoMax: regras.valor('escada.espelho_max'),
    pisoMin: regras.valor('escada.piso_min'),
    blondelMin: regras.valor('escada.blondel_min'),
    blondelMax: regras.valor('escada.blondel_max'),
  };
  const largura = regras.valor('escada.largura_min');
  const alturaLivreMin = regras.valor('escada.altura_livre_min');
  const portaMin = regras.valor('porta.largura_min');
  const razaoPatamar = regras.tem?.('escada.patamar_razao_largura') ? regras.valor('escada.patamar_razao_largura') : PATAMAR_RAZAO_LARGURA_PADRAO;
  const gap = saida.paredes.reduce((m, w) => Math.max(m, w.espessura), 0) || regras.valor(ID_ESPESSURA_EXTERNA);
  const vazios = (pav) => saida.comodos.filter((c) => c.tipo === 'escada' && c.pavimento === pav).sort((a, b) => a.id.localeCompare(b.id));

  for (let i = 0; i + 1 < pavs.length; i += 1) {
    const pd = pavs[i];
    const pp = pavs[i + 1];
    const inferiores = vazios(pd.indice);
    if (!inferiores.length) continue;
    const superiores = vazios(pp.indice);
    const usados = new Set();
    for (const vd of inferiores) {
      const rd = retDoComodo(vd);
      // vazio superior: o de maior sobreposição ainda não usado
      let vp = null;
      let melhor = -1;
      for (const c of superiores) {
        if (usados.has(c.id)) continue;
        const a = area(rd, retDoComodo(c));
        if (a > melhor) { melhor = a; vp = c; }
      }
      if (vp) usados.add(vp.id);
      const rp = vp ? retDoComodo(vp) : null;
      if (!vp) {
        avisos.push({ regra: 'escada.encontro_pavimentos', mensagem: `Não há vazio de escada no pavimento ${pp.indice} para encontrar o do pavimento ${pd.indice} (${vd.id}); usado só o vazio inferior.` });
      } else if (!vaziosCoincidem(rd, rp)) {
        avisos.push({ regra: 'escada.encontro_pavimentos', mensagem: `Os vazios ${vd.id} e ${vp.id} não coincidem em x, y e dimensões entre os pavimentos ${pd.indice} e ${pp.indice}; usado o do pavimento inferior.` });
      }
      const altura = pp.cota - pd.cota;
      let r;
      try {
        r = escolherDirecao({
          vazio: rd, vazioSup: rp ?? rd, layout: saida, de: pd.indice, para: pp.indice,
          idVazioDe: vd.id, idVazioPara: vp?.id ?? null, lim, altura, largura, peDireito: pd.pe_direito, alturaLivreMin, portaMin, gap,
        });
      } catch (e) {
        avisos.push({ regra: 'escada.dimensionamento', mensagem: `Escada entre os pavimentos ${pd.indice} e ${pp.indice}: ${e.message.replace(/^escadas: /, '')}.` });
        continue;
      }
      const { dim, pos, direcao } = r;
      const id = `escada_${pd.indice}_${pp.indice}${saida.escadas.some((e) => e.de === pd.indice && e.para === pp.indice) ? `_${vd.id}` : ''}`;
      const sobra = (direcao === 'L' || direcao === 'O' ? rd.x1 - rd.x0 : rd.y1 - rd.y0) - dim.comprimento;
      saida.escadas.push({
        id, de: pd.indice, para: pp.indice, x: pos.pegada.x0, y: pos.pegada.y0,
        largura, comprimento: dim.comprimento, direcao, degraus: dim.degraus, espelho: dim.espelho, piso: dim.piso,
        patamar: Math.max(0, Math.min(sobra, largura * razaoPatamar)),
      });
      const alvo = `${id} (${direcao}, ${dim.degraus} degraus)`;
      if (!dim.cabe) avisos.push({ regra: 'escada.comprimento', mensagem: `A escada ${alvo} precisa de ${dim.comprimento.toFixed(2).replace('.', ',')} m de corrida e não cabe no vazio ${vd.id}.` });
      if (!r.cabe && dim.cabe) avisos.push({ regra: 'escada.largura_min', mensagem: `A escada ${alvo} não cabe na largura do vazio ${vd.id} (mínimo ${largura.toFixed(2).replace('.', ',')} m).` });
      if (!r.alturaLivre.ok) avisos.push({ regra: 'escada.altura_livre_min', mensagem: `A escada ${alvo} tem altura livre de ${r.alturaLivre.pior.livre.toFixed(2).replace('.', ',')} m no degrau ${r.alturaLivre.pior.k}, abaixo do mínimo; o vazio de laje do pavimento ${pp.indice} não cobre esse trecho.` });
      if (r.acessoChegada <= 0) avisos.push({ regra: 'escada.acesso_chegada', mensagem: `A chegada da escada ${alvo} no pavimento ${pp.indice} não dá acesso a nenhum cômodo vizinho.` });
      else if (r.frenteExterna) avisos.push({ regra: 'escada.acesso_chegada', mensagem: `A chegada da escada ${alvo} no pavimento ${pp.indice} fica de frente para parede externa.` });
      if (r.acessoPartida <= 0) avisos.push({ regra: 'escada.acesso_partida', mensagem: `A partida da escada ${alvo} no pavimento ${pd.indice} não tem cômodo vizinho para circulação.` });
    }
  }
  return { layout: saida, avisos };
}

/** Devolve só o layout com `escadas` preenchida (sem mutar o original). */
export function colocarEscadas(layout, brief, regras) {
  return colocarEscadasComRelatorio(layout, brief, regras).layout;
}

export { TOL };
