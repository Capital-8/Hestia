import type { Ferragem, Peca } from '../tipos.ts';
import { bloco, placaX, placaY } from './novosApoio.ts';

/*
 * Estrutura dos estofados da Biblioteca (sofá, sofá em L e poltrona), montada como na tapeçaria: fundo de chapa fina, quadro
 * de sarrafos sob o assento com travessas internas, braços em caixa (dois painéis e sarrafos), quadro das costas com
 * montantes e travessa superior, e espumas cortadas por fora. São as peças da lista de corte; no 3D aparece o estofado
 * (`estofadosCorpos.ts`). Nada se atravessa: cada peça encosta na vizinha. Medidas em mm.
 *
 * As fórmulas usam os parâmetros do sofá: `hp` (pés), `zAss` (topo do quadro), `hB` (topo do braço), `bracoL`, `encostoP`, `A`.
 */

/** Madeira maciça clara (pinus ou eucalipto) dos sarrafos. */
export const MACICA = 'comp_madeira_clara';
/** Parâmetro de chapa (6 mm) do fundo e dos painéis dos braços. */
export const CHAPA_FINA = 'chapaFina';
export const ESPUMA = 'mat_estofado';

/** Espessura do fundo, dos sarrafos do quadro, dos painéis do braço e da espuma externa. */
export const E_FUNDO = 6;
const E_SARRAFO = 25;
const E_PAINEL = 6;
const E_ESPUMA = 20;
const E_PERCINTA = 3;

type Q = { quando?: string; repetir?: string };
const z0 = `(hp + ${E_FUNDO})`;

/**
 * Fundo de chapa fina sob um trecho do estofado: recebe os pés, fecha o quadro por baixo e termina rente à madeira, por dentro
 * da espuma de fora. No sofá em L, `emenda` diz qual trecho não recua: a ala principal onde encosta na chaise (`direita`) e a
 * chaise na largura toda, que apoia a espuma do braço (`chaise`).
 */
export function fundoEstofado(id: string, nome: string, x: string, y: string, w: string, d: string, emenda?: 'direita' | 'chaise'): Peca {
  const xe = emenda === 'chaise' ? 0 : E_ESPUMA;
  const xd = emenda !== undefined ? 0 : E_ESPUMA;
  return bloco(id, nome, `(${x}) + ${xe}`, `(${y}) + ${E_ESPUMA}`, 'hp', `(${w}) - ${xe + xd}`, `(${d}) - ${2 * E_ESPUMA}`, E_FUNDO, CHAPA_FINA, { papel: 'base' });
}

/**
 * Quadro do assento entre os braços: travessas da frente e de trás, duas laterais e `n` internas, mais a espuma da frente.
 * As percintas vão esticadas da travessa da frente à de trás, duas em cada vão, e recebem a almofada.
 */
export function quadroAssento(p: string, onde: string, x: string, y: string, w: string, d: string, n: string): Peca[] {
  const h = `zAss - ${z0}`;
  const dentro = `(${d}) - ${2 * E_ESPUMA + 2 * E_SARRAFO}`;
  const y1 = `(${y}) + ${E_ESPUMA + E_SARRAFO}`;
  const vao = `(${w}) / ((${n}) + 1)`;
  const larg = `min(70, ${vao} * 0.36 - 30)`;
  const lado = '(i - 1 - 2 * floor((i - 1) / 2))';
  return [
    bloco(`${p}Percinta`, `Percinta elástica${onde}`, `(${x}) + ${vao} * (floor((i - 1) / 2) + 0.32 + 0.36 * ${lado}) - ${larg} / 2`, y1, `zAss - ${E_PERCINTA}`, larg, dentro, E_PERCINTA, 'comp_grafite', { papel: 'painel', repetir: `2 * ((${n}) + 1)` }),
    placaY(`${p}Frente`, `Travessa da frente do quadro${onde}`, 'travessa', x, `(${y}) + ${E_ESPUMA}`, z0, w, h, E_SARRAFO, MACICA, { veio: 'a' }),
    placaY(`${p}Tras`, `Travessa de trás do quadro${onde}`, 'travessa', x, `(${y}) + (${d}) - ${E_ESPUMA + E_SARRAFO}`, z0, w, h, E_SARRAFO, MACICA, { veio: 'a' }),
    placaX(`${p}LadoE`, `Lateral esquerda do quadro${onde}`, 'lateral', x, y1, z0, dentro, h, E_SARRAFO, MACICA, { veio: 'a' }),
    placaX(`${p}LadoD`, `Lateral direita do quadro${onde}`, 'lateral', `(${x}) + (${w}) - ${E_SARRAFO}`, y1, z0, dentro, h, E_SARRAFO, MACICA, { veio: 'a' }),
    placaX(`${p}Meio`, `Travessa interna do quadro${onde}`, 'travessa', `(${x}) + (${w}) * i / ((${n}) + 1) - ${E_SARRAFO / 2}`, y1, z0, dentro, h, E_SARRAFO, MACICA, { veio: 'a', repetir: n }),
    placaY(`${p}Espuma`, `Espuma da frente${onde} (20 mm)`, 'painel', x, y, z0, w, h, E_ESPUMA, ESPUMA),
  ];
}

