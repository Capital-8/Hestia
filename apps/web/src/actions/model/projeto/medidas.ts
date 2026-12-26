/**
 * Defeitos de planta que a nota arquitetônica não enxerga, cada um como uma medida sobre a planta pronta (paredes,
 * portas, janelas e móveis). A escolha da planta desconta o peso de cada um: assim o defeito some pela escolha, e não
 * por ajuste caso a caso.
 */

import { exigencias } from './exigencias.ts';
import type { GeometriaPavimento, Trecho } from './geometria.ts';
import { caixaDoMovel, type Movel } from './mobilia/espaco.ts';
import { areaComodo, areaRet, type Comodo, type Planta, type Programa, type Ret } from './tipos.ts';

export interface Defeito {
  readonly regra: string;
  /** Pontos perdidos na escolha. */
  readonly peso: number;
  readonly detalhe: string;
}

export interface PlantaMedivel {
  readonly planta: Planta;
  readonly geometrias: readonly GeometriaPavimento[];
  readonly moveis?: readonly (readonly Movel[])[];
}

const BANCADA = new Set(['fam_base_pia', 'fam_base_cooktop', 'fam_base_gavetas', 'fam_armario_baixo', 'fam_bancada_alta']);
const MESAS = new Set(['fam_mesa_cadeiras', 'fam_mesa_jantar']);
const deitado = (t: Trecho): boolean => Math.abs(t.a.y - t.b.y) < 1e-6;
const vaoEntre = (a: Ret, b: Ret): number => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

/** Panos de parede para fora, do lado da rua (o cômodo fica acima deles). */
function paraARua(g: GeometriaPavimento, comodo: string, abertos: ReadonlySet<string>): Trecho[] {
  return g.trechos.filter((t) => t.tipo === 'externa' && deitado(t) && t.entre[1] === comodo && (t.entre[0] === 'exterior' || abertos.has(t.entre[0])));
}

/** Banheiro ocupando a fachada da rua: vira uma parede quase cega onde devia haver um quarto. */
export function banhosNaFrente(planta: Planta, geometrias: readonly GeometriaPavimento[]): Comodo[] {
  return planta.pavimentos.flatMap((pav, i) => {
    const abertos = new Set(pav.comodos.filter((c) => c.uso === 'varanda').map((c) => c.chave));
    return pav.comodos.filter((c) => c.uso === 'banho' && paraARua(geometrias[i]!, c.chave, abertos).length > 0);
  });
}

/** O banheiro social na frente pesa mais que o da suíte, que ao menos faz canto. */
export const pesoDoBanhoNaFrente = (c: Comodo): number => (c.suite ? 0.4 : 0.9);

/** Degraus de menos de 0,9 m no contorno coberto do térreo: emendas de telhado com cara de erro. */
export function dentes(planta: Planta): number {
  let n = 0;
  for (const pav of planta.pavimentos) {
    const rets = pav.comodos.flatMap((c) => c.rets);
    for (const [fixo, ini, fim] of [['y0', 'x0', 'x1'], ['y1', 'x0', 'x1'], ['x0', 'y0', 'y1'], ['x1', 'y0', 'y1']] as const) {
      const sentido = fixo.endsWith('0') ? -1 : 1;
      const cortes = [...new Set(rets.flatMap((r) => [r[ini], r[fim]]))].sort((a, b) => a - b);
      // Perfil do lado: em cada faixa, o ponto mais saliente.
      const perfil = cortes.slice(0, -1).map((a, k) => {
        const meio = (a + cortes[k + 1]!) / 2;
        const aqui = rets.filter((r) => r[ini] < meio && r[fim] > meio).map((r) => r[fixo] * sentido);
        return aqui.length ? Math.max(...aqui) : null;
      });
      for (let k = 1; k < perfil.length; k++) {
        const a = perfil[k - 1];
        const b = perfil[k];
        if (a === null || b === null || a === undefined || b === undefined) continue;
        const d = Math.abs(a - b);
        if (d > 0.05 && d < 0.9 - 1e-6) n++;
      }
    }
  }
  return n;
}

