// Aberturas (portas e janelas): ponto de entrada do módulo.
//   colocarAberturas(layout, brief, regras)             -> layout novo com `aberturas`
//   colocarAberturasComRelatorio(layout, brief, regras) -> { layout, avisos: [{ regra, mensagem }] }
// Não altera comodos, paredes nem escadas. Determinístico (sem acaso).
import { parsearParede } from './geom.js';
import { criarOraculo } from './oraculo.js';
import { colocarPortas, parametrosPorta } from './portas.js';
import { planejarJanelas, janelasProvisorias, finalizarJanelas, parametrosJanela } from './janelas.js';

function validarEntrada(layout, brief, regras) {
  if (!layout || !Array.isArray(layout.pavimentos) || !Array.isArray(layout.comodos) || !Array.isArray(layout.paredes)) {
    throw new Error('aberturas: layout inválido (pavimentos, comodos e paredes são obrigatórios)');
  }
  if (!regras || typeof regras.valor !== 'function') throw new Error('aberturas: regras inválidas (objeto Regras esperado)');
  if (!brief || typeof brief !== 'object' || !brief.lote) throw new Error('aberturas: brief inválido ("lote" ausente)');
}

function montarBase(layout, brief, regras) {
  const paredes = layout.paredes.map(parsearParede);
  const pavimentos = new Map(layout.pavimentos.map((p) => [p.indice, p]));
  const paredesPor = new Map();
  const comodosPor = new Map();
  for (const p of layout.pavimentos) {
    paredesPor.set(p.indice, paredes.filter((w) => w.pavimento === p.indice));
    comodosPor.set(p.indice, layout.comodos.filter((c) => c.pavimento === p.indice));
  }
  const semLayout = layout.pavimentos.length === 0;
  return {
    layout, brief, regras, paredes, pavimentos, paredesPor, comodosPor,
    paredePorId: new Map(paredes.map((w) => [w.id, w])),
    comodoPorId: new Map(layout.comodos.map((c) => [c.id, c])),
    briefComodo: new Map((brief.comodos ?? []).map((c) => [c.id, c])),
    eixos: layout.fachadas?.eixos ?? [],
    terreo: semLayout ? 0 : Math.min(...layout.pavimentos.map((p) => p.indice)),
    oraculo: criarOraculo(layout, brief, regras),
    PP: parametrosPorta(regras),
    P: parametrosJanela(regras),
  };
}

export function colocarAberturasComRelatorio(layout, brief, regras) {
  validarEntrada(layout, brief, regras);
  const saida = structuredClone(layout);
  saida.aberturas = [];
  const base = montarBase(saida, brief, regras);
  const avisos = [];

  const plano = planejarJanelas(base);
  avisos.push(...plano.avisos);
  const { portas, avisos: avisosPortas } = colocarPortas(base, (pav) => ({ necessaria: janelasProvisorias(base, plano.janelas, pav, 'necessaria'), minima: janelasProvisorias(base, plano.janelas, pav, 'minima') }));
  avisos.push(...avisosPortas);
  const { janelas, avisos: avisosJanelas } = finalizarJanelas(base, plano.janelas, portas, []);
  avisos.push(...avisosJanelas);

  saida.aberturas = [...portas, ...janelas];

  // Conflitos de aberturas que sobraram (ex.: porta sem posição livre): o relatório nunca fica mudo.
  const vistos = new Set(avisos.map((a) => `${a.regra}|${a.mensagem}`));
  for (const pav of [...base.pavimentos.keys()].sort((x, y) => x - y)) {
    const doPav = saida.aberturas.filter((a) => base.paredePorId.get(a.parede)?.pavimento === pav);
    for (const v of base.oraculo.todas(pav, doPav)) {
      const k = `${v.regra}|${v.mensagem}`;
      if (!vistos.has(k)) { vistos.add(k); avisos.push({ regra: v.regra, mensagem: v.mensagem }); }
    }
  }
  return { layout: saida, avisos };
}

export function colocarAberturas(layout, brief, regras) {
  return colocarAberturasComRelatorio(layout, brief, regras).layout;
}
