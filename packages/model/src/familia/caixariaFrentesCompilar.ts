import { FITA_CAIXARIA, limparId } from './caixariaAfim.ts';
import { retanguloDaArea, type RetanguloMm } from './frentesGrade.ts';
import { gradeDaCaixaria } from './frentesModulo.ts';
import type { Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Compilação das FRENTES do módulo (B2): cada `FrenteModulo` de tipo 'porta' ou 'gavetas' vira peças de frente dentro do
 * retângulo da sua área (grade de `gradeDaCaixaria`). Frente sobreposta: y = -esp, à frente do corpo.
 * Área inválida ou tipo 'nenhuma' não gera peça (a validação fica em B1b). Valores em mm, como texto.
 * Porta: uma peça `cx_frente_<id>`, folga de 2 mm em volta. Gavetas: 3 peças `cx_frente_<id>_<k>`, folga de 3 mm entre
 * frentes e nas bordas. Sem `cx.frentes`, a lista é vazia e a família não muda.
 */

const FOLGA_PORTA = 2;
const FOLGA_GAVETA = 3;
const GAVETAS_PADRAO = 3;

const FITA4 = { n: FITA_CAIXARIA, s: FITA_CAIXARIA, l: FITA_CAIXARIA, o: FITA_CAIXARIA };

/** Arredonda a 0,001 mm e devolve o texto da fórmula (sem `-0`). */
function mm(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return String(r === 0 ? 0 : r);
}

function pecaPorta(id: string, grupo: string, r: RetanguloMm, esp: number): Peca | null {
  const largura = r.x1 - r.x0 - 2 * FOLGA_PORTA;
  const altura = r.z1 - r.z0 - 2 * FOLGA_PORTA;
  if (largura <= 0 || altura <= 0) return null;
  return {
    id: `cx_frente_${id}`,
    nome: 'Porta',
    papel: 'porta',
    eixo: 'y',
    origem: [mm(r.x0 + FOLGA_PORTA), mm(-esp), mm(r.z0 + FOLGA_PORTA)],
    tamanho: [mm(largura), mm(altura)],
    espessura: mm(esp),
    material: 'mat_porta',
    fita: FITA4,
    veio: 'b',
    grupo,
  };
}

function pecasGavetas(id: string, grupo: string, r: RetanguloMm, esp: number): Peca[] {
  const n = GAVETAS_PADRAO;
  const largura = r.x1 - r.x0 - 2 * FOLGA_GAVETA;
  const altura = (r.z1 - r.z0 - (n + 1) * FOLGA_GAVETA) / n;
  if (largura <= 0 || altura <= 0) return [];
  const pecas: Peca[] = [];
  for (let k = 1; k <= n; k++) {
    const z = r.z0 + FOLGA_GAVETA + (k - 1) * (altura + FOLGA_GAVETA);
    pecas.push({
      id: `cx_frente_${id}_${k}`,
      nome: `Frente de gaveta ${k}`,
      papel: 'frente_gaveta',
      eixo: 'y',
      origem: [mm(r.x0 + FOLGA_GAVETA), mm(-esp), mm(z)],
      tamanho: [mm(largura), mm(altura)],
      espessura: mm(esp),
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
 * o retângulo da sua área; área fora da grade ou sem espaço para a folga não gera peça.
 */
export function compilarFrentes(cx: Caixaria, L: number, A: number, P: number, esp: number): Peca[] {
  const registro = cx.frentes;
  if (!registro || registro.frentes.length === 0) return [];
  const grade = gradeDaCaixaria(cx, L, A, P, esp);
  const pecas: Peca[] = [];
  for (const frente of registro.frentes) {
    if (frente.tipo === 'nenhuma') continue;
    const r = retanguloDaArea(frente.area, grade);
    if (!r) continue;
    const id = limparId(frente.id);
    const grupo = frente.area.id;
    if (frente.tipo === 'porta') {
      const porta = pecaPorta(id, grupo, r, esp);
      if (porta) pecas.push(porta);
    } else {
      pecas.push(...pecasGavetas(id, grupo, r, esp));
    }
  }
  return pecas;
}
