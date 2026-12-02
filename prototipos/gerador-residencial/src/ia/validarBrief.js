// Validação estrutural manual de um brief contra contratos/brief.schema.json.
// Puro, sem dependências. Mensagens em português com ponteiro JSON.

const TIPOS = ['sala', 'cozinha', 'quarto', 'suite', 'banheiro', 'lavabo', 'area_servico',
  'garagem', 'varanda', 'escritorio', 'closet', 'circulacao', 'despensa', 'hall'];
const RUAS = ['S', 'N', 'L', 'O'];
const ADJ_TIPOS = ['contato', 'acesso', 'separado'];
const ADJ_FORCAS = ['obrigatoria', 'desejavel'];
const ORIENTACOES = ['N', 'S', 'L', 'O'];
const ESTILO = {
  volumetria: ['caixa', 'dois_volumes', 'varanda_recuada'],
  cobertura: ['telhado_aparente', 'platibanda', 'borboleta'],
  material_dominante: ['reboco', 'tijolo_aparente', 'madeira', 'concreto'],
  material_destaque: ['nenhum', 'pedra', 'cobogo', 'ripado', 'metal'],
  densidade_aberturas: ['fechada', 'equilibrada', 'envidracada'],
  protecao_solar: ['nenhuma', 'beiral', 'brise_vertical', 'brise_horizontal', 'pergolado'],
};
const RECUOS_PADRAO = { frente: 4.0, fundos: 1.5, laterais: 0 };

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const mostrar = (v) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));

function desconhecidos(o, permitidos, p, e) {
  for (const k of Object.keys(o)) if (!permitidos.includes(k)) e.push(`${p}/${k}: campo desconhecido`);
}
function obrigatorios(o, lista, p, e) {
  for (const k of lista) if (o[k] === undefined) e.push(`${p}/${k}: campo obrigatório ausente`);
}
function enumer(v, lista, p, e) {
  if (v !== undefined && !lista.includes(v)) e.push(`${p}: valor inválido ${mostrar(v)} (esperado: ${lista.join(', ')})`);
}

/** Área do retângulo útil do lote (mesma convenção de src/layout/gerar.js: retanguloUtil). */
export function areaLoteUtil(lote, recuosPadrao = RECUOS_PADRAO) {
  const r = { ...recuosPadrao, ...(lote.recuos ?? {}) };
  const { largura: L, profundidade: P, rua } = lote;
  if (rua === 'S' || rua === 'N') return (L - 2 * r.laterais) * (P - r.frente - r.fundos);
  return (L - r.frente - r.fundos) * (P - 2 * r.laterais);
}

/**
 * @param {object} brief
 * @param {{ taxaMaxPorPavimento?: number, recuosPadrao?: object }} [opcoes]
 *   taxaMaxPorPavimento: fração do lote útil que a soma das area_alvo de um pavimento pode ocupar (padrão 1).
 * @returns {{ ok: boolean, erros: string[] }}
 */
