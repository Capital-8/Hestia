/**
 * Equilíbrio das folhas de um grupo: quando a última fica quase vazia, a última peça da folha anterior passa para ela
 * (e assim para trás), mantendo a ordem das peças e o número de folhas.
 */
import { sheetInnerBox, stampBoxOf, type Project, type Sheet } from '@hestia/model';
import { viewportModelPoint, type VistaDistribuivel } from '@hestia/render';
import type { FolhaPlanejada } from './pranchaComposicao.ts';

/** Parte mínima da área útil que cada folha do grupo deve ocupar depois do equilíbrio. */
export const OCUPACAO_MINIMA_DA_FOLHA = 0.45;

/** Peça da vista; a planta do pavimento e os quadros sem peça não mudam de folha. */
const pecaDe = (v: VistaDistribuivel): string | null => (v.elemento && !v.elemento.startsWith('nivel:') ? v.elemento : null);

/**
 * `compor` devolve a folha com exatamente as vistas pedidas (ou `null` se não couberem em uma). Sem solução em que
 * todas as folhas mexidas e a última fiquem no mínimo, devolve as folhas como vieram.
 */
export function equilibrarFolhas<F>(
  folhas: F[],
  grupos: readonly (readonly VistaDistribuivel[])[],
  compor: (vistas: VistaDistribuivel[]) => F | null,
  ocupacao: (folha: F) => number,
): F[] {
  const out = [...folhas];
  const atuais = grupos.map((g) => [...g]);
  for (let i = out.length - 1; i > 0 && ocupacao(out[i]!) < OCUPACAO_MINIMA_DA_FOLHA; i--) {
    let folha = out[i]!;
    while (ocupacao(folha) < OCUPACAO_MINIMA_DA_FOLHA) {
      const anterior = atuais[i - 1]!;
      const pecas = [...new Set(anterior.flatMap((v) => pecaDe(v) ?? []))];
      // A folha anterior nunca fica sem peça.
      if (pecas.length < 2) return folhas;
      const ultima = pecas.at(-1)!;
      const vistas = [...anterior.filter((v) => pecaDe(v) === ultima), ...atuais[i]!];
      const nova = compor(vistas);
      if (!nova) return folhas;
      atuais[i] = vistas;
      atuais[i - 1] = anterior.filter((v) => pecaDe(v) !== ultima);
      folha = nova;
    }
    const antes = compor(atuais[i - 1]!);
    if (!antes) return folhas;
    out[i] = folha;
    out[i - 1] = antes;
  }
  // A primeira folha não tem de quem receber: se ficou abaixo do mínimo, a cascata não serve.
  return out.length > 1 && out.some((f, i) => f !== folhas[i] && ocupacao(f) < OCUPACAO_MINIMA_DA_FOLHA) ? folhas : out;
}

/** Caixa na folha (mm, y para cima): desenho de uma peça, tabela (sem peça) ou área fixa, como o carimbo. */
export interface CaixaNaFolha {
  peca: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  fixa?: boolean;
}

const sobrepoe = (a: CaixaNaFolha, b: CaixaNaFolha): boolean => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

/**
 * As peças que começam na margem esquerda se leem de cima para baixo: põe os blocos delas nessa ordem, com os mesmos
 * espaços. Se um desenho passar a tocar as tabelas, a coluna de tabelas desce. Devolve o deslocamento vertical de cada
 * caixa, ou `null` quando ainda assim algo se sobrepõe ou sai por baixo.
 */
export function colunaNaOrdem(caixas: readonly CaixaNaFolha[], ordem: readonly string[], margem: { x: number; y: number }, folga = 4): number[] | null {
  const blocos = ordem.flatMap((peca) => {
    const doBloco = caixas.filter((v) => v.peca === peca);
    if (doBloco.length === 0 || Math.min(...doBloco.map((v) => v.x)) > margem.x + 0.01) return [];
    return [{ peca, y0: Math.min(...doBloco.map((v) => v.y)), y1: Math.max(...doBloco.map((v) => v.y + v.h)) }];
  });
  const porAltura = [...blocos].sort((a, b) => b.y1 - a.y1);
  const desloc = caixas.map(() => 0);
  if (porAltura.every((c, i) => c === blocos[i])) return desloc;
  const espacos = porAltura.slice(1).map((c, i) => porAltura[i]!.y0 - c.y1);
  let topo = porAltura[0]!.y1;
  for (const [i, c] of blocos.entries()) {
    for (const [j, v] of caixas.entries()) if (v.peca === c.peca) desloc[j] = topo - c.y1;
    topo -= c.y1 - c.y0 + (espacos[i] ?? 0);
  }
  const movidas = (): CaixaNaFolha[] => caixas.map((v, i) => ({ ...v, y: v.y + desloc[i]! }));
  const tabela = (v: CaixaNaFolha): boolean => v.peca === null && !v.fixa;
  const agora = movidas();
  const descida = Math.max(0, ...agora.flatMap((t) => (tabela(t) ? agora.filter((d) => d.peca !== null && sobrepoe(t, d)).map((d) => t.y + t.h - d.y + folga) : [])));
  if (descida > 0) caixas.forEach((v, i) => void (tabela(v) && (desloc[i] = -descida)));
  const fim = movidas();
  const ruim = fim.some((a, i) => desloc[i] !== 0 && (a.y < margem.y - 1e-6 || fim.some((b, j) => j !== i && sobrepoe(a, b))));
  return ruim ? null : desloc;
}

/** A folha rearranjada com as peças da coluna da esquerda na ordem das vistas; `null` quando a troca não cabe. */
export function emOrdemDeLeitura(project: Project, molde: Sheet, folha: FolhaPlanejada, vistas: readonly VistaDistribuivel[]): FolhaPlanejada | null {
  const elementos = new Map(vistas.map((v) => [v.id, v.elemento]));
  const ordem = [...new Set(vistas.flatMap((v) => v.elemento ?? []))];
  const formato: Sheet = { ...molde, size: folha.size, orientation: folha.orientation };
  const util = sheetInnerBox(formato);
  const caixas = folha.viewports.map((vp) => {
    const desenho = vp.view.kind === 'armaduraDetail' && !vp.view.desenho?.startsWith('tabela') ? elementos.get(`${vp.view.elementId}:${vp.view.desenho}`) : undefined;
    return { peca: desenho ?? null, x: vp.at.x, y: vp.at.y, w: vp.size.w, h: vp.size.h };
  });
  const desloc = colunaNaOrdem([...caixas, { peca: null, fixa: true, ...stampBoxOf(project, formato) }], ordem, { x: util.x0, y: util.y0 });
  if (!desloc) return null;
  const viewports = folha.viewports.map((vp, i) => {
    if (desloc[i] === 0) return vp;
    const movida = { ...vp, at: { x: vp.at.x, y: vp.at.y + desloc[i]! } };
    return { ...movida, anchorModel: viewportModelPoint(project, movida) };
  });
  return { ...folha, viewports };
}

/** Parte da área útil coberta pelas vistas da folha, no formato dela. */
export function ocupacaoDaFolha(molde: Sheet, folha: FolhaPlanejada): number {
  const util = sheetInnerBox({ ...molde, size: folha.size, orientation: folha.orientation });
  return folha.viewports.reduce((a, v) => a + v.size.w * v.size.h, 0) / ((util.x1 - util.x0) * (util.y1 - util.y0));
}
