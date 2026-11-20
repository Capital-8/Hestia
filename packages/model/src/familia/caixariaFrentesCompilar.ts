import { FITA_CAIXARIA, addAfim, afim, avaliarAfim, formatarAfim, limparId, subAfim, type Afim } from './caixariaAfim.ts';
import { retanguloDaArea } from './frentesGrade.ts';
import { gradeAfimDaCaixaria } from './frentesModulo.ts';
import type { Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Compilação das FRENTES do módulo (B2): cada `FrenteModulo` de tipo 'porta' ou 'gavetas' vira peças de frente dentro do
 * retângulo da sua área (grade de `gradeAfimDaCaixaria`). Frente sobreposta: y = -esp, à frente do corpo.
 * Área inválida ou tipo 'nenhuma' não gera peça (a validação fica em B1b).
 * As posições e os tamanhos são FÓRMULAS (texto) em L, A e esp, como as peças da caixaria: acompanham a medida final
 * e o valor do parâmetro. Porta: uma peça `cx_frente_<id>`, folga de 2 mm em volta. Gavetas: 3 peças
 * `cx_frente_<id>_<k>`, folga de 3 mm entre frentes e nas bordas. Sem `cx.frentes`, a lista é vazia e a família não muda.
 * P não entra: as frentes ficam no plano y = -esp e a grade só tem divisórias em x e z.
 */

const FOLGA_PORTA = 2;
const FOLGA_GAVETA = 3;
const GAVETAS_PADRAO = 3;

const FITA4 = { n: FITA_CAIXARIA, s: FITA_CAIXARIA, l: FITA_CAIXARIA, o: FITA_CAIXARIA };

/** Retângulo de uma área em fórmulas: `x0`, `x1` em L; `z0`, `z1` em A. */
interface RetanguloAfim {
  x0: Afim;
  x1: Afim;
  z0: Afim;
  z1: Afim;
}

/** Valores de referência (mm) e espessura, só para decidir se uma peça tem tamanho positivo. */
interface Referencia {
  L: number;
  A: number;
  esp: number;
}

const texto = (a: Afim, dim: 'L' | 'A'): string => formatarAfim(a, dim);
const positivo = (a: Afim, dim: 'L' | 'A', ref: Referencia): boolean =>
  avaliarAfim(a, dim === 'L' ? ref.L : ref.A, ref.esp) > 0;
const entreParenteses = (s: string): string => (/\s/.test(s) ? `(${s})` : s);

function pecaPorta(id: string, grupo: string, r: RetanguloAfim, ref: Referencia): Peca | null {
  const largura = subAfim(subAfim(r.x1, r.x0), afim(0, 0, 2 * FOLGA_PORTA));
  const altura = subAfim(subAfim(r.z1, r.z0), afim(0, 0, 2 * FOLGA_PORTA));
  if (!positivo(largura, 'L', ref) || !positivo(altura, 'A', ref)) return null;
  return {
    id: `cx_frente_${id}`,
    nome: 'Porta',
    papel: 'porta',
    eixo: 'y',
    origem: [texto(addAfim(r.x0, afim(0, 0, FOLGA_PORTA)), 'L'), '-esp', texto(addAfim(r.z0, afim(0, 0, FOLGA_PORTA)), 'A')],
    tamanho: [texto(largura, 'L'), texto(altura, 'A')],
    espessura: 'esp',
    material: 'mat_porta',
    fita: FITA4,
    veio: 'b',
    grupo,
  };
}

function pecasGavetas(id: string, grupo: string, r: RetanguloAfim, ref: Referencia): Peca[] {
  const n = GAVETAS_PADRAO;
  const largura = subAfim(subAfim(r.x1, r.x0), afim(0, 0, 2 * FOLGA_GAVETA));
  // Altura de cada gaveta: (espaço da área − (n + 1) folgas) / n. Em fórmula, para acompanhar A e L.
  const espaco = subAfim(subAfim(r.z1, r.z0), afim(0, 0, (n + 1) * FOLGA_GAVETA));
  if (!positivo(largura, 'L', ref) || !positivo(espaco, 'A', ref)) return [];
  const altura = `(${texto(espaco, 'A')}) / ${n}`;
  const passo = `(${entreParenteses(altura)} + ${FOLGA_GAVETA})`;
  const primeira = addAfim(r.z0, afim(0, 0, FOLGA_GAVETA));
  const pecas: Peca[] = [];
  for (let k = 1; k <= n; k++) {
    const z = k === 1 ? texto(primeira, 'A') : `${texto(primeira, 'A')} + ${k - 1} * ${passo}`;
    pecas.push({
      id: `cx_frente_${id}_${k}`,
      nome: `Frente de gaveta ${k}`,
      papel: 'frente_gaveta',
      eixo: 'y',
      origem: [texto(addAfim(r.x0, afim(0, 0, FOLGA_GAVETA)), 'L'), '-esp', z],
      tamanho: [texto(largura, 'L'), altura],
      espessura: 'esp',
      material: 'mat_porta',
      fita: FITA4,
      veio: 'a',
      grupo,
    });
  }
  return pecas;
}

/**
 * Peças de frente de `cx` (L, A, P e `esp` em mm). Sem `cx.frentes` devolve `[]`. Cada frente usa a grade da caixa e
 * o retângulo da sua área, em fórmulas. `L`, `A` e `esp` também dão a referência para a ordem da grade (ver
 * `gradeAfimDaCaixaria`); área fora da grade ou sem espaço para a folga não gera peça.
 */
export function compilarFrentes(cx: Caixaria, L: number, A: number, P: number, esp: number): Peca[] {
  void P; // Frentes não dependem da profundidade (ver o comentário do módulo).
  const registro = cx.frentes;
  if (!registro || registro.frentes.length === 0) return [];
  const ref: Referencia = { L, A, esp };
  const grade = gradeAfimDaCaixaria(cx, L, A, esp);
  const pecas: Peca[] = [];
  for (const frente of registro.frentes) {
    if (frente.tipo === 'nenhuma') continue;
    const r = retanguloDaArea(frente.area, grade);
    if (!r) continue;
    const id = limparId(frente.id);
    const grupo = frente.area.id;
    if (frente.tipo === 'porta') {
      const porta = pecaPorta(id, grupo, r, ref);
      if (porta) pecas.push(porta);
    } else {
      pecas.push(...pecasGavetas(id, grupo, r, ref));
    }
  }
  return pecas;
}