/** Braço em caixa: painéis de chapa fina, dois montantes, travessa de cima e espumas da frente, de fora, de cima e de trás. */
export function caixaBraco(p: string, lado: 'esquerdo' | 'direito', x: string, y: string, d: string): Peca[] {
  const fora = lado === 'esquerdo' ? x : `(${x}) + bracoL - ${E_ESPUMA}`;
  const painel1 = lado === 'esquerdo' ? `(${x}) + ${E_ESPUMA}` : x;
  const miolo = `(${painel1}) + ${E_PAINEL}`;
  const painel2 = `(${painel1}) + bracoL - ${E_ESPUMA + E_PAINEL}`;
  const wMiolo = `bracoL - ${E_ESPUMA + 2 * E_PAINEL}`;
  const y1 = `(${y}) + ${E_ESPUMA}`;
  const dIn = `(${d}) - ${2 * E_ESPUMA}`;
  const hIn = `hB - ${E_ESPUMA} - ${z0}`;
  const n = `do braço ${lado}`;
  return [
    placaX(`${p}PainelA`, `Painel ${n} (chapa 6 mm, lado ${lado === 'esquerdo' ? 'de fora' : 'do assento'})`, 'painel', painel1, y1, z0, dIn, hIn, E_PAINEL, CHAPA_FINA),
    placaX(`${p}PainelB`, `Painel ${n} (chapa 6 mm, lado ${lado === 'esquerdo' ? 'do assento' : 'de fora'})`, 'painel', painel2, y1, z0, dIn, hIn, E_PAINEL, CHAPA_FINA),
    placaY(`${p}MontF`, `Montante da frente ${n}`, 'travessa', miolo, y1, z0, wMiolo, hIn, E_SARRAFO, MACICA, { veio: 'b' }),
    placaY(`${p}MontT`, `Montante de trás ${n}`, 'travessa', miolo, `(${y}) + (${d}) - ${E_ESPUMA + E_SARRAFO}`, z0, wMiolo, hIn, E_SARRAFO, MACICA, { veio: 'b' }),
    bloco(`${p}Topo`, `Travessa de cima ${n}`, miolo, `(${y1}) + ${E_SARRAFO}`, `hB - ${E_ESPUMA + E_SARRAFO}`, wMiolo, `(${dIn}) - ${2 * E_SARRAFO}`, E_SARRAFO, MACICA, { papel: 'travessa', veio: 'b' }),
    placaX(`${p}EspumaFora`, `Espuma de fora ${n} (20 mm)`, 'painel', fora, y1, z0, dIn, hIn, E_ESPUMA, ESPUMA),
    placaY(`${p}EspumaF`, `Espuma da frente ${n} (20 mm)`, 'painel', x, y, z0, 'bracoL', hIn, E_ESPUMA, ESPUMA),
    placaY(`${p}EspumaT`, `Espuma de trás ${n} (20 mm)`, 'painel', x, `(${y}) + (${d}) - ${E_ESPUMA}`, z0, 'bracoL', hIn, E_ESPUMA, ESPUMA),
    bloco(`${p}EspumaC`, `Espuma de cima ${n} (20 mm)`, x, y, `hB - ${E_ESPUMA}`, 'bracoL', d, E_ESPUMA, ESPUMA, { papel: 'painel' }),
  ];
}

/** Quadro das costas sobre o quadro do assento: `n` montantes, travessa de cima, espuma da frente e manta de trás. */
export function quadroCostas(p: string, onde: string, x: string, yFundo: string, w: string, n: string): Peca[] {
  const yQ = `(${yFundo}) - ${E_ESPUMA + E_SARRAFO}`;
  const topo = `A - ${E_ESPUMA}`;
  return [
    placaY(`${p}Montante`, `Montante das costas${onde}`, 'travessa', `(${x}) + ((${w}) - 60) * (i - 1) / ((${n}) - 1)`, yQ, 'zAss', '60', `${topo} - 60 - zAss`, E_SARRAFO, MACICA, { veio: 'b', repetir: n }),
    placaY(`${p}Topo`, `Travessa de cima das costas${onde}`, 'travessa', x, yQ, `${topo} - 60`, w, '60', E_SARRAFO, MACICA, { veio: 'a' }),
    placaY(p, `Espuma do encosto${onde}`, 'painel', x, `(${yFundo}) - encostoP`, 'zAss', w, `${topo} - zAss`, `encostoP - ${E_ESPUMA + E_SARRAFO}`, ESPUMA),
    placaY(`${p}Manta`, `Espuma de trás${onde} (20 mm)`, 'painel', x, `(${yFundo}) - ${E_ESPUMA}`, z0, w, `${topo} - ${z0}`, E_ESPUMA, ESPUMA),
    bloco(`${p}EspumaTopo`, `Espuma de cima das costas${onde} (20 mm)`, x, `(${yFundo}) - encostoP`, topo, w, 'encostoP', E_ESPUMA, ESPUMA, { papel: 'painel' }),
  ];
}

/** Espuma da almofada de assento, uma por lugar. */
export function espumaAssento(id: string, nome: string, x: string, y: string, w: string, d: string, extra: Q = {}): Peca {
  return bloco(id, nome, x, y, 'zAss', w, d, 'hAssento - zAss', ESPUMA, { papel: 'painel', ...extra });
}

/** Ferragens dos estofados: uma sapata por pé e cavilhas nos cantos dos quadros. */
export function insumosEstofado(pes: string, cavilhas: string): Ferragem[] {
  return [
    { id: 'pe', nome: 'Sapata de feltro', quantidade: pes },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: cavilhas },
  ];
}