function bancadaDaCozinha(moveis: readonly Movel[], chave: string): number {
  return moveis.filter((m) => m.ambiente === chave && BANCADA.has(m.familia)).reduce((s, m) => s + m.L, 0);
}

/** Janelas na parede em que a TV ou o sofá estão encostados, na frente deles. */
function janelaAtras(g: GeometriaPavimento, m: Movel): boolean {
  const r = caixaDoMovel(m);
  return g.janelas.some((j) => {
    if (j.ambiente !== m.ambiente) return false;
    const h = deitado(j.trecho);
    const linha = h ? j.trecho.a.y : j.trecho.a.x;
    const costas = m.frente === 'N' ? r.y0 : m.frente === 'S' ? r.y1 : m.frente === 'L' ? r.x0 : r.x1;
    if ((m.frente === 'N' || m.frente === 'S') !== h || Math.abs(costas - linha) > 0.3) return false;
    const c = (h ? j.trecho.a.x : j.trecho.a.y) + j.posicao;
    const [de, ate] = h ? [r.x0, r.x1] : [r.y0, r.y1];
    return Math.min(ate, c + j.largura / 2) - Math.max(de, c - j.largura / 2) >= 0.6;
  });
}

/** Trecho de parede da frente, a partir do qual a falta de abertura aparece na fachada (m). */
const FRENTE_CEGA = 2.2;

/** Comprimentos dos panos da frente do volume sem porta nem janela. */
export function frenteCega(g: GeometriaPavimento, usoDe: ReadonlyMap<string, Comodo['uso']>): number[] {
  const out: number[] = [];
  for (const t of g.trechos) {
    if (t.tipo !== 'externa' || !deitado(t)) continue;
    const [sul, dentro] = t.entre;
    if (sul !== 'exterior' && usoDe.get(sul) !== 'varanda') continue;
    if (usoDe.get(dentro) === 'varanda' || usoDe.get(dentro) === 'garagem') continue;
    const vaos = [
      ...g.janelas.filter((j) => j.trecho.chave === t.chave).map((j) => ({ s: j.posicao, l: j.largura })),
      ...g.portas.filter((d) => d.trecho.chave === t.chave).map((d) => ({ s: d.posicao, l: d.largura })),
    ];
    if (vaos.length === 0 && t.b.x - t.a.x >= FRENTE_CEGA) out.push(t.b.x - t.a.x);
  }
  return out;
}

