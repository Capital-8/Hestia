/**
 * Posição de comprimento variável: barras de mesma bitola e forma em que só um trecho muda de uma para outra (o patamar
 * em ângulo) viram uma posição só. A marca vai na própria barra gerada; nada disso é gravado no projeto.
 */
import type { ArmaduraBarra } from './armadura.ts';
import { formaTrechosDaBarra } from './formaTrechos.ts';
import { chavePosicaoBarra, formaDaBarra } from './tabelaFerros.ts';

/** Diferença (cm) que ainda conta como o mesmo trecho fixo (ajuste de ponta numa viga em viés). */
const FOLGA_CM = 3;

interface Grupo {
  barras: ArmaduraBarra[];
  invertido?: boolean;
  marca: string;
  cms: number[];
  angulos: number[];
}

interface Familia {
  grupos: Grupo[];
  /** Trecho que varia; -1 enquanto só há um membro. */
  trecho: number;
}

/** O grupo na ordem (direta ou invertida) que mais se parece com o primeiro da família, ou null se não couber nela. */
function encaixar(f: Familia, g: Grupo): { g: Grupo; trecho: number } | null {
  const base = f.grupos[0]!;
  if (base.marca !== g.marca || base.cms.length !== g.cms.length) return null;
  const invertido: Grupo = { ...g, invertido: true, cms: [...g.cms].reverse(), angulos: [...g.angulos].reverse() };
  for (const q of [g, invertido]) {
    if (q.angulos.some((a, i) => Math.abs(a - base.angulos[i]!) > 3)) continue;
    const diferentes = q.cms.flatMap((c, i) => (Math.abs(c - base.cms[i]!) > FOLGA_CM ? [i] : []));
    if (f.trecho >= 0) {
      if (diferentes.every((i) => i === f.trecho)) return { g: q, trecho: f.trecho };
    } else if (diferentes.length === 1) return { g: q, trecho: diferentes[0]! };
  }
  return null;
}

export function marcarVariaveis(barras: readonly ArmaduraBarra[]): void {
  const porChave = new Map<string, Grupo>();
  for (const b of barras) {
    if (b.variavel) return;
    const forma = formaDaBarra(b);
    const chave = chavePosicaoBarra(b, forma);
    const g = porChave.get(chave);
    if (g) {
      g.barras.push(b);
      continue;
    }
    const t = formaTrechosDaBarra(b);
    if (!t || t.anelRaioM) continue;
    porChave.set(chave, {
      barras: [b],
      marca: `${b.bitolaMm}|${b.material ?? ''}|${b.papel}|${b.face ?? ''}`,
      // Cada trecho arredondado sozinho: o mesmo comprimento real dá sempre o mesmo número.
      cms: t.trechos.map((x) => Math.round(x.mm / 10)),
      angulos: t.dobras.map((d) => d.anguloGraus),
    });
  }
  const familias: Familia[] = [];
  // Só entram as posições soltas (uma ou duas barras): a malha regular continua com a posição dela.
  for (const g of [...porChave.values()].filter((x) => x.barras.length <= 2)) {
    let entrou = false;
    for (const f of familias) {
      const e = encaixar(f, g);
      if (!e) continue;
      f.grupos.push(e.g);
      f.trecho = e.trecho;
      entrou = true;
      break;
    }
    if (!entrou) familias.push({ grupos: [g], trecho: -1 });
  }
  familias.filter((f) => f.grupos.length >= 3).forEach((f, k) => {
    const chave = `var|${f.grupos[0]!.marca}|${f.grupos[0]!.cms.length}|${k}`;
    const faixa = f.grupos[0]!.cms.map((_c, i): [number, number] => [Math.min(...f.grupos.map((g) => g.cms[i]!)), Math.max(...f.grupos.map((g) => g.cms[i]!))]);
    for (const g of f.grupos) {
      for (const b of g.barras) {
        const t = formaTrechosDaBarra(b)!;
        const invertido = !!g.invertido;
        b.variavel = { chave, cms: t.trechos.map((x) => Math.round(x.mm / 10)), faixa: invertido ? [...faixa].reverse() : faixa };
      }
    }
  });
}
