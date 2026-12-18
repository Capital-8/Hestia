// Suplemento de referência "Análise estrutural" (runtime script, API 3 do Hestia).
// Demonstra a plataforma NOVA sem tocar no núcleo: model.read (cópia congelada do projeto),
// jobs.run (tarefa com progresso e cancelamento), view.overlay (coloração por utilização),
// io.export (relatório HTML) e assets .wasm (solver próprio em Rust com fallback JS idêntico).
//
// AVISO: é um PRÉ-DIMENSIONAMENTO SIMPLIFICADO e didático. Não substitui projeto estrutural,
// combinações normativas, análise matricial/FEM, flambagem detalhada nem detalhamento de armadura.
// Todas as premissas e padrões estão em PADROES e no README.md do suplemento.

/* global WebAssembly, setTimeout */

export const PADROES = Object.freeze({
  /** Carga de uso/piso somada ao peso próprio das vigas (kN/m). */
  cargaUsoVigaKNm: 5,
  /** Carga vertical padrão adotada para pilar sem vigas conectadas (kN). */
  cargaPadraoPilarKN: 50,
  /** Tensão admissível do solo adotada para sapatas (kPa = kN/m²). */
  tensaoAdmissivelSoloKPa: 200,
  /** Esbeltez limite didática para pilares (L/r). */
  limiteEsbeltez: 140,
  /** Divisor do limite de flecha: L/250. */
  flechaDivisor: 250,
  /** Tolerância em planta para ligar extremidade de viga/pilar/sapata (m). */
  toleranciaNoM: 0.3,
  /** Limiares de estado: ok até 75%; atenção até 100%; crítico acima de 100%. */
  limitesEstado: Object.freeze({ ok: 0.75, atencao: 1.0 }),
});

const CORES = Object.freeze({
  ok: '#22c55e',
  atencao: '#f59e0b',
  critico: '#ef4444',
});

const GRAVIDADE = 9.80665;
const WASM_ASSET = 'wasm/solver.wasm';

const numFinito = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const numPos = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);
const numNaoNeg = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
const ponto2 = (p) => ({ x: numFinito(p && p.x), y: numFinito(p && p.y) });

