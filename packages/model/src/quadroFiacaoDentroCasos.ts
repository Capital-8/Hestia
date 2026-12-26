/* Quadros de prova de 12, 24 e 54 módulos para os testes da fiação dentro da caixa (só para testes). */
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  inicializarInteriorDoQuadroNovo,
  ligarAutomaticamenteQuadro,
  resultadoFiacaoDoQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

export function quadroDeProva(din: 12 | 24 | 54, montagem: 'embutir' | 'sobrepor' = 'embutir'): { p: Project; c: Component } {
  const p = createEmptyProject(`dentro-${din}`);
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const corrente = din === 54 ? 100 : 63;
  const modulos = [
    { id: 'g', tipo: 'GERAL', polos: 2, corrente },
    { id: 'dps', tipo: 'DPS', polos: 3, corrente: 20 },
    { id: 'dr', tipo: din === 54 ? 'DR4P' : 'DR2P', polos: din === 54 ? 4 : 2, corrente: din === 54 ? 100 : 40 },
  ] as ModuloQuadro[];
  const circuitos: Record<string, CircuitoEletrico> = {};
  let usados = modulos.reduce((s, m) => s + m.polos, 0);
  for (let n = 1; usados < din; n++) {
    const polos = n % 2 === 0 && usados + 2 <= din ? 2 : 1;
    const cid = `c${n}`;
    modulos.push({ id: `m${n}`, tipo: polos === 2 ? '2P' : '1P', polos, corrente: n % 5 === 0 ? 32 : 16, circuitoId: cid } as ModuloQuadro);
    circuitos[cid] = { id: cid, nome: `Circuito ${n}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [] };
    usados += polos;
  }
  p.circuitosEletricos = circuitos;
  const base: Component = { id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1, x: 0, y: 0, z: 1.2, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: din, montagem, mostrarInterior: true }, modulos };
  const dim = dimensoesBasicasDoQuadro(p, base);
  base.values = { ...base.values, L: dim.L, A: dim.A, P: dim.P };
  p.elements.qd = base;
  const com = inicializarInteriorDoQuadroNovo(p, base) as Component;
  const lig = ligarAutomaticamenteQuadro(p, com);
  const c: Component = { ...com, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  p.elements.qd = c;
  return { p, c };
}

/** Parede da caixa e recuo da boca, iguais aos do corpo 3D. */
const PAREDE_MM = 13;

/** Condutores cujo corpo (eixo mais o raio) entra na parede ou sai da caixa, com a pior medida de cada um. */
export function condutoresForaDaCaixa(p: Project, c: Component): string[] {
  const res = resultadoFiacaoDoQuadro(p, c);
  const out: string[] = [];
  for (const f of res.fios) {
    const rota = res.rotas.get(f.id)!;
    const r = rota.diametroMm / 2;
    let pior = 0;
    let onde = '';
    rota.pontos.forEach(([x, , z]) => {
      const falta = Math.max(PAREDE_MM - (x - r), x + r - (res.L - PAREDE_MM));
      if (falta > pior + 1e-6) { pior = falta; onde = `x=${x.toFixed(1)} z=${z.toFixed(1)}`; } // units-ok: relato interno de conferência do roteamento, lido pelos testes
    });
    if (pior > 1e-3) out.push(`${f.id} ${f.de}>${f.para} d=${rota.diametroMm} entra ${pior.toFixed(1)} mm (${onde})`); // units-ok: relato interno de conferência do roteamento, lido pelos testes
  }
  return out;
}