export function defeitosDaPlanta(s: PlantaMedivel, p: Programa): Defeito[] {
  const out: Defeito[] = [];
  const por = (regra: string, peso: number, detalhe: string): void => {
    out.push({ regra, peso, detalhe });
  };
  for (const c of banhosNaFrente(s.planta, s.geometrias)) por('banho.na_frente', pesoDoBanhoNaFrente(c), c.nome);
  const n = dentes(s.planta);
  if (n > 0) por('volume.dente', Math.min(1.5, n * 0.45), `${n} degrau(s) de menos de 0,9 m no contorno`);

  s.planta.pavimentos.forEach((pav, i) => {
    const g = s.geometrias[i]!;
    const moveis = s.moveis?.[i] ?? [];
    const usoDe = new Map(pav.comodos.map((c) => [c.chave, c.uso] as const));
    const soltos = (chave: string): Movel[] => moveis.filter((m) => m.ambiente === chave);
    for (const c of pav.comodos) {
      const meus = soltos(c.chave);
      if (c.uso === 'cozinha' && moveis.length > 0) {
        const L = bancadaDaCozinha(moveis, c.chave);
        const minimo = areaComodo(c) >= 10 ? 3 : 2.4;
        if (L < minimo - 0.05) por('cozinha.bancada', 0.5 + (minimo - L) * 0.6, `${c.nome}: ${L.toFixed(1)} m de bancada`); // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação
      }
      for (const m of meus) {
        if ((m.familia === 'fam_sofa' || m.familia === 'fam_painel_ripado_rack') && janelaAtras(g, m)) {
          por('estar.janela_atras', 0.8, `${c.nome}: ${m.familia === 'fam_sofa' ? 'sofá' : 'TV'} na frente de janela`);
        }
      }
      const sofa = meus.find((m) => m.familia === 'fam_sofa');
      const rack = meus.find((m) => m.familia === 'fam_painel_ripado_rack');
      if (sofa && rack && vaoEntre(caixaDoMovel(sofa), caixaDoMovel(rack)) < 2.2 - 1e-6) por('estar.tv_perto', 0.6, `${c.nome}: TV a menos de 2,2 m do sofá`);
      const mesa = moveis.find((m) => m.ambiente === c.chave && MESAS.has(m.familia));
      if (mesa && sofa && vaoEntre(caixaDoMovel(mesa), caixaDoMovel(sofa)) < 0.3) por('estar.mesa_no_sofa', 0.6, `${c.nome}: mesa colada no sofá`);
      if (c.uso === 'quarto' && meus.some((m) => m.familia === 'fam_cama') && meus.filter((m) => m.familia === 'fam_criado_mudo').length < 2) {
        por('quarto.um_criado', c.suite ? 0.35 : 0.15, `${c.nome}: criado-mudo de um lado só`);
      }
    }
    for (const metros of frenteCega(g, usoDe)) por('fachada.cega', 0.4, `${metros.toFixed(1)} m de parede da frente sem abertura`); // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação
    for (const j of g.janelas) {
      if (usoDe.get(j.ambiente) !== 'banho') continue;
      const outro = j.trecho.entre[0] === j.ambiente ? j.trecho.entre[1] : j.trecho.entre[0];
      if (usoDe.get(outro) === 'varanda') por('banho.janela_na_varanda', 0.7, `janela de banheiro para varanda`);
    }
  });

  const terreo = s.planta.pavimentos[0]!;
  const liga = (a: string, b: string): boolean => terreo.ligacoes.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  const jantar = terreo.comodos.find((c) => c.uso === 'jantar');
  if (jantar && !liga('cozinha', jantar.chave)) por('cozinha.longe_da_mesa', 0.8, 'cozinha sem ligação direta com o jantar');

  // Saída do convívio para os fundos: sem ela o quintal só se alcança pelo serviço.
  const convivio = new Set(terreo.comodos.filter((c) => c.uso === 'sala' || c.uso === 'jantar' || (c.uso === 'varanda' && c.chave === 'gourmet')).map((c) => c.chave));
  const fundo = Math.max(...terreo.comodos.flatMap((c) => c.rets.map((r) => r.y1)));
  const saiAosFundos = terreo.comodos.some((c) => c.chave === 'gourmet') || s.geometrias[0]!.portas.some((d) => d.tipo === 'correr' && convivio.has(d.destino) && d.trecho.entre.includes('exterior'));
  if (!saiAosFundos && fundo < p.profundidadeMax + 1) por('lazer.sem_saida', 0.35, 'sem porta do convívio para o quintal');

  // Circulação inchada: hall e corredor acima de 12% da área fechada.
  for (const pav of s.planta.pavimentos) {
    const fechados = pav.comodos.filter((c) => c.uso !== 'varanda' && c.uso !== 'garagem');
    const total = fechados.reduce((t, c) => t + c.rets.reduce((u, r) => u + areaRet(r), 0), 0);
    const circ = fechados.filter((c) => c.uso === 'circulacao').reduce((t, c) => t + areaComodo(c), 0);
    // A caixa da escada é circulação necessária nos dois pisos.
    const escada = s.planta.escada ? areaRet(s.planta.escada.vao) : 0;
    const sobra = circ - escada - total * 0.12;
    if (sobra > 1) por('circulacao.sobra', Math.min(1, sobra * 0.08), `${circ.toFixed(1)} m² de circulação`); // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação
  }
  out.push(...exigencias(s, { semServico: !p.lavanderia }));
  return out;
}

export const pesoDosDefeitos = (ds: readonly Defeito[]): number => ds.reduce((s, d) => s + d.peso, 0);