export function validarBrief(brief, opcoes = {}) {
  const taxa = opcoes.taxaMaxPorPavimento ?? 1;
  const e = [];
  if (!obj(brief)) return { ok: false, erros: ['/: o brief deve ser um objeto'] };

  desconhecidos(brief, ['schema', 'nome', 'semente', 'lote', 'pavimentos', 'comodos', 'adjacencias',
    'estilo_fachada', 'preferencias', 'perguntas'], '', e);
  obrigatorios(brief, ['schema', 'lote', 'pavimentos', 'comodos'], '', e);
  if (brief.schema !== undefined && brief.schema !== 'hestia-brief/1') e.push(`/schema: valor inválido ${mostrar(brief.schema)} (esperado 'hestia-brief/1')`);
  if (brief.nome !== undefined && typeof brief.nome !== 'string') e.push('/nome: deve ser texto');
  if (brief.semente !== undefined && !Number.isInteger(brief.semente)) e.push('/semente: deve ser inteiro');

  // lote
  let loteOk = false;
  if (brief.lote !== undefined) {
    const l = brief.lote;
    if (!obj(l)) e.push('/lote: deve ser um objeto');
    else {
      const n0 = e.length;
      desconhecidos(l, ['largura', 'profundidade', 'rua', 'norte_graus', 'recuos', 'taxa_ocupacao_max', 'coef_aproveitamento_max'], '/lote', e);
      obrigatorios(l, ['largura', 'profundidade', 'rua'], '/lote', e);
      if (l.largura !== undefined && !(num(l.largura) && l.largura > 0)) e.push(`/lote/largura: deve ser número > 0 (recebido ${mostrar(l.largura)})`);
      if (l.profundidade !== undefined && !(num(l.profundidade) && l.profundidade > 0)) e.push(`/lote/profundidade: deve ser número > 0 (recebido ${mostrar(l.profundidade)})`);
      enumer(l.rua, RUAS, '/lote/rua', e);
      if (l.norte_graus !== undefined && !num(l.norte_graus)) e.push('/lote/norte_graus: deve ser número');
      if (l.recuos !== undefined) {
        if (!obj(l.recuos)) e.push('/lote/recuos: deve ser um objeto');
        else {
          desconhecidos(l.recuos, ['frente', 'fundos', 'laterais'], '/lote/recuos', e);
          for (const k of Object.keys(l.recuos)) {
            if (!(num(l.recuos[k]) && l.recuos[k] >= 0)) e.push(`/lote/recuos/${k}: deve ser número >= 0`);
          }
        }
      }
      if (l.taxa_ocupacao_max !== undefined && !(num(l.taxa_ocupacao_max) && l.taxa_ocupacao_max > 0 && l.taxa_ocupacao_max <= 1)) {
        e.push('/lote/taxa_ocupacao_max: deve estar em (0, 1]');
      }
      if (l.coef_aproveitamento_max !== undefined && !(num(l.coef_aproveitamento_max) && l.coef_aproveitamento_max > 0)) {
        e.push('/lote/coef_aproveitamento_max: deve ser número > 0');
      }
      loteOk = e.length === n0;
    }
  }

  // pavimentos
  let quantidade;
  if (brief.pavimentos !== undefined) {
    const p = brief.pavimentos;
    if (!obj(p)) e.push('/pavimentos: deve ser um objeto');
    else {
      desconhecidos(p, ['quantidade', 'pe_direito', 'espessura_laje'], '/pavimentos', e);
      obrigatorios(p, ['quantidade'], '/pavimentos', e);
      if (p.quantidade !== undefined) {
        if (p.quantidade === 1 || p.quantidade === 2) quantidade = p.quantidade;
        else e.push(`/pavimentos/quantidade: deve ser 1 ou 2 (recebido ${mostrar(p.quantidade)})`);
      }
      if (p.pe_direito !== undefined && !(num(p.pe_direito) && p.pe_direito >= 2.5 && p.pe_direito <= 4)) e.push('/pavimentos/pe_direito: deve estar entre 2.5 e 4.0');
      if (p.espessura_laje !== undefined && !num(p.espessura_laje)) e.push('/pavimentos/espessura_laje: deve ser número');
    }
  }

  // cômodos
  const ids = new Set();
  const somas = new Map();
  if (brief.comodos !== undefined) {
    if (!Array.isArray(brief.comodos) || brief.comodos.length === 0) e.push('/comodos: deve ser lista com ao menos 1 item');
    else {
      brief.comodos.forEach((c, i) => {
        const p = `/comodos/${i}`;
        if (!obj(c)) { e.push(`${p}: deve ser um objeto`); return; }
        desconhecidos(c, ['id', 'tipo', 'nome', 'area_alvo', 'area_min', 'pavimento', 'orientacao_preferida', 'exige_janela'], p, e);
        obrigatorios(c, ['id', 'tipo'], p, e);
        if (c.id !== undefined) {
          if (typeof c.id !== 'string' || !/^[a-z0-9_]+$/.test(c.id)) e.push(`${p}/id: formato inválido ${mostrar(c.id)} (use ^[a-z0-9_]+$)`);
          else if (ids.has(c.id)) e.push(`${p}/id: id duplicado ${mostrar(c.id)}`);
          else ids.add(c.id);
        }
        enumer(c.tipo, TIPOS, `${p}/tipo`, e);
        if (c.nome !== undefined && typeof c.nome !== 'string') e.push(`${p}/nome: deve ser texto`);
        for (const k of ['area_alvo', 'area_min']) {
          if (c[k] !== undefined && !(num(c[k]) && c[k] > 0)) e.push(`${p}/${k}: deve ser número > 0 (recebido ${mostrar(c[k])})`);
        }
        if (c.pavimento !== undefined) {
          if (!(Number.isInteger(c.pavimento) && c.pavimento >= 0)) e.push(`${p}/pavimento: deve ser inteiro >= 0`);
          else if (quantidade !== undefined && c.pavimento >= quantidade) e.push(`${p}/pavimento: ${c.pavimento} fora de 0..${quantidade - 1}`);
        }
        if (c.orientacao_preferida !== undefined) {
          if (!Array.isArray(c.orientacao_preferida)) e.push(`${p}/orientacao_preferida: deve ser lista`);
          else c.orientacao_preferida.forEach((o, j) => enumer(o, ORIENTACOES, `${p}/orientacao_preferida/${j}`, e));
        }
        if (c.exige_janela !== undefined && typeof c.exige_janela !== 'boolean') e.push(`${p}/exige_janela: deve ser booleano`);
        if (num(c.area_alvo) && c.area_alvo > 0) {
          const pav = Number.isInteger(c.pavimento) ? c.pavimento : 0;
          somas.set(pav, (somas.get(pav) ?? 0) + c.area_alvo);
        }
      });
    }
  }

  // adjacências
  if (brief.adjacencias !== undefined) {
    if (!Array.isArray(brief.adjacencias)) e.push('/adjacencias: deve ser lista');
    else brief.adjacencias.forEach((a, i) => {
      const p = `/adjacencias/${i}`;
      if (!obj(a)) { e.push(`${p}: deve ser um objeto`); return; }
      desconhecidos(a, ['a', 'b', 'tipo', 'forca'], p, e);
      obrigatorios(a, ['a', 'b', 'tipo'], p, e);
      for (const k of ['a', 'b']) {
        if (a[k] !== undefined && !ids.has(a[k])) e.push(`${p}/${k}: cita id inexistente ${mostrar(a[k])}`);
      }
      if (a.a !== undefined && a.a === a.b) e.push(`${p}: cômodo ligado a si mesmo ${mostrar(a.a)}`);
      enumer(a.tipo, ADJ_TIPOS, `${p}/tipo`, e);
      enumer(a.forca, ADJ_FORCAS, `${p}/forca`, e);
    });
  }

  // estilo de fachada
  if (brief.estilo_fachada !== undefined) {
    const s = brief.estilo_fachada;
    if (!obj(s)) e.push('/estilo_fachada: deve ser um objeto');
    else {
      desconhecidos(s, Object.keys(ESTILO), '/estilo_fachada', e);
      for (const [k, lista] of Object.entries(ESTILO)) enumer(s[k], lista, `/estilo_fachada/${k}`, e);
    }
  }

  // preferências
  if (brief.preferencias !== undefined) {
    const pr = brief.preferencias;
    if (!obj(pr)) e.push('/preferencias: deve ser um objeto');
    else {
      desconhecidos(pr, ['areas_umidas_agrupadas', 'ventilacao_cruzada', 'circulacao_minima', 'travas'], '/preferencias', e);
      for (const k of ['areas_umidas_agrupadas', 'ventilacao_cruzada', 'circulacao_minima']) {
        if (pr[k] !== undefined && typeof pr[k] !== 'boolean') e.push(`/preferencias/${k}: deve ser booleano`);
      }
      if (pr.travas !== undefined) {
        if (!Array.isArray(pr.travas)) e.push('/preferencias/travas: deve ser lista');
        else pr.travas.forEach((t, i) => {
          const p = `/preferencias/travas/${i}`;
          if (!obj(t)) { e.push(`${p}: deve ser um objeto`); return; }
          desconhecidos(t, ['comodo', 'x', 'y', 'largura', 'profundidade', 'pavimento'], p, e);
          obrigatorios(t, ['comodo'], p, e);
          if (t.comodo !== undefined && !ids.has(t.comodo)) e.push(`${p}/comodo: cita cômodo inexistente ${mostrar(t.comodo)}`);
          for (const k of ['x', 'y', 'largura', 'profundidade']) if (t[k] !== undefined && !num(t[k])) e.push(`${p}/${k}: deve ser número`);
          if (t.pavimento !== undefined && !Number.isInteger(t.pavimento)) e.push(`${p}/pavimento: deve ser inteiro`);
        });
      }
    }
  }

  // perguntas
  if (brief.perguntas !== undefined) {
    if (!Array.isArray(brief.perguntas)) e.push('/perguntas: deve ser lista');
    else brief.perguntas.forEach((q, i) => {
      const p = `/perguntas/${i}`;
      if (!obj(q)) { e.push(`${p}: deve ser um objeto`); return; }
      desconhecidos(q, ['campo', 'texto', 'padrao'], p, e);
      obrigatorios(q, ['campo', 'texto'], p, e);
      if (q.campo !== undefined && typeof q.campo !== 'string') e.push(`${p}/campo: deve ser texto`);
      if (q.texto !== undefined && typeof q.texto !== 'string') e.push(`${p}/texto: deve ser texto`);
    });
  }

  // soma das áreas por pavimento x lote útil
  if (loteOk) {
    const util = areaLoteUtil(brief.lote, opcoes.recuosPadrao);
    if (!(util > 0)) e.push('/lote: os recuos consomem todo o lote (sem área útil)');
    else {
      for (const [pav, soma] of [...somas].sort((x, y) => x[0] - y[0])) {
        if (soma > taxa * util + 1e-9) {
          e.push(`/comodos: pavimento ${pav}: soma das area_alvo (${soma.toFixed(1)} m²) excede ${(taxa * 100).toFixed(0)}% do lote útil (${util.toFixed(1)} m²); reduza áreas, mude cômodos de pavimento ou use sobrado`);
        }
      }
    }
  }

  return { ok: e.length === 0, erros: e };
}