function normalizarTexto(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// ---- tipos padrão (espelham os catálogos de packages/model/src/{column,beam,footing}.ts) ---------------------

const PILARES_PADRAO = [
  { id: 'ct_conc_20x40', name: 'Pilar Concreto 20×40 cm', code: 'PL-01', shape: 'rect', width: 0.2, depth: 0.4, materialId: 'mat_concreto' },
  { id: 'ct_conc_30x30', name: 'Pilar Concreto 30×30 cm', code: 'PL-02', shape: 'rect', width: 0.3, depth: 0.3, materialId: 'mat_concreto' },
  { id: 'ct_round_30', name: 'Pilar Circular Ø30 cm', code: 'PL-03', shape: 'round', width: 0.3, depth: 0.3, materialId: 'mat_concreto' },
  { id: 'ct_steel_w250', name: 'Pilar Metálico W250×32.7', code: 'PM-01', shape: 'i-section', width: 0.146, depth: 0.258, flangeThickness: 0.0091, webThickness: 0.0061, materialId: 'mat_aco' },
];

const VIGAS_PADRAO = [
  { id: 'bt_conc_15x40', name: 'Viga Concreto 15×40 cm', code: 'VG-01', shape: 'rect', width: 0.15, depth: 0.4, materialId: 'mat_concreto' },
  { id: 'bt_conc_20x50', name: 'Viga Concreto 20×50 cm', code: 'VG-02', shape: 'rect', width: 0.2, depth: 0.5, materialId: 'mat_concreto' },
  { id: 'bt_steel_w310', name: 'Viga Metálica W310×38.7', code: 'VM-01', shape: 'i-section', width: 0.165, depth: 0.31, flangeThickness: 0.0097, webThickness: 0.0058, materialId: 'mat_aco' },
];

const SAPATAS_PADRAO = [
  { id: 'ft_iso_100x100', name: 'Sapata Isolada 100×100×40 cm', code: 'SP-01', width: 1.0, length: 1.0, thickness: 0.4, materialId: 'mat_concreto' },
  { id: 'ft_iso_150x150', name: 'Sapata Isolada 150×150×50 cm', code: 'SP-02', width: 1.5, length: 1.5, thickness: 0.5, materialId: 'mat_concreto' },
  { id: 'ft_bloco_80x80', name: 'Bloco de Coroamento 80×80×60 cm', code: 'BL-01', width: 0.8, length: 0.8, thickness: 0.6, materialId: 'mat_concreto' },
];

function acharTipo(project, chaveMapa, listaPadrao, typeId) {
  const mapa = project && project[chaveMapa];
  if (mapa && typeof mapa === 'object' && typeId && mapa[typeId]) return mapa[typeId];
  const padrao = listaPadrao.find((t) => t.id === typeId);
  return padrao ?? listaPadrao[0];
}

// ---- materiais: prefere Material.fisico (docs/plugins/14) com defaults documentados ------------------------

const MATERIAIS_BASE = Object.freeze({
  concreto: { nome: 'Concreto C25 (padrão)', densidade: 2400, fc: 25, ft: 2.5, E: 28000 },
  aco: { nome: 'Aço estrutural (padrão)', densidade: 7850, fc: 250, ft: 400, E: 200000 },
  madeira: { nome: 'Madeira (padrão)', densidade: 600, fc: 20, ft: 15, E: 9500 },
  aluminio: { nome: 'Alumínio (padrão)', densidade: 2700, fc: 110, ft: 150, E: 70000 },
});

function categoriaMaterial(material, materialId) {
  const texto = normalizarTexto(`${materialId ?? ''} ${material?.id ?? ''} ${material?.name ?? ''} ${material?.category ?? ''}`);
  if (/aco|steel|metal|perfil|ferro/.test(texto)) return 'aco';
  if (/madeira|wood|pinho|eucalipto/.test(texto)) return 'madeira';
  if (/alumin/.test(texto)) return 'aluminio';
  return 'concreto';
}

/** Propriedades mecânicas (densidade kg/m³, resistências e E em MPa) com defaults do plugin se faltar o bloco. */
function propriedadesMaterial(project, materialId) {
  const mapa = project && project.materials && typeof project.materials === 'object' ? project.materials : {};
  const material = materialId ? mapa[materialId] : undefined;
  const base = MATERIAIS_BASE[categoriaMaterial(material, materialId)];
  const fisico = material && material.fisico && typeof material.fisico === 'object' ? material.fisico : {};
  return {
    id: materialId ?? null,
    nome: (material && typeof material.name === 'string' && material.name.trim()) || base.nome,
    densidade: numPos(fisico.densidade, base.densidade),
    fc: numPos(fisico.resistenciaCompressao, base.fc),
    ft: numPos(fisico.resistenciaTracao, base.ft),
    E: numPos(fisico.moduloElasticidade, base.E),
    informado: Boolean(material && material.fisico),
  };
}

// ---- seções transversais (mesmas fórmulas de packages/model/src/structuralProps.ts) ------------------------

const raioGiro = (i, area) => (area > 0 ? Math.sqrt(Math.max(0, i) / area) : 0);

function secaoRetangular(width, depth) {
  const b = numPos(width, 0.2);
  const h = numPos(depth, 0.4);
  const area = b * h;
  const ix = (b * h ** 3) / 12;
  const iy = (h * b ** 3) / 12;
  return {
    area, ix, iy,
    wx: (b * h ** 2) / 6,
    wy: (h * b ** 2) / 6,
    rx: raioGiro(ix, area),
    ry: raioGiro(iy, area),
  };
}

function secaoCircular(diametro) {
  const d = numPos(diametro, 0.3);
  const area = (Math.PI * d ** 2) / 4;
  const i = (Math.PI * d ** 4) / 64;
  return {
    area, ix: i, iy: i,
    wx: (Math.PI * d ** 3) / 32,
    wy: (Math.PI * d ** 3) / 32,
    rx: d / 4,
    ry: d / 4,
  };
}

function secaoDuploT(fw, d, tf, tw) {
  const almaH = d - 2 * tf;
  const Af = fw * tf;
  const Aw = tw * almaH;
  const area = 2 * Af + Aw;
  const distMesa = d / 2 - tf / 2;
  const ix = 2 * ((fw * tf ** 3) / 12 + Af * distMesa ** 2) + (tw * almaH ** 3) / 12;
  const iy = 2 * ((tf * fw ** 3) / 12) + (almaH * tw ** 3) / 12;
  return {
    area, ix, iy,
    wx: d > 0 ? ix / (d / 2) : 0,
    wy: fw > 0 ? iy / (fw / 2) : 0,
    rx: raioGiro(ix, area),
    ry: raioGiro(iy, area),
  };
}

function secaoT(fw, d, tf, tw) {
  const tfE = Math.min(Math.max(tf, 0), d);
  const almaH = Math.max(0, d - tfE);
  const Af = fw * tfE;
  const Aw = tw * almaH;
  const area = Af + Aw;
  const yMesa = d - tfE / 2;
  const yAlma = almaH / 2;
  const ybar = area > 0 ? (Af * yMesa + Aw * yAlma) / area : 0;
  const ix = (fw * tfE ** 3) / 12 + Af * (yMesa - ybar) ** 2 + (tw * almaH ** 3) / 12 + Aw * (yAlma - ybar) ** 2;
  const iy = (tfE * fw ** 3) / 12 + (almaH * tw ** 3) / 12;
  const cMax = Math.max(ybar, d - ybar);
  return {
    area, ix, iy,
    wx: area > 0 && cMax > 0 ? ix / cMax : 0,
    wy: area > 0 && fw > 0 ? iy / (fw / 2) : 0,
    rx: raioGiro(ix, area),
    ry: raioGiro(iy, area),
  };
}

function dimensoesPerfilViga(t) {
  const depth = Math.max(0.02, numPos(t.depth, 0.4));
  const fw = Math.max(0.02, numPos(t.flangeWidth, numPos(t.width, 0.2)));
  const tf = t.shape === 't-section'
    ? Math.min(numNaoNeg(t.flangeThickness, 0.08), depth * 0.45)
    : Math.min(numNaoNeg(t.flangeThickness, 0.015), depth * 0.4);
  const tw = Math.min(numNaoNeg(t.webThickness, t.shape === 't-section' ? 0.12 : 0.01), fw * 0.9);
  return { fw, tf, tw, depth };
}

function secaoPilar(type) {
  if (type.shape === 'round') return secaoCircular(type.width);
  if (type.shape === 'i-section') {
    const fw = numPos(type.width, 0.2);
    const d = numPos(type.depth, 0.4);
    const base = Math.min(fw, d);
    const tf = numNaoNeg(type.flangeThickness, base * 0.1);
    const tw = Math.min(numNaoNeg(type.webThickness, base * 0.08), fw);
    return secaoDuploT(fw, d, tf, tw);
  }
  return secaoRetangular(numPos(type.width, 0.2), numPos(type.depth, 0.4));
}

function secaoViga(type) {
  if (type.shape === 'rect') return secaoRetangular(numPos(type.width, 0.15), numPos(type.depth, 0.4));
  const { fw, tf, tw, depth } = dimensoesPerfilViga(type);
  return type.shape === 't-section' ? secaoT(fw, depth, tf, tw) : secaoDuploT(fw, depth, tf, tw);
}

function propsSapata(type) {
  const width = numPos(type.width, 1.0);
  const length = numPos(type.length, 1.0);
  const thickness = numPos(type.thickness, 0.4);
  const area = width * length;
  return { width, length, thickness, area, volume: area * thickness };
}

// ---- extração do projeto -----------------------------------------------------------------------------------

function nivelElevacao(project, levelId) {
  const niveis = Array.isArray(project && project.levels) ? project.levels : [];
  const nivel = niveis.find((l) => l && l.id === levelId);
  return nivel ? numFinito(nivel.elevation, 0) : 0;
}

function comprimentoViga(a, b, sag) {
  const corda = Math.hypot(b.x - a.x, b.y - a.y);
  const flecha = Math.abs(numFinito(sag, 0));
  if (flecha < 1e-6 || corda < 1e-6) return corda;
  const h = Math.min(flecha, corda / 2);
  const r = (corda * corda) / 4 / (2 * h) + h / 2;
  const mag = 2 * Math.asin(Math.min(1, corda / (2 * r)));
  return r * mag;
}

function compararId(a, b) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Extrai pilares, vigas e sapatas do Project (cópia congelada). Ordenação determinística por id. */
export function extrairModelo(project) {
  const elementos = project && project.elements && typeof project.elements === 'object' ? Object.values(project.elements) : [];
  const pilares = [];
  const vigas = [];
  const sapatas = [];

  for (const e of elementos) {
    if (!e || typeof e !== 'object') continue;
    if (e.kind === 'column') {
      const type = acharTipo(project, 'columnTypes', PILARES_PADRAO, e.typeId);
      const material = propriedadesMaterial(project, type.materialId);
      const base = nivelElevacao(project, e.levelId) + numFinito(e.baseOffset, 0);
      const topo = e.topLevelId ? nivelElevacao(project, e.topLevelId) + numFinito(e.topOffset, 0) : base + numFinito(e.height, 2.8);
      const altura = Math.max(0.05, topo - base);
      pilares.push({
        id: String(e.id),
        kind: 'column',
        tipoId: e.typeId ?? type.id,
        tipoNome: type.name ?? type.id ?? 'Pilar',
        tipoCodigo: type.code ?? null,
        type,
        material,
        at: ponto2(e.at),
        levelId: e.levelId ?? null,
        topLevelId: e.topLevelId ?? null,
        altura,
        secao: secaoPilar(type),
        mark: typeof e.mark === 'string' ? e.mark : '',
      });
    } else if (e.kind === 'beam') {
      const type = acharTipo(project, 'beamTypes', VIGAS_PADRAO, e.typeId);
      const material = propriedadesMaterial(project, type.materialId);
      const a = ponto2(e.a);
      const b = ponto2(e.b);
      const sag = numFinito(e.sag, 0);
      vigas.push({
        id: String(e.id),
        kind: 'beam',
        tipoId: e.typeId ?? type.id,
        tipoNome: type.name ?? type.id ?? 'Viga',
        tipoCodigo: type.code ?? null,
        type,
        material,
        a,
        b,
        sag,
        levelId: e.levelId ?? null,
        comprimento: comprimentoViga(a, b, sag),
        secao: secaoViga(type),
        mark: typeof e.mark === 'string' ? e.mark : '',
      });
    } else if (e.kind === 'footing') {
      const type = acharTipo(project, 'footingTypes', SAPATAS_PADRAO, e.typeId);
      const material = propriedadesMaterial(project, type.materialId);
      sapatas.push({
        id: String(e.id),
        kind: 'footing',
        tipoId: e.typeId ?? type.id,
        tipoNome: type.name ?? type.id ?? 'Sapata',
        tipoCodigo: type.code ?? null,
        type,
        material,
        at: ponto2(e.at),
        levelId: e.levelId ?? null,
        columnId: e.columnId ?? null,
        props: propsSapata(type),
        mark: typeof e.mark === 'string' ? e.mark : '',
      });
    }
  }

  pilares.sort(compararId);
  vigas.sort(compararId);
  sapatas.sort(compararId);
  return {
    nome: project && typeof project.name === 'string' && project.name.trim() ? project.name.trim() : 'Projeto',
    pilares,
    vigas,
    sapatas,
    temEstrutura: pilares.length + vigas.length + sapatas.length > 0,
  };
}

// ---- solver: WASM (wasm/solver.wasm) com fallback JS idêntico ---------------------------------------------

function criarSolverJs() {
  return {
    motor: 'js',
    momentoViga: (q, l) => (q * l * l) / 8,
    cortanteViga: (q, l) => (q * l) / 2,
    flechaViga: (q, l, ePa, i) => (ePa <= 0 || i <= 0 ? 0 : (5 * q * l ** 4) / (384 * ePa * i)),
    tensaoNormal: (m, w) => (w <= 0 ? 0 : m / (w * 1000)),
    tensaoAxial: (n, area) => (area <= 0 ? 0 : n / (area * 1000)),
    pressaoContato: (n, area) => (area <= 0 ? 0 : n / area),
    utilizacao: (valor, limite) => (limite <= 0 ? 0 : valor / limite),
  };
}

const EXPORTS_WASM = [
  'momento_viga', 'cortante_viga', 'flecha_viga', 'tensao_normal',
  'tensao_axial', 'pressao_contato', 'utilizacao',
];

async function carregarSolver(ctx) {
  try {
    const bytes = await ctx?.assets?.bytes?.(WASM_ASSET);
    if (bytes && bytes.length >= 8) {
      const instanciado = await WebAssembly.instantiate(bytes, {});
      const instance = instanciado && instanciado.instance ? instanciado.instance : instanciado;
      const ex = instance && instance.exports;
      if (ex && EXPORTS_WASM.every((nome) => typeof ex[nome] === 'function')) {
        return {
          motor: 'wasm',
          momentoViga: (q, l) => ex.momento_viga(q, l),
          cortanteViga: (q, l) => ex.cortante_viga(q, l),
          flechaViga: (q, l, ePa, i) => ex.flecha_viga(q, l, ePa, i),
          tensaoNormal: (m, w) => ex.tensao_normal(m, w),
          tensaoAxial: (n, area) => ex.tensao_axial(n, area),
          pressaoContato: (n, area) => ex.pressao_contato(n, area),
          utilizacao: (v, limite) => ex.utilizacao(v, limite),
        };
      }
      ctx?.log?.warn?.('wasm/solver.wasm sem as funções esperadas; usando fallback JS.');
    }
  } catch (e) {
    ctx?.log?.warn?.(`wasm/solver.wasm indisponível (${e && e.message ? e.message : String(e)}); usando fallback JS.`);
  }
  return criarSolverJs();
}

// ---- cálculo ----------------------------------------------------------------------------------------------

function estadoDe(utilizacao, limites = PADROES.limitesEstado) {
  if (!Number.isFinite(utilizacao)) return 'critico';
  if (utilizacao > limites.atencao) return 'critico';
  if (utilizacao > limites.ok) return 'atencao';
  return 'ok';
}

function nomeElemento(item) {
  if (item.mark && item.mark.trim()) return item.mark.trim();
  return item.tipoNome || item.id;
}

function calcularViga(viga, solver, padroes) {
  const qPeso = (viga.secao.area * viga.material.densidade * GRAVIDADE) / 1000; // kN/m
  const q = qPeso + padroes.cargaUsoVigaKNm;
  const L = Math.max(0, viga.comprimento);
  const momento = solver.momentoViga(q, L);
  const cortante = solver.cortanteViga(q, L);
  const tensao = solver.tensaoNormal(momento, viga.secao.wx);
  const flecha = solver.flechaViga(q * 1000, L, viga.material.E * 1e6, viga.secao.ix);
  const flechaLimite = L / padroes.flechaDivisor;
  const tensaoUtilizacao = solver.utilizacao(tensao, viga.material.fc);
  const flechaUtilizacao = solver.utilizacao(flecha, flechaLimite);
  const utilizacao = Math.max(tensaoUtilizacao, flechaUtilizacao);
  const estado = estadoDe(utilizacao);
  return {
    id: viga.id,
    kind: 'beam',
    tipoRotulo: 'Viga',
    tipoId: viga.tipoId,
    tipoNome: viga.tipoNome,
    nome: nomeElemento(viga),
    materialId: viga.material.id,
    materialNome: viga.material.nome,
    utilizacao,
    estado,
    cor: CORES[estado],
    verificacao: {
      comprimentoM: L,
      qKNm: q,
      pesoProprioKNm: qPeso,
      momentoKNm: momento,
      cortanteKN: cortante,
      tensaoMPa: tensao,
      resistenciaMPa: viga.material.fc,
      flechaM: flecha,
      flechaLimiteM: flechaLimite,
      tensaoUtilizacao,
      flechaUtilizacao,
      secaoAreaM2: viga.secao.area,
      secaoIxM4: viga.secao.ix,
      secaoWxM3: viga.secao.wx,
    },
  };
}

function acharPilarNoApoio(pilares, ponto, levelId, tolerancia) {
  let melhor = null;
  let melhorDist = Infinity;
  for (const p of pilares) {
    if (levelId && p.levelId !== levelId && p.topLevelId !== levelId) continue;
    const d = Math.hypot(p.at.x - ponto.x, p.at.y - ponto.y);
    if (d > tolerancia) continue;
    if (d < melhorDist - 1e-12 || (Math.abs(d - melhorDist) <= 1e-12 && melhor && p.id < melhor.id)) {
      melhor = p;
      melhorDist = d;
    }
  }
  return melhor;
}

function acumularReacoes(modelo, resultadoViga, reacoes, padroes) {
  const viga = modelo.vigas.find((v) => v.id === resultadoViga.id);
  if (!viga) return;
  const reacao = resultadoViga.verificacao.cortanteKN;
  for (const ponto of [viga.a, viga.b]) {
    const pilar = acharPilarNoApoio(modelo.pilares, ponto, viga.levelId, padroes.toleranciaNoM);
    if (pilar) reacoes.set(pilar.id, (reacoes.get(pilar.id) ?? 0) + reacao);
  }
}

function calcularPilar(pilar, reacoes, solver, padroes) {
  const reacaoVigas = reacoes.get(pilar.id) ?? 0;
  const pesoProprio = (pilar.secao.area * pilar.altura * pilar.material.densidade * GRAVIDADE) / 1000;
  const parcelaBase = reacaoVigas > 0 ? reacaoVigas : padroes.cargaPadraoPilarKN;
  const carga = parcelaBase + pesoProprio;
  const tensao = solver.tensaoAxial(carga, pilar.secao.area);
  const axialUtilizacao = solver.utilizacao(tensao, pilar.material.fc);
  const raioGiro = Math.max(1e-9, Math.min(pilar.secao.rx, pilar.secao.ry));
  const esbeltez = pilar.altura / raioGiro;
  const esbeltezUtilizacao = solver.utilizacao(esbeltez, padroes.limiteEsbeltez);
  const utilizacao = Math.max(axialUtilizacao, esbeltezUtilizacao);
  const estado = estadoDe(utilizacao);
  return {
    id: pilar.id,
    kind: 'column',
    tipoRotulo: 'Pilar',
    tipoId: pilar.tipoId,
    tipoNome: pilar.tipoNome,
    nome: nomeElemento(pilar),
    materialId: pilar.material.id,
    materialNome: pilar.material.nome,
    utilizacao,
    estado,
    cor: CORES[estado],
    verificacao: {
      alturaM: pilar.altura,
      cargaKN: carga,
      reacaoVigasKN: reacaoVigas,
      pesoProprioKN: pesoProprio,
      tensaoMPa: tensao,
      resistenciaMPa: pilar.material.fc,
      axialUtilizacao,
      esbeltez,
      limiteEsbeltez: padroes.limiteEsbeltez,
      esbeltezUtilizacao,
      raioGiroM: raioGiro,
      secaoAreaM2: pilar.secao.area,
    },
  };
}

function acharPilarDaSapata(sapata, modelo, pilaresResultado, padroes) {
  if (sapata.columnId && pilaresResultado.has(sapata.columnId)) return sapata.columnId;
  const pilar = acharPilarNoApoio(modelo.pilares, sapata.at, sapata.levelId, padroes.toleranciaNoM);
  return pilar ? pilar.id : null;
}

function calcularSapata(sapata, modelo, pilaresResultado, solver, padroes) {
  const pilarId = acharPilarDaSapata(sapata, modelo, pilaresResultado, padroes);
  const cargaPilar = pilarId ? pilaresResultado.get(pilarId).verificacao.cargaKN : padroes.cargaPadraoPilarKN;
  const pesoProprio = (sapata.props.volume * sapata.material.densidade * GRAVIDADE) / 1000;
  const carga = cargaPilar + pesoProprio;
  const pressao = solver.pressaoContato(carga, sapata.props.area);
  const utilizacao = solver.utilizacao(pressao, padroes.tensaoAdmissivelSoloKPa);
  const estado = estadoDe(utilizacao);
  return {
    id: sapata.id,
    kind: 'footing',
    tipoRotulo: 'Sapata',
    tipoId: sapata.tipoId,
    tipoNome: sapata.tipoNome,
    nome: nomeElemento(sapata),
    materialId: sapata.material.id,
    materialNome: sapata.material.nome,
    utilizacao,
    estado,
    cor: CORES[estado],
    verificacao: {
      larguraM: sapata.props.width,
      comprimentoM: sapata.props.length,
      espessuraM: sapata.props.thickness,
      areaBaseM2: sapata.props.area,
      volumeM3: sapata.props.volume,
      cargaPilarKN: cargaPilar,
      pesoProprioKN: pesoProprio,
      cargaKN: carga,
      pressaoKPa: pressao,
      tensaoAdmissivelKPa: padroes.tensaoAdmissivelSoloKPa,
      pilarId,
    },
  };
}

function montarResumo(modelo, resultados, motor, padroes) {
  const contagem = {
    vigas: resultados.filter((r) => r.kind === 'beam').length,
    pilares: resultados.filter((r) => r.kind === 'column').length,
    sapatas: resultados.filter((r) => r.kind === 'footing').length,
  };
  const estados = { ok: 0, atencao: 0, critico: 0 };
  for (const r of resultados) estados[r.estado] += 1;
  const ordenadosPorUtil = [...resultados].sort((a, b) => (b.utilizacao - a.utilizacao) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const critico = ordenadosPorUtil[0] ?? null;
  const avisos = resultados
    .filter((r) => r.estado !== 'ok')
    .sort(compararId)
    .slice(0, 50)
    .map((r) => `${r.id} (${r.tipoRotulo}): utilização ${(r.utilizacao * 100).toFixed(1)}% — ${r.estado}`);
  return {
    versao: 1,
    projeto: modelo.nome,
    motor,
    padroes: {
      cargaUsoVigaKNm: padroes.cargaUsoVigaKNm,
      cargaPadraoPilarKN: padroes.cargaPadraoPilarKN,
      tensaoAdmissivelSoloKPa: padroes.tensaoAdmissivelSoloKPa,
      limiteEsbeltez: padroes.limiteEsbeltez,
      flechaDivisor: padroes.flechaDivisor,
    },
    total: resultados.length,
    contagem,
    estados,
    critico: critico
      ? { id: critico.id, kind: critico.kind, tipoNome: critico.tipoNome, utilizacao: critico.utilizacao, estado: critico.estado }
      : null,
    avisos,
    avisosCount: estados.atencao + estados.critico,
    elementos: resultados.map((r) => ({
      id: r.id,
      kind: r.kind,
      nome: r.nome,
      tipoId: r.tipoId,
      tipoNome: r.tipoNome,
      material: r.materialNome,
      utilizacao: r.utilizacao,
      estado: r.estado,
    })),
  };
}

function normalizarPadroes(opcoes) {
  const o = opcoes && typeof opcoes === 'object' ? opcoes : {};
  return {
    ...PADROES,
    ...(typeof o.cargaUsoVigaKNm === 'number' && Number.isFinite(o.cargaUsoVigaKNm) && o.cargaUsoVigaKNm >= 0 ? { cargaUsoVigaKNm: o.cargaUsoVigaKNm } : {}),
    ...(typeof o.cargaPadraoPilarKN === 'number' && Number.isFinite(o.cargaPadraoPilarKN) && o.cargaPadraoPilarKN >= 0 ? { cargaPadraoPilarKN: o.cargaPadraoPilarKN } : {}),
    ...(typeof o.tensaoAdmissivelSoloKPa === 'number' && Number.isFinite(o.tensaoAdmissivelSoloKPa) && o.tensaoAdmissivelSoloKPa > 0 ? { tensaoAdmissivelSoloKPa: o.tensaoAdmissivelSoloKPa } : {}),
  };
}

/** Cálculo síncrono completo (usado pelo exportador HTML e pelos testes). */
export function calcularAnalise(project, solver = criarSolverJs(), opcoes = {}) {
  const padroes = normalizarPadroes(opcoes);
  const modelo = extrairModelo(project);
  const reacoes = new Map();
  const resultadosVigas = [];
  for (const viga of modelo.vigas) {
    const r = calcularViga(viga, solver, padroes);
    resultadosVigas.push(r);
    acumularReacoes(modelo, r, reacoes, padroes);
  }
  const resultadosPilares = [];
  const pilaresPorId = new Map();
  for (const pilar of modelo.pilares) {
    const r = calcularPilar(pilar, reacoes, solver, padroes);
    resultadosPilares.push(r);
    pilaresPorId.set(pilar.id, r);
  }
  const resultadosSapatas = [];
  for (const sapata of modelo.sapatas) {
    resultadosSapatas.push(calcularSapata(sapata, modelo, pilaresPorId, solver, padroes));
  }
  const resultados = [...resultadosVigas, ...resultadosPilares, ...resultadosSapatas].sort(compararId);
  const resumo = montarResumo(modelo, resultados, solver.motor ?? 'js', padroes);
  return { modelo, resultados, resumo, padroes };
}

function lancarSeAbortado(signal) {
  if (signal && signal.aborted) throw new Error('cancelado');
}

const cederTurno = () => new Promise((resolve) => setTimeout(resolve, 0));

async function calcularAsync(modelo, solver, padroes, signal, progress) {
  const total = modelo.vigas.length + modelo.pilares.length + modelo.sapatas.length;
  let feitos = 0;
  const reportar = (mensagem) => {
    lancarSeAbortado(signal);
    if (typeof progress === 'function' && total > 0) {
      const fracao = 0.12 + 0.82 * (feitos / total);
      progress(Math.min(0.94, Math.max(0.12, fracao)), mensagem.slice(0, 160));
    }
  };
  const depoisDeCada = async () => {
    if (feitos > 0 && feitos % 16 === 0) await cederTurno();
    lancarSeAbortado(signal);
  };

  const reacoes = new Map();
  const resultadosVigas = [];
  for (const viga of modelo.vigas) {
    lancarSeAbortado(signal);
    const r = calcularViga(viga, solver, padroes);
    resultadosVigas.push(r);
    acumularReacoes(modelo, r, reacoes, padroes);
    feitos += 1;
    reportar(`Analisando viga ${viga.id}`);
    await depoisDeCada();
  }

  const resultadosPilares = [];
  const pilaresPorId = new Map();
  for (const pilar of modelo.pilares) {
    lancarSeAbortado(signal);
    const r = calcularPilar(pilar, reacoes, solver, padroes);
    resultadosPilares.push(r);
    pilaresPorId.set(pilar.id, r);
    feitos += 1;
    reportar(`Analisando pilar ${pilar.id}`);
    await depoisDeCada();
  }

  const resultadosSapatas = [];
  for (const sapata of modelo.sapatas) {
    lancarSeAbortado(signal);
    const r = calcularSapata(sapata, modelo, pilaresPorId, solver, padroes);
    resultadosSapatas.push(r);
    feitos += 1;
    reportar(`Analisando sapata ${sapata.id}`);
    await depoisDeCada();
  }

  lancarSeAbortado(signal);
  const resultados = [...resultadosVigas, ...resultadosPilares, ...resultadosSapatas].sort(compararId);
  const resumo = montarResumo(modelo, resultados, solver.motor ?? 'js', padroes);
  return { modelo, resultados, resumo, padroes };
}

// ---- sobreposição, resumo e mensagem ----------------------------------------------------------------------

function montarOverlay(resultados) {
  const colors = {};
  for (const r of resultados) colors[r.id] = r.cor;
  return {
    layers: [{ kind: 'elements', colors }],
    legend: {
      title: 'Taxa de utilização',
      items: [
        { color: CORES.ok, label: 'OK (≤ 75%)', value: '≤ 0,75' },
        { color: CORES.atencao, label: 'Atenção (75%–100%)', value: '0,75–1,00' },
        { color: CORES.critico, label: 'Crítico (> 100%)', value: '> 1,00' },
      ],
    },
  };
}

function formatarPercentual(valor) {
  return `${(numFinito(valor) * 100).toFixed(1).replace('.', ',')}%`;
}

function rotuloEstado(estado) {
  return estado === 'critico' ? 'crítico' : estado === 'atencao' ? 'atenção' : 'ok';
}

function montarMensagem(resumo) {
  const c = resumo.critico;
  const criticoTxt = c
    ? `${c.id} (${formatarPercentual(c.utilizacao)}, ${rotuloEstado(c.estado)})`
    : 'nenhum';
  const cont = resumo.contagem;
  return {
    title: { pt: 'Análise estrutural', en: 'Structural analysis' },
    message: {
      pt: [
        `Elementos analisados: ${resumo.total} (${cont.vigas} viga(s), ${cont.pilares} pilar(es), ${cont.sapatas} sapata(s)).`,
        `Crítico: ${criticoTxt}.`,
        `Avisos: ${resumo.avisosCount} (${resumo.estados.ok} ok, ${resumo.estados.atencao} atenção, ${resumo.estados.critico} crítico).`,
        `Motor: ${resumo.motor === 'wasm' ? 'WASM' : 'JS (fallback)'}. Pré-dimensionamento simplificado — não substitui projeto/norma.`,
      ].join('\n'),
      en: [
        `Elements analyzed: ${resumo.total} (${cont.vigas} beam(s), ${cont.pilares} column(s), ${cont.sapatas} footing(s)).`,
        `Critical: ${criticoTxt}.`,
        `Warnings: ${resumo.avisosCount} (${resumo.estados.ok} ok, ${resumo.estados.atencao} attention, ${resumo.estados.critico} critical).`,
        `Engine: ${resumo.motor === 'wasm' ? 'WASM' : 'JS (fallback)'}. Simplified preliminary sizing — not a substitute for a design code.`,
      ].join('\n'),
    },
  };
}

// ---- handlers ---------------------------------------------------------------------------------------------

/** Comando "Analisar estrutura": roda em ctx.jobs.run e publica overlay + resumo em ctx.data. */
export async function analisar(ctx) {
  if (!ctx || !ctx.model || typeof ctx.model.read !== 'function') {
    return {
      title: { pt: 'Análise estrutural', en: 'Structural analysis' },
      message: {
        pt: 'Falta a permissão "Ler o modelo" (model.read).',
        en: 'The "Read the model" (model.read) permission is missing.',
      },
    };
  }
  if (!ctx.jobs || typeof ctx.jobs.run !== 'function') {
    return {
      title: { pt: 'Análise estrutural', en: 'Structural analysis' },
      message: {
        pt: 'Falta a permissão "Rodar tarefas" (jobs.run).',
        en: 'The "Run background tasks" (jobs.run) permission is missing.',
      },
    };
  }

  const executar = async (signal, progress) => {
    const informar = (fracao, mensagem) => {
      if (typeof progress === 'function') progress(fracao, String(mensagem).slice(0, 160));
    };
    lancarSeAbortado(signal);
    informar(0.02, 'Carregando solver');
    const solver = await carregarSolver(ctx);
    lancarSeAbortado(signal);
    informar(0.06, 'Lendo o modelo');
    const project = await ctx.model.read();
    lancarSeAbortado(signal);
    informar(0.1, 'Extraindo elementos estruturais');
    const modelo = extrairModelo(project);
    if (!modelo.temEstrutura) return { vazio: true };
    const padroes = normalizarPadroes();
    const analise = await calcularAsync(modelo, solver, padroes, signal, progress);
    lancarSeAbortado(signal);
    informar(0.96, 'Montando sobreposição e resumo');
    if (ctx.overlay && typeof ctx.overlay.set === 'function') {
      await ctx.overlay.set(montarOverlay(analise.resultados));
    }
    lancarSeAbortado(signal);
    const resumoGuardado = {
      ...analise.resumo,
      geradoEm: new Date().toISOString(),
    };
    if (ctx.data && typeof ctx.data.set === 'function') {
      try {
        await ctx.data.set('ultimoResultado', resumoGuardado);
      } catch (e) {
        ctx.log?.warn?.(`não foi possível guardar ultimoResultado: ${e && e.message ? e.message : String(e)}`);
      }
    }
    lancarSeAbortado(signal);
    informar(1, 'Concluído');
    return montarMensagem(analise.resumo);
  };

  try {
    const job = await ctx.jobs.run({ name: 'Análise estrutural', run: executar });
    const resultado = job && typeof job === 'object' && 'done' in job ? await job.done : job;
    if (resultado && resultado.vazio === true) {
      return {
        title: { pt: 'Análise estrutural', en: 'Structural analysis' },
        message: {
          pt: 'Nenhum elemento estrutural (pilar, viga ou sapata) encontrado no projeto. Adicione pilares, vigas ou sapatas e rode a análise novamente.',
          en: 'No structural element (column, beam or footing) was found in the project. Add columns, beams or footings and run the analysis again.',
        },
      };
    }
    return resultado;
  } catch (e) {
    const msg = e && e.message ? String(e.message) : String(e);
    if (/cancel/i.test(msg) || (e && e.name === 'AbortError')) {
      return {
        title: { pt: 'Análise estrutural', en: 'Structural analysis' },
        message: {
          pt: 'Análise cancelada pelo usuário.',
          en: 'Analysis cancelled by the user.',
        },
      };
    }
    throw e;
  }
}

// ---- relatório HTML ---------------------------------------------------------------------------------------

function escHtml(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(valor, casas = 2) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return '—';
  return valor.toFixed(casas).replace('.', ',');
}

function fmtPct(valor) {
  return `${fmt(numFinito(valor) * 100, 1)}%`;
}

function verificacaoHtml(r) {
  const v = r.verificacao;
  if (r.kind === 'beam') {
    return [
      `L = ${fmt(v.comprimentoM)} m`,
      `q = ${fmt(v.qKNm)} kN/m`,
      `M = ${fmt(v.momentoKNm)} kN·m`,
      `V = ${fmt(v.cortanteKN)} kN`,
      `flecha = ${fmt(v.flechaM * 1000)} mm (limite ${fmt(v.flechaLimiteM * 1000)} mm; ${fmtPct(v.flechaUtilizacao)})`,
      `σ = ${fmt(v.tensaoMPa, 3)} MPa / ${fmt(v.resistenciaMPa, 1)} MPa (${fmtPct(v.tensaoUtilizacao)})`,
    ].join('<br>');
  }
  if (r.kind === 'column') {
    return [
      `H = ${fmt(v.alturaM)} m`,
      `N = ${fmt(v.cargaKN)} kN (vigas ${fmt(v.reacaoVigasKN)} kN + peso ${fmt(v.pesoProprioKN)} kN)`,
      `σ = ${fmt(v.tensaoMPa, 3)} MPa / ${fmt(v.resistenciaMPa, 1)} MPa (${fmtPct(v.axialUtilizacao)})`,
      `esbeltez L/r = ${fmt(v.esbeltez, 1)} (limite ${fmt(v.limiteEsbeltez, 0)}; ${fmtPct(v.esbeltezUtilizacao)})`,
    ].join('<br>');
  }
  return [
    `Base = ${fmt(v.larguraM)} × ${fmt(v.comprimentoM)} m (${fmt(v.areaBaseM2)} m²)`,
    `N = ${fmt(v.cargaKN)} kN (pilar ${fmt(v.cargaPilarKN)} kN + peso ${fmt(v.pesoProprioKN)} kN)`,
    `p = ${fmt(v.pressaoKPa, 1)} kPa / ${fmt(v.tensaoAdmissivelKPa, 0)} kPa`,
  ].join('<br>');
}

/** Exportador HTML: recalcula a análise e devolve um relatório pt-BR autocontido (CSS inline). */
export async function relatorioHtml(ctx, input) {
  const dados = input && typeof input === 'object' ? input : {};
  let project = dados.project;
  if (!project && ctx && ctx.model && typeof ctx.model.read === 'function') {
    project = await ctx.model.read();
  }
  if (!project || typeof project !== 'object') throw new Error('relatorioHtml exige o projeto no input.');
  const solver = await carregarSolver(ctx);
  const analise = calcularAnalise(project, solver);
  const resumo = analise.resumo;
  const dataGeracao = new Date().toISOString();
  const nomeProjeto = resumo.projeto;

  const linhas = analise.resultados.map((r) => {
    const statusCor = CORES[r.estado];
    const statusTexto = r.estado === 'critico' ? 'Crítico' : r.estado === 'atencao' ? 'Atenção' : 'OK';
    return `<tr>
      <td><code>${escHtml(r.id)}</code></td>
      <td><strong>${escHtml(r.tipoRotulo)}</strong> — ${escHtml(r.nome)}<br><small>${escHtml(r.tipoNome)} (${escHtml(r.tipoId)})</small></td>
      <td>${escHtml(r.materialNome)}</td>
      <td class="num">${fmtPct(r.utilizacao)}</td>
      <td>${verificacaoHtml(r)}</td>
      <td><span class="badge" style="background:${statusCor}">${statusTexto}</span></td>
    </tr>`;
  }).join('\n');

  const critico = resumo.critico
    ? `<strong>${escHtml(resumo.critico.id)}</strong> (${escHtml(resumo.critico.tipoNome)}) — ${fmtPct(resumo.critico.utilizacao)} (${escHtml(resumo.critico.estado)})`
    : 'nenhum';
  const avisosHtml = resumo.avisos.length
    ? `<ul>${resumo.avisos.map((a) => `<li>${escHtml(a)}</li>`).join('')}</ul>`
    : '<p>Nenhum aviso: todos os elementos ficaram com utilização ≤ 75%.</p>';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(nomeProjeto)} — Análise estrutural</title>
<style>
  :root { color-scheme: light; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 2rem auto; max-width: 1200px; padding: 0 1rem; color: #1f2937; background: #fff; line-height: 1.45; }
  h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
  h2 { font-size: 1.1rem; margin: 1.75rem 0 .5rem; border-bottom: 1px solid #e5e7eb; padding-bottom: .25rem; }
  .meta { color: #6b7280; font-size: .85rem; }
  .aviso { background: #fef3c7; border: 1px solid #f59e0b; color: #78350f; padding: .75rem 1rem; border-radius: .5rem; margin: 1rem 0; }
  .cards { display: flex; flex-wrap: wrap; gap: .75rem; margin: 1rem 0; }
  .card { border: 1px solid #e5e7eb; border-radius: .5rem; padding: .6rem .9rem; min-width: 8rem; }
  .card .label { font-size: .75rem; color: #6b7280; text-transform: uppercase; letter-spacing: .04em; }
  .card .value { font-size: 1.25rem; font-weight: 600; }
  table { border-collapse: collapse; width: 100%; font-size: .88rem; margin: .75rem 0 1.5rem; }
  th, td { border: 1px solid #d1d5db; padding: .45rem .55rem; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; position: sticky; top: 0; }
  td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .85em; }
  small { color: #6b7280; }
  .badge { display: inline-block; color: #fff; font-weight: 600; padding: .15rem .5rem; border-radius: 999px; font-size: .78rem; white-space: nowrap; }
  .legenda { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; margin: .5rem 0 1rem; font-size: .85rem; }
  .swatch { display: inline-block; width: .9rem; height: .9rem; border-radius: .2rem; vertical-align: middle; margin-right: .35rem; border: 1px solid rgba(0,0,0,.15); }
  footer { margin-top: 2rem; color: #6b7280; font-size: .78rem; border-top: 1px solid #e5e7eb; padding-top: .75rem; }
</style>
</head>
<body>
<h1>${escHtml(nomeProjeto)} — Relatório de análise estrutural</h1>
<p class="meta">Gerado em ${escHtml(dataGeracao)} pelo suplemento <code>dev.hestia.analise-estrutural</code> · motor de cálculo: ${resumo.motor === 'wasm' ? 'WASM' : 'JS (fallback)'}</p>

<div class="aviso"><strong>Pré-dimensionamento simplificado.</strong> Este relatório usa vigas biapoiadas com carga uniforme, pilares com carga axial estimada e sapatas com pressão média no solo. Não inclui combinações normativas, análise matricial/FEM, flambagem detalhada, sismo/vento, excentricidades, estados límite de serviço completos nem detalhamento de armadura. <strong>Não substitui projeto estrutural nem verificação por norma.</strong></div>

<h2>Resumo</h2>
<div class="cards">
  <div class="card"><div class="label">Elementos</div><div class="value">${resumo.total}</div></div>
  <div class="card"><div class="label">Vigas</div><div class="value">${resumo.contagem.vigas}</div></div>
  <div class="card"><div class="label">Pilares</div><div class="value">${resumo.contagem.pilares}</div></div>
  <div class="card"><div class="label">Sapatas</div><div class="value">${resumo.contagem.sapatas}</div></div>
  <div class="card"><div class="label">OK</div><div class="value">${resumo.estados.ok}</div></div>
  <div class="card"><div class="label">Atenção</div><div class="value">${resumo.estados.atencao}</div></div>
  <div class="card"><div class="label">Crítico</div><div class="value">${resumo.estados.critico}</div></div>
</div>
<p>Elemento crítico: ${critico}.</p>
<p>Premissas: carga de uso em vigas ${fmt(analise.padroes.cargaUsoVigaKNm)} kN/m (somada ao peso próprio); carga padrão em pilar sem vigas ${fmt(analise.padroes.cargaPadraoPilarKN, 0)} kN; tensão admissível do solo ${fmt(analise.padroes.tensaoAdmissivelSoloKPa, 0)} kPa; limite de flecha L/${analise.padroes.flechaDivisor}; esbeltez limite ${analise.padroes.limiteEsbeltez}; resistência das vigas/pilares = resistência à compressão do material (fc/fy).</p>

<h2>Legenda — Taxa de utilização</h2>
<div class="legenda">
  <span><span class="swatch" style="background:${CORES.ok}"></span>OK (≤ 75%)</span>
  <span><span class="swatch" style="background:${CORES.atencao}"></span>Atenção (75%–100%)</span>
  <span><span class="swatch" style="background:${CORES.critico}"></span>Crítico (&gt; 100%)</span>
</div>

<h2>Avisos</h2>
${avisosHtml}

<h2>Elementos estruturais</h2>
<table>
<thead><tr><th>ID</th><th>Tipo / elemento</th><th>Material</th><th>Utilização</th><th>Verificação</th><th>Status</th></tr></thead>
<tbody>
${linhas || '<tr><td colspan="6">Nenhum elemento estrutural encontrado no projeto.</td></tr>'}
</tbody>
</table>

<footer>Relatório HTML autocontido gerado pelo suplemento de referência de análise estrutural do Hestia. Dados do projeto são tratados como texto e escapados.</footer>
</body>
</html>
`;
}
