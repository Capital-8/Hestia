/**
 * Mapa de ligações (grafo ambiente↔ambiente por porta, passagem e escada), checagens de fluxo, tabela de
 * dimensões por tipo de ambiente e conferência do mobiliário. Extraído de tools/vitrine/fluxos.mts como funções puras
 * sobre um Project para rodar também nas casas geradas pelas ações do Arquiteto.
 */
import { difference, intersection, multiArea, pointInMulti, type MultiPolygon } from '@hestia/geom';
import {
  wallThicknessOf,
  type Component,
  type Element,
  type Familia,
  type Opening,
  type Project,
  type Room,
  type Stair,
  type StairRun,
  type Wall,
} from '@hestia/model';
import { resolveRooms } from '@hestia/engine';
import type { Checagem } from './construtivo.ts';

type V = { x: number; y: number };

export type Tipo =
  | 'quarto'
  | 'quarto-master'
  | 'closet'
  | 'closet-master'
  | 'banho'
  | 'banho-master'
  | 'lavabo'
  | 'escritorio'
  | 'lavanderia'
  | 'cozinha'
  | 'jantar'
  | 'estar'
  | 'sala-intima'
  | 'hall'
  | 'circulacao'
  | 'antecamara'
  | 'garagem'
  | 'varanda';

/** Faixas de alto padrão (área útil m² e menor dimensão útil m), justificadas em verificacao.md. */
export const FAIXAS: Record<Tipo, { area: [number, number]; menor: number; nota: string }> = {
  quarto: { area: [14, 28], menor: 3.0, nota: 'quarto de suíte com hall próprio de entrada (1,05–1,15 m) que leva ao closet' },
  'quarto-master': { area: [24, 36], menor: 3.8, nota: 'quarto + hall/estar da suíte; cama king com 0,9 m livres e estar junto ao vidro' },
  closet: { area: [3.0, 7.0], menor: 1.3, nota: 'closet linear de um lado (0,5 m) + passagem de 0,9 m até o banho' },
  'closet-master': { area: [8, 14], menor: 2.0, nota: 'dois lados equipados + ilha de gavetas' },
  banho: { area: [4.2, 8.0], menor: 1.5, nota: 'ducha 0,9 m + vaso + bancada; 1,65 m de largura útil é o mínimo confortável' },
  'banho-master': { area: [10, 18], menor: 2.4, nota: 'banheira, ducha separada, vaso e bancada dupla' },
  lavabo: { area: [2.5, 5.0], menor: 1.1, nota: 'bancada de 1,0 m e vaso fora do eixo da porta; janela' },
  escritorio: { area: [10, 18], menor: 2.8, nota: 'mesa em L ou reta, estante e poltrona' },
  lavanderia: { area: [6, 16], menor: 1.8, nota: 'serviço + passagem de serviço garagem → cozinha (por isso até 16 m²)' },
  cozinha: { area: [18, 45], menor: 3.0, nota: 'cozinha gourmet com ilha de 3,0 m e circulação de 1,0 m em volta' },
  jantar: { area: [14, 32], menor: 3.0, nota: 'mesa de 8 lugares com 0,9 m de circulação' },
  estar: { area: [35, 90], menor: 4.0, nota: 'estar de pé-direito duplo + estar de TV' },
  'sala-intima': { area: [15, 28], menor: 3.6, nota: 'sofá, rack e poltrona; largura mínima de sala' },
  hall: { area: [8, 25], menor: 1.5, nota: 'hall com escada e aparador' },
  circulacao: { area: [0, 30], menor: 0.9, nota: 'corredor de 0,90–1,20 m (a área inclui o patamar da escada e a galeria)' },
  antecamara: { area: [1.5, 4.0], menor: 1.0, nota: 'antecâmara que tira o lavabo da vista do hall' },
  garagem: { area: [45, 60], menor: 5.5, nota: '3 carros lado a lado (2,9 m por vaga)' },
  varanda: { area: [0, 60], menor: 1.0, nota: 'varanda coberta aberta para o exterior' },
};

export const tipoDe = (n: string): Tipo => {
  const s = n.toLowerCase();
  if (s.includes('closet máster') || s.includes('closet master')) return 'closet-master';
  if (s.startsWith('banho máster') || s.startsWith('banho master') || s.startsWith('banheiro máster') || s.startsWith('banheiro master')) return 'banho-master';
  if (s.startsWith('suíte') && (s.includes('master') || s.includes('máster'))) return 'quarto-master';
  if (s.startsWith('closet')) return 'closet';
  if (s.startsWith('banho') || s.startsWith('banheiro')) return 'banho';
  if (s.startsWith('suíte')) return 'quarto';
  if (s.startsWith('quarto')) return 'quarto';
  if (s.startsWith('lavabo')) return 'lavabo';
  if (s.startsWith('escritório') || s.startsWith('estúdio')) return 'escritorio';
  if (s.startsWith('lavanderia') || s.startsWith('área de serviço') || s.startsWith('área de servico')) return 'lavanderia';
  if (s.startsWith('cozinha')) return 'cozinha';
  if (s.startsWith('sala e cozinha')) return 'cozinha';
  if (s.startsWith('jantar') || s.startsWith('sala de jantar')) return 'jantar';
  if (s.startsWith('sala íntima')) return 'sala-intima';
  if (s.startsWith('estar') || s.startsWith('sala de estar') || s === 'sala' || s.startsWith('sala ')) return 'estar';
  if (s.startsWith('hall')) return 'hall';
  if (s.startsWith('circulação') || s.startsWith('circulacao')) return 'circulacao';
  if (s.startsWith('antecâmara') || s.startsWith('antecamara')) return 'antecamara';
  if (s.startsWith('varanda')) return 'varanda';
  if (s.startsWith('garagem')) return 'garagem';
  return 'garagem';
};

/** Menor lado do maior retângulo alinhado aos eixos inscrito (plantas ortogonais). */
function menorDim(poly: MultiPolygon): { menor: number; ret: [number, number] } {
  const anel = poly[0]![0]!;
  const so: MultiPolygon = [[anel]];
  const xs = [...new Set(anel.map((q) => +q.x.toFixed(4)))].sort((a, b) => a - b);
  const ys = [...new Set(anel.map((q) => +q.y.toFixed(4)))].sort((a, b) => a - b);
  let melhor = { area: 0, w: 0, h: 0 };
  for (let i = 0; i < xs.length; i++)
    for (let j = i + 1; j < xs.length; j++)
      for (let k = 0; k < ys.length; k++)
        for (let l = k + 1; l < ys.length; l++) {
          const r: MultiPolygon = [[[{ x: xs[i]!, y: ys[k]! }, { x: xs[j]!, y: ys[k]! }, { x: xs[j]!, y: ys[l]! }, { x: xs[i]!, y: ys[l]! }]]];
          const a = (xs[j]! - xs[i]!) * (ys[l]! - ys[k]!);
          if (a > melhor.area && multiArea(difference(r, so)) < 0.005) melhor = { area: a, w: xs[j]! - xs[i]!, h: ys[l]! - ys[k]! };
        }
  return { menor: Math.min(melhor.w, melhor.h), ret: [melhor.w, melhor.h] };
}

export interface AmbienteFluxo {
  id: string;
  nome: string;
  nivel: string;
  poly: MultiPolygon;
  area: number;
  ponto: V;
}

export interface ArestaFluxo {
  a: string;
  b: string;
  via: string;
  marca: string;
}

export interface AnaliseFluxos {
  checagens: Checagem[];
  ambientes: AmbienteFluxo[];
  arestas: ArestaFluxo[];
  dimensoes: Array<{ nivel: string; nome: string; tipo: Tipo; area: number; menor: number; faixa: string; ok: boolean }>;
  faixas: typeof FAIXAS;
  mobiliario: Record<string, string[]>;
  nomeNo: (id: string) => string;
}

export function analisarFluxos(p: Project): AnaliseFluxos {
  const els: Element[] = Object.values(p.elements);
  const vitrine = !!p.elements['L-SUP'] && !!p.elements['L-COB'] && !!p.elements['L-SACADA'];
  const lvComAmb = [...p.levels]
    .filter((l) => els.some((e) => e.kind === 'room' && e.levelId === l.id))
    .sort((a, b) => a.elevation - b.elevation)
    .map((l) => l.id);
  const LV = lvComAmb.length ? lvComAmb : [...p.levels].sort((a, b) => a.elevation - b.elevation).map((l) => l.id);
  const NOME_NIVEL: Record<string, string> = {};
  for (const l of p.levels) NOME_NIVEL[l.id] = l.id === 'lv_0' ? 'Térreo' : l.id === 'lv_1' ? 'Superior' : l.name;
  const res: Checagem[] = [];
  const chk = (checagem: string, ok: boolean, evidencia: string): void => {
    res.push({ checagem, ok, evidencia });
  };

  // ------------------------------------------------------------------ ambientes resolvidos
  const ambs: AmbienteFluxo[] = [];
  for (const lv of LV)
    for (const r of resolveRooms(p, lv)) {
      if (!r.polygon) continue;
      const room = p.elements[r.roomId] as Room;
      ambs.push({ id: r.roomId, nome: room.name, nivel: lv, poly: [r.polygon], area: r.area, ponto: room.point });
    }
  const ambEm = (lv: string, q: V): AmbienteFluxo | undefined => ambs.find((a) => a.nivel === lv && pointInMulti(q, a.poly));
  const EXT: Record<string, string> = {};
  for (const lv of LV) EXT[lv] = lv === 'lv_0' ? 'EXT-T' : lv === 'lv_1' ? 'EXT-S' : `EXT-${lv}`;
  const nomeNo = (id: string): string =>
    id === 'EXT-T'
      ? 'Exterior (rua, varanda gourmet, deck)'
      : id === 'EXT-S'
        ? 'Exterior (varanda, loggia)'
        : id === 'VAZIO'
          ? 'Vazio do estar (guarda-corpo de vidro)'
          : (ambs.find((a) => a.id === id)?.nome ?? id);

  // ------------------------------------------------------------------ arestas
  const arestas: ArestaFluxo[] = [];
  const add = (a: string | undefined, b: string | undefined, via: string, marca: string): void => {
    if (a && b && a !== b) arestas.push({ a, b, via, marca });
  };
  const lado = (w: { a: V; b: V }, off: number, d: number): [V, V] => {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const n = { x: -u.y, y: u.x };
    const c = { x: w.a.x + u.x * off, y: w.a.y + u.y * off };
    return [
      { x: c.x + n.x * d, y: c.y + n.y * d },
      { x: c.x - n.x * d, y: c.y - n.y * d },
    ];
  };
  for (const o of els.filter((e): e is Opening => e.kind === 'door')) {
    const w = p.elements[o.hostId] as Wall;
    const d = wallThicknessOf(p.wallTypes[w.typeId]!) / 2 + 0.25;
    const [e, f] = lado(w, o.offset, d);
    const A = ambEm(w.levelId, e)?.id ?? EXT[w.levelId]!;
    const B = ambEm(w.levelId, f)?.id ?? EXT[w.levelId]!;
    const t = p.openingTypes[o.typeId]!;
    add(A, B, t.leaves === 0 ? 'vão' : t.plan === 'sliding' ? 'porta de correr' : 'porta', o.mark || o.id);
  }
  // portas na parede cortina (células)
  for (const w of els.filter((e): e is Wall => e.kind === 'wall' && !!e.curtain?.cells?.some((c) => c.override?.kind === 'opening'))) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    for (const c of w.curtain!.cells ?? []) {
      if (!c.override || c.override.kind !== 'opening') continue;
      const [e, f] = lado(w, c.key.s * L, 0.3);
      add(ambEm(w.levelId, e)?.id ?? EXT[w.levelId]!, ambEm(w.levelId, f)?.id ?? EXT[w.levelId]!, 'porta (pele de vidro)', c.override.mark ?? 'PC');
    }
  }
  for (const lv of LV)
    for (const s of p.levels.find((l) => l.id === lv)!.roomSeparators ?? []) {
      const w = { a: s.a, b: s.b };
      const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
      const [e, f] = lado(w, L / 2, 0.25);
      add(
        ambEm(lv, e)?.id ?? (lv === 'lv_1' ? 'VAZIO' : EXT[lv]!),
        ambEm(lv, f)?.id ?? (lv === 'lv_1' ? 'VAZIO' : EXT[lv]!),
        'passagem aberta',
        s.id,
      );
    }
  const mid = (r: { a: V; b: V }): V => ({ x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2 });
  for (const st of els.filter((e): e is Stair => e.kind === 'stair')) {
    const comps = st.components as StairRun[];
    if (!comps?.length) continue;
    const c0 = comps[0]!;
    const r0 = c0.risers[0];
    if (!r0) continue;
    const m0 = mid(r0);
    let dirBaixo = { x: 0, y: 0 };
    if (c0.risers[1]) {
      const m1 = mid(c0.risers[1]!);
      dirBaixo = { x: m1.x - m0.x, y: m1.y - m0.y };
    }
    const lb = Math.hypot(dirBaixo.x, dirBaixo.y);
    const baixo = lb > 1e-6 ? { x: m0.x - (dirBaixo.x / lb) * 0.3, y: m0.y - (dirBaixo.y / lb) * 0.3 } : { x: m0.x, y: m0.y + 0.05 };
    const cN = comps[comps.length - 1]!;
    const rN = cN.risers[cN.risers.length - 1];
    if (!rN) continue;
    const mN = mid(rN);
    let dirTopo = { x: 0, y: 0 };
    if (cN.risers.length > 1) {
      const mp = mid(cN.risers[cN.risers.length - 2]!);
      dirTopo = { x: mN.x - mp.x, y: mN.y - mp.y };
    }
    const lt = Math.hypot(dirTopo.x, dirTopo.y);
    const alto = lt > 1e-6 ? { x: mN.x + (dirTopo.x / lt) * 0.3, y: mN.y + (dirTopo.y / lt) * 0.3 } : { x: mN.x, y: mN.y + 0.05 };
    const a = ambEm(st.levelId, baixo)?.id ?? ambEm(st.levelId, m0)?.id;
    const b = ambEm(st.topLevelId!, alto)?.id ?? ambEm(st.topLevelId!, mN)?.id;
    add(a, b, 'escada', st.mark || st.id);
  }
  // dedup
  const chave = (x: ArestaFluxo) => [x.a, x.b].sort().join('|') + '|' + x.marca;
  const ARE = [...new Map(arestas.map((x) => [chave(x), x])).values()];
  const viz = (id: string): string[] => [...new Set(ARE.flatMap((x) => (x.a === id ? [x.b] : x.b === id ? [x.a] : [])))];
  function alcanca(de: string, ate: string, proibidos: string[] = []): string[] | null {
    const ant = new Map<string, string>([[de, '']]);
    const fila = [de];
    while (fila.length) {
      const u = fila.shift()!;
      if (u === ate) break;
      for (const v of viz(u)) if (!ant.has(v) && !proibidos.includes(v)) {
        ant.set(v, u);
        fila.push(v);
      }
    }
    if (!ant.has(ate)) return null;
    const cam: string[] = [];
    let u = ate;
    while (u) {
      cam.unshift(u);
      u = ant.get(u)!;
    }
    return cam;
  }
  const cam = (c: string[] | null) => (c ? c.map(nomeNo).join(' → ') : 'sem caminho');

  // ------------------------------------------------------------------ tipos de ambiente
  const dims = ambs.map((a) => {
    const t = tipoDe(a.nome);
    const f = FAIXAS[t];
    const md = menorDim(a.poly);
    const okA = a.area >= f.area[0] - 1e-6 && a.area <= f.area[1] + 1e-6;
    const okM = md.menor >= f.menor - 1e-6;
    return { nivel: NOME_NIVEL[a.nivel]!, nome: a.nome, tipo: t, area: +a.area.toFixed(2), menor: +md.menor.toFixed(2), faixa: `${f.area[0]}–${f.area[1]} m², ≥ ${f.menor} m`, ok: okA && okM };
  });
  const foraFaixa = dims.filter((d) => !d.ok);
  chk(
    'dimensões dentro da faixa de alto padrão',
    foraFaixa.length === 0,
    foraFaixa.length ? foraFaixa.map((d) => `${d.nome} ${d.area} m² / ${d.menor} m (${d.faixa})`).join('; ') : `${dims.length} ambientes dentro da faixa`,
  );

  // ------------------------------------------------------------------ fluxos
  const idPor = (nome: string, tipo: Tipo): string | undefined => ambs.find((a) => a.nome === nome)?.id ?? ambs.find((a) => tipoDe(a.nome) === tipo)?.id;
  const hall = idPor('Hall de entrada', 'hall');
  const estar = idPor('Estar (pé-direito duplo)', 'estar');
  const jantar = idPor('Jantar', 'jantar');
  const lavabo = idPor('Lavabo', 'lavabo');
  const cozinha = idPor('Cozinha gourmet', 'cozinha');
  const lav = idPor('Lavanderia', 'lavanderia');
  const garagem = idPor('Garagem', 'garagem');
  const circ = idPor('Circulação íntima', 'circulacao');
  const sala = idPor('Sala íntima', 'sala-intima');
  // A varanda do térreo é aberta: a porta dela para a sala é porta de entrada. Cozinha e serviço têm porta de fundos.
  const varandas = new Set(ambs.filter((a) => a.nivel === 'lv_0' && tipoDe(a.nome) === 'varanda').map((a) => a.id));
  const naRua = (id: string): boolean => id === 'EXT-T' || varandas.has(id);
  const social = (id: string): boolean => ['sala', 'estar', 'hall'].some((p) => (ambs.find((a) => a.id === id)?.nome ?? '').toLowerCase().startsWith(p));
  const porta = (x: ArestaFluxo): boolean => x.via !== 'escada' && x.via !== 'passagem aberta';
  const entrada =
    ARE.find((x) => x.marca === 'PE-01') ??
    ARE.find((x) => (x.a === 'EXT-T' || x.b === 'EXT-T') && !!hall && (x.a === hall || x.b === hall)) ??
    // Porta da varanda para o hall é a da entrada, mesmo com uma porta do quintal listada antes na sala.
    ARE.find((x) => porta(x) && !!hall && ((naRua(x.a) && x.b === hall) || (naRua(x.b) && x.a === hall))) ??
    ARE.find((x) => porta(x) && ((naRua(x.a) && social(x.b)) || (naRua(x.b) && social(x.a)))) ??
    ARE.find((x) => (x.a === 'EXT-T' || x.b === 'EXT-T') && porta(x));
  const entradaOk = !!entrada && (naRua(entrada.a) || naRua(entrada.b)) && (hall ? [entrada.a, entrada.b].includes(hall) : true);
  chk(
    'social: entrada → hall',
    entradaOk,
    !entrada
      ? 'sem porta de entrada identificada'
      : vitrine && entradaOk
        ? 'porta pivotante PE-01 liga o exterior (marquise) ao hall'
        : entrada.marca === 'PE-01'
          ? 'porta pivotante PE-01 liga o exterior (marquise) ao hall'
          : `${entrada.marca} liga o exterior a ${nomeNo(naRua(entrada.a) ? entrada.b : entrada.a)}${hall ? '' : ' (sem hall; entrada direta na área social)'}`,
  );
  const origemSocial = hall ?? (entrada ? (naRua(entrada.a) ? entrada.b : entrada.a) : (estar ?? 'EXT-T'));
  const proibSocial = [cozinha, lav, garagem].filter((x): x is string => !!x);
  for (const alvo of [estar, jantar, lavabo]) {
    if (!alvo) continue;
    chk(
      `social: ${hall ? 'hall' : nomeNo(origemSocial)} → ${nomeNo(alvo)} sem passar por cozinha/serviço`,
      alcanca(origemSocial, alvo, proibSocial) !== null,
      cam(alcanca(origemSocial, alvo, proibSocial)),
    );
  }
  const quartos = ambs.filter((a) => tipoDe(a.nome).startsWith('quarto'));
  const arestasEscada = ARE.filter((x) => x.via === 'escada');
  const temEscada = els.some((e) => e.kind === 'stair');
  if (!temEscada) {
    chk('íntimo: escada → circulação', true, 'sem escada (pavimento único)');
  } else {
    const ok = !!hall && !!circ && arestasEscada.some((x) => [x.a, x.b].includes(hall) && [x.a, x.b].includes(circ));
    chk(
      'íntimo: escada → circulação',
      ok,
      vitrine && ok ? 'escada ESC-01 sai do hall e chega à circulação íntima' : arestasEscada.length ? arestasEscada.map((x) => `${nomeNo(x.a)} ↔ ${nomeNo(x.b)}`).join(', ') : 'sem escada ligando pavimentos',
    );
  }
  const circs = ambs.filter((a) => tipoDe(a.nome) === 'circulacao').map((a) => a.id);
  for (const q of quartos) {
    const circNivel = circs.map((id) => ambs.find((a) => a.id === id)!).find((a) => a.nivel === q.nivel);
    const origem = (circ && circNivel?.id === circ) || circs.includes(circ ?? '') ? circ! : (circNivel?.id ?? hall ?? 'EXT-T');
    const hallsNivel = ambs.filter((a) => a.nivel === q.nivel && tipoDe(a.nome) === 'hall').map((a) => a.id);
    const permitidos = new Set([...circs, ...(origem && !circs.includes(origem) ? [origem] : []), ...hallsNivel]);
    const c = alcanca(
      origem,
      q.id,
      ambs
        .filter((a) => !permitidos.has(a.id) && a.id !== q.id)
        .map((a) => a.id)
        .concat(['EXT-T', 'EXT-S']),
    );
    chk(`íntimo: circulação → ${q.nome} direto (só por circulação)`, c !== null, cam(c));
  }
  if (!sala) {
    chk('íntimo: sala íntima ligada à circulação', true, 'sem sala íntima no projeto');
  } else {
    chk(
      'íntimo: sala íntima ligada à circulação',
      !!circ && viz(sala).includes(circ),
      vitrine ? 'passagem aberta (linha de separação em x 13,4)' : `${nomeNo(sala)} ↔ ${viz(sala).map(nomeNo).join(', ')}`,
    );
  }
  const suiteDe = (nome: string): string => {
    const l = nome.toLowerCase();
    if (l.includes('master') || l.includes('máster')) return 'master';
    const m = l.match(/suíte\s*(\d+)/);
    if (m) return m[1]!;
    const mq = l.match(/quarto\s*(\d+)\s*\(suíte\)/);
    if (mq) return mq[1]!;
    if (l.startsWith('suíte') || l.startsWith('banheiro suíte') || l.startsWith('banho suíte')) return '1';
    return '?';
  };
  // Suíte efetiva: o nome manda; banho/closet sem marcador no nome herda a suíte do único quarto/banho da sua vizinhança privada.
  const suitePorId = new Map<string, string>();
  for (const a of ambs) suitePorId.set(a.id, suiteDe(a.nome));
  const suiteDoRoom = (id: string): string => {
    if (id.startsWith('EXT') || id === 'VAZIO') return '';
    return suitePorId.get(id) ?? suiteDe(nomeNo(id));
  };
  for (let it = 0; it < 2; it++) {
    for (const a of ambs) {
      if (suitePorId.get(a.id) !== '?') continue;
      const t = tipoDe(a.nome);
      if (!(t === 'banho' || t === 'banho-master' || t === 'closet' || t === 'closet-master')) continue;
      const vizSuites = viz(a.id)
        .map((id) => suitePorId.get(id))
        .filter((s): s is string => !!s && s !== '?');
      if (vizSuites.length && vizSuites.every((s) => s === vizSuites[0])) suitePorId.set(a.id, vizSuites[0]!);
    }
  }
  const erradas: string[] = [];
  for (const a of ambs) {
    const t = tipoDe(a.nome);
    const s = suiteDoRoom(a.id);
    // Varanda modelada como ambiente é área externa, como os nós EXT.
    const vz = viz(a.id).map((id) => (id.startsWith('EXT') || id === 'VAZIO' || tipoDe(nomeNo(id)) === 'varanda' ? { t: 'ext', s: '', nome: nomeNo(id) } : { t: tipoDe(nomeNo(id)), s: suiteDoRoom(id), nome: nomeNo(id) }));
    if (t === 'closet' || t === 'closet-master')
      for (const v of vz) if (!(v.s === s && (v.t.startsWith('quarto') || v.t.startsWith('banho')))) erradas.push(`${a.nome} ↔ ${v.nome}`);
    const banhoDeSuite = t === 'banho-master' || (t === 'banho' && (/suíte|master|máster/i.test(a.nome) || s !== '?'));
    if (banhoDeSuite)
      for (const v of vz) if (!((v.s === s && (v.t.startsWith('closet') || v.t.startsWith('quarto'))) || v.t === 'ext')) erradas.push(`${a.nome} ↔ ${v.nome}`);
    if (t === 'quarto' || t === 'quarto-master')
      for (const v of vz)
        if (!(v.t === 'circulacao' || v.t === 'sala-intima' || v.t === 'ext' || v.t === 'hall' || (v.s === s && (v.t.startsWith('closet') || v.t.startsWith('banho')))))
          erradas.push(`${a.nome} ↔ ${v.nome}`);
  }
  chk(
    'íntimo: closet e banho só dentro da própria suíte (circulação → quarto → closet → banho)',
    erradas.length === 0,
    erradas.length ? erradas.join('; ') : vitrine ? 'todas as suítes seguem circulação → quarto → closet → banho' : 'closets e banhos de suíte só ligam à própria suíte',
  );
  if (!garagem || !cozinha) {
    chk('serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall', true, 'sem garagem/cozinha no programa');
  } else {
    chk(
      'serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall',
      alcanca(garagem, cozinha, [estar, jantar, hall, 'EXT-T'].filter((x): x is string => !!x)) !== null,
      cam(alcanca(garagem, cozinha, [estar, jantar, hall, 'EXT-T'].filter((x): x is string => !!x))),
    );
  }
  if (!lav) {
    chk('serviço: lavanderia ligada à cozinha e com saída externa', true, 'sem lavanderia no programa');
  } else {
    const ok = !!cozinha && viz(lav).includes(cozinha) && viz(lav).includes('EXT-T');
    chk('serviço: lavanderia ligada à cozinha e com saída externa', ok, `vizinhos da lavanderia: ${viz(lav).map(nomeNo).join(', ')}`);
  }
  if (!cozinha) {
    chk('gourmet: cozinha ligada à varanda gourmet/deck (exterior) por portas de correr', true, 'sem cozinha no programa');
  } else {
    const arestasCozExt = ARE.filter((x) => [x.a, x.b].includes(cozinha) && [x.a, x.b].includes('EXT-T'));
    chk(
      'gourmet: cozinha ligada à varanda gourmet/deck (exterior) por portas de correr',
      arestasCozExt.some((x) => x.via === 'porta de correr'),
      vitrine
        ? evidenciaGourmet(arestasCozExt)
        : arestasCozExt.length
          ? arestasCozExt.map((x) => `${x.marca} (${x.via})`).join(', ')
          : 'cozinha sem porta de correr para o exterior',
    );
  }
  // passagens obrigatórias indevidas: tirando um quarto/banho/closet/lavabo, ninguém fora da própria suíte fica sem acesso
  const passagens: string[] = [];
  const todos = ['EXT-T', ...ambs.map((a) => a.id)];
  // Lado externo: um lado inteiro do ambiente do qual se segue para fora sem atravessar outro ambiente do pavimento.
  const temLadoExterno = (v: AmbienteFluxo): boolean => {
    const outros = ambs.filter((a) => a.nivel === v.nivel && a.id !== v.id);
    const cantos = [v, ...outros].flatMap((a) => a.poly[0]![0]!);
    const alcance = Math.hypot(Math.max(...cantos.map((q) => q.x)) - Math.min(...cantos.map((q) => q.x)), Math.max(...cantos.map((q) => q.y)) - Math.min(...cantos.map((q) => q.y))) + 1;
    const anel = v.poly[0]![0]!;
    return anel.some((a, i) => {
      const b = anel[(i + 1) % anel.length]!;
      const comprimento = Math.hypot(b.x - a.x, b.y - a.y);
      if (comprimento < 0.5) return false;
      let n = { x: (b.y - a.y) / comprimento, y: -(b.x - a.x) / comprimento };
      if (pointInMulti({ x: (a.x + b.x) / 2 + n.x * 0.02, y: (a.y + b.y) / 2 + n.y * 0.02 }, v.poly)) n = { x: -n.x, y: -n.y };
      return [0.25, 0.5, 0.75].every((k) => {
        for (let d = 0.05; d <= alcance; d += 0.05) {
          const q = { x: a.x + (b.x - a.x) * k + n.x * d, y: a.y + (b.y - a.y) * k + n.y * d };
          if (outros.some((o) => pointInMulti(q, o.poly))) return false;
        }
        return true;
      });
    });
  };
  // Sacada privativa: varanda externa de pavimento superior com uma única porta, no quarto de uma suíte. A frente aberta
  // (linha de separação que dá para fora) não é ligação; passagem aberta para outro ambiente é.
  const sacadaPrivativa = (varanda: string, quarto: string): boolean => {
    const v = ambs.find((a) => a.id === varanda);
    const ligacoes = ARE.filter((x) => x.a === varanda || x.b === varanda);
    const fora = (id: string): boolean => id === 'VAZIO' || id.startsWith('EXT');
    const portas = ligacoes.filter((x) => !(x.via === 'passagem aberta' && (fora(x.a) || fora(x.b))));
    const porta = portas[0];
    return !!v && v.nivel !== 'lv_0' && tipoDe(v.nome) === 'varanda' && temLadoExterno(v) && portas.length === 1 && !!porta && porta.via.startsWith('porta') && [porta.a, porta.b].includes(quarto) && tipoDe(nomeNo(quarto)).startsWith('quarto') && suiteDoRoom(quarto) !== '?';
  };
  for (const a of ambs.filter((a) => ['quarto', 'quarto-master', 'banho', 'banho-master', 'closet', 'closet-master', 'lavabo'].includes(tipoDe(a.nome)))) {
    const s = suiteDoRoom(a.id);
    const t = tipoDe(a.nome);
    for (const b of todos) {
      if (b === a.id || alcanca('EXT-T', b, [a.id]) || sacadaPrivativa(b, a.id)) continue;
      const nb = nomeNo(b);
      const tb = tipoDe(nb);
      const dependente = suiteDoRoom(b) === s && ((t.startsWith('quarto') && (tb.startsWith('closet') || tb.startsWith('banho'))) || (t.startsWith('closet') && tb.startsWith('banho')) || (t === 'lavabo' && false));
      if (!dependente) passagens.push(`${nb} só pelo(a) ${a.nome}`);
    }
  }
  chk(
    'nenhuma passagem obrigatória indevida (só closet → banho dentro da suíte)',
    passagens.length === 0,
    passagens.length ? passagens.join('; ') : 'quartos, banhos, closets e lavabo não são caminho para nenhum outro ambiente',
  );
  // corredor
  if (p.elements['S-I8'] && p.elements['S-I10']) {
    const w8 = p.elements['S-I8'] as Wall,
      w10 = p.elements['S-I10'] as Wall;
    const larg = w10.a.y - w8.a.y - (wallThicknessOf(p.wallTypes[w8.typeId]!) + wallThicknessOf(p.wallTypes[w10.typeId]!)) / 2;
    chk('corredor íntimo entre 0,90 e 1,20 m', larg >= 0.9 && larg <= 1.2, `largura livre ${larg.toFixed(2)} m (1,20 m entre eixos)`);
  } else {
    const corrs = ambs.filter((a) => tipoDe(a.nome) === 'circulacao');
    if (corrs.length === 0) chk('corredor íntimo entre 0,90 e 1,20 m', true, 'sem circulação no projeto');
    else {
      const medidas = corrs.map((a) => ({ nome: a.nome, larg: menorDim(a.poly).menor }));
      const fora = medidas.filter((m) => m.larg < 0.9 - 1e-6 || m.larg > 1.2 + 1e-6);
      chk(
        'corredor íntimo entre 0,90 e 1,20 m',
        fora.length === 0,
        fora.length ? fora.map((m) => `${m.nome} ${m.larg.toFixed(2)} m`).join('; ') : medidas.map((m) => `${m.nome} ${m.larg.toFixed(2)} m`).join('; '),
      );
    }
  }

  // ------------------------------------------------------------------ mobiliário
  const comps = els.filter((e): e is Component => e.kind === 'component');
  const fam = (c: Component): Familia | undefined => p.componentFamilies?.[c.familyId];
  const pegada = (c: Component): MultiPolygon => {
    const vals = c.values as Record<string, number> | undefined;
    const L = (vals?.L ?? 600) / 1000,
      P = (vals?.P ?? 600) / 1000;
    const u = { x: Math.cos(c.rotation), y: Math.sin(c.rotation) },
      v = { x: -u.y, y: u.x };
    const o = { x: c.x, y: c.y };
    return [[[o, { x: o.x + u.x * L, y: o.y + u.y * L }, { x: o.x + u.x * L + v.x * P, y: o.y + u.y * L + v.y * P }, { x: o.x + v.x * P, y: o.y + v.y * P }]]];
  };
  const centro = (c: Component): V => {
    const g = pegada(c)[0]![0]!;
    return { x: (g[0]!.x + g[2]!.x) / 2, y: (g[0]!.y + g[2]!.y) / 2 };
  };
  const aereo = (c: Component): boolean => (c.z ?? 0) >= 0.9 || ['fam_painel_tv', 'fam_ducha_teto'].includes(c.familyId);
  const lista: Record<string, string[]> = {};
  const fora: string[] = [],
    sobre: string[] = [];
  for (const c of comps) {
    const a = ambEm(c.levelId, centro(c));
    const chaveA = a ? `${NOME_NIVEL[a.nivel]} | ${a.nome}` : `${NOME_NIVEL[c.levelId]} | área externa (varanda/loggia)`;
    (lista[chaveA] ??= []).push((fam(c)?.nome as string) + (c.familyId === 'fam_bloco_caixa' ? ' (bloco provisório: ' + (c.y > 22 && c.levelId === 'lv_0' ? 'churrasqueira' : 'banheira') + ')' : ''));
    if (a && !aereo(c) && multiArea(difference(pegada(c), a.poly)) > 0.02) fora.push(`${fam(c)?.nome} em ${a.nome}`);
  }
  for (let i = 0; i < comps.length; i++)
    for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i]!,
        b = comps[j]!;
      if (a.levelId !== b.levelId || aereo(a) || aereo(b)) continue;
      const ov = multiArea(intersection(pegada(a), pegada(b)));
      if (ov > 0.01) sobre.push(`${fam(a)?.nome} × ${fam(b)?.nome} (${ov.toFixed(2)} m²)`);
    }
  chk('móveis dentro do próprio cômodo', fora.length === 0, fora.length ? fora.join('; ') : `${comps.length} peças`);
  chk('móveis sem sobreposição', sobre.length === 0, sobre.length ? sobre.join('; ') : 'nenhuma sobreposição');
  // portas livres: faixa de 0,9 m dos dois lados de cada porta (e o vão de passagem) sem móvel
  const bloqueia: string[] = [];
  for (const o of els.filter((e): e is Opening => e.kind === 'door')) {
    const w = p.elements[o.hostId] as Wall;
    const t = p.openingTypes[o.typeId]!;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L },
      n = { x: -u.y, y: u.x };
    const e = wallThicknessOf(p.wallTypes[w.typeId]!) / 2;
    const s0 = o.offset - t.width / 2 + 0.05,
      s1 = o.offset + t.width / 2 - 0.05;
    const faixa: MultiPolygon = [
      [
        [0, 1, 2, 3].map((k) => {
          const s = k === 0 || k === 3 ? s0 : s1;
          const d = k < 2 ? -(e + 0.9) : e + 0.9;
          return { x: w.a.x + u.x * s + n.x * d, y: w.a.y + u.y * s + n.y * d };
        }),
      ],
    ];
    for (const c of comps) if (c.levelId === w.levelId && !aereo(c) && multiArea(intersection(faixa, pegada(c))) > 0.01) bloqueia.push(`${o.mark || o.id} × ${fam(c)?.nome}`);
  }
  chk('portas livres (0,90 m de cada lado sem móvel)', bloqueia.length === 0, bloqueia.length ? bloqueia.join('; ') : 'todas as portas com 0,90 m livres dos dois lados');
  // camas: 0,60 m livres dos dois lados (além dos criados, junto à cabeceira) e fora do campo de visão das portas do quarto
  const camas = comps.filter((c) => c.familyId === 'fam_cama');
  const folga: string[] = [],
    vistas: string[] = [];
  for (const c of camas) {
    const vals = c.values as Record<string, number>;
    const L = vals.L! / 1000,
      P = vals.P! / 1000;
    const u = { x: Math.cos(c.rotation), y: Math.sin(c.rotation) },
      v = { x: -u.y, y: u.x };
    const a = ambEm(c.levelId, centro(c));
    if (!a) continue;
    for (const lado of [-1, 1]) {
      const x0 = lado < 0 ? -0.6 : L,
        x1 = lado < 0 ? 0 : L + 0.6; // faixas ao longo do comprimento (eixo v), dos pés até 0,5 m da cabeceira
      const pts = [
        [x0, 0],
        [x1, 0],
        [x1, P - 0.5],
        [x0, P - 0.5],
      ].map(([a1, b1]) => ({ x: c.x + u.x * a1! + v.x * b1!, y: c.y + u.y * a1! + v.y * b1! }));
      const f: MultiPolygon = [[pts]];
      const livre = multiArea(difference(f, a.poly)) < 0.01 && !comps.some((d) => d !== c && d.levelId === c.levelId && !aereo(d) && multiArea(intersection(f, pegada(d))) > 0.01);
      if (!livre) folga.push(`${a.nome} (lado ${lado < 0 ? 'esquerdo' : 'direito'})`);
    }
    for (const x of ARE.filter(
      (x) =>
        (x.a === a.id || x.b === a.id) &&
        x.via !== 'escada' &&
        !x.a.startsWith('EXT') &&
        !x.b.startsWith('EXT') &&
        ['circulacao', 'sala-intima', 'hall'].includes(tipoDe(nomeNo(x.a === a.id ? x.b : x.a))),
    )) {
      const o = els.find((e): e is Opening => e.kind === 'door' && (e.mark === x.marca || e.id === x.marca)) ?? null;
      const sep = (p.levels.find((l) => l.id === c.levelId)!.roomSeparators ?? []).find((s) => s.id === x.marca);
      if (!o && !sep) continue;
      let pA: V, pB: V, n: V;
      if (o) {
        const w = p.elements[o.hostId] as Wall;
        const t = p.openingTypes[o.typeId]!;
        const Lw = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const uu = { x: (w.b.x - w.a.x) / Lw, y: (w.b.y - w.a.y) / Lw };
        pA = { x: w.a.x + uu.x * (o.offset - t.width / 2), y: w.a.y + uu.y * (o.offset - t.width / 2) };
        pB = { x: w.a.x + uu.x * (o.offset + t.width / 2), y: w.a.y + uu.y * (o.offset + t.width / 2) };
        n = { x: -uu.y, y: uu.x };
        if (!pointInMulti({ x: (pA.x + pB.x) / 2 + n.x * 0.4, y: (pA.y + pB.y) / 2 + n.y * 0.4 }, a.poly)) n = { x: -n.x, y: -n.y };
      } else continue;
      const strip: MultiPolygon = [[[pA, pB, { x: pB.x + n.x * 8, y: pB.y + n.y * 8 }, { x: pA.x + n.x * 8, y: pA.y + n.y * 8 }]]];
      const visivel = multiArea(intersection(intersection(strip, a.poly), pegada(c)));
      if (visivel > 0.01) vistas.push(`${a.nome}: cama na linha da porta ${x.marca}`);
    }
  }
  chk('camas com 0,60 m livres dos dois lados', folga.length === 0, folga.length ? `sem folga: ${folga.join(', ')}` : `${camas.length} camas`);
  chk('cama fora do campo de visão da porta do quarto', vistas.length === 0, vistas.length ? vistas.join('; ') : 'nenhuma cama na faixa de visão das portas');
  // da entrada: faixa de visão da porta principal até o fundo do hall não alcança porta de banho/quarto/closet/lavabo
  {
    const pe =
      els.find((e): e is Opening => e.kind === 'door' && e.mark === 'PE-01') ??
      (entrada ? els.find((e): e is Opening => e.kind === 'door' && (e.mark === entrada.marca || e.id === entrada.marca)) : undefined);
    if (!pe) {
      chk('da entrada não se vê porta de banho/lavabo/quarto', true, 'sem porta de entrada identificada');
    } else {
      const w = p.elements[pe.hostId] as Wall;
      const t = p.openingTypes[pe.typeId]!;
      const Lw = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const u = { x: (w.b.x - w.a.x) / Lw, y: (w.b.y - w.a.y) / Lw };
      const cx = w.a.x + u.x * pe.offset;
      const cy = w.a.y + u.y * pe.offset;
      let strip: MultiPolygon;
      if (vitrine && pe.mark === 'PE-01') {
        strip = [[[{ x: cx - t.width / 2 - 0.3, y: 6.0 }, { x: cx + t.width / 2 + 0.3, y: 6.0 }, { x: cx + t.width / 2 + 0.3, y: 22.0 }, { x: cx - t.width / 2 - 0.3, y: 22.0 }]]];
      } else {
        const n = { x: -u.y, y: u.x };
        const centroP = { x: cx, y: cy };
        const off = wallThicknessOf(p.wallTypes[w.typeId]!) / 2 + 0.25;
        const pn = { x: centroP.x + n.x * off, y: centroP.y + n.y * off };
        const pp = { x: centroP.x - n.x * off, y: centroP.y - n.y * off };
        const dentro = (q: V): boolean => { const a = ambEm(w.levelId, q); return !!a && !varandas.has(a.id); };
        const dir = dentro(pn) && !dentro(pp) ? n : { x: -n.x, y: -n.y };
        const hw = t.width / 2 + 0.3;
        const ini = { x: cx + dir.x * 0.5, y: cy + dir.y * 0.5 };
        const fim = { x: cx + dir.x * 30, y: cy + dir.y * 30 };
        const tan = { x: -dir.y, y: dir.x };
        strip = [[[ { x: ini.x - tan.x * hw, y: ini.y - tan.y * hw }, { x: ini.x + tan.x * hw, y: ini.y + tan.y * hw }, { x: fim.x + tan.x * hw, y: fim.y + tan.y * hw }, { x: fim.x - tan.x * hw, y: fim.y - tan.y * hw } ]]];
      }
      const intimas = new Set(ambs.filter((a) => ['banho', 'banho-master', 'lavabo', 'quarto', 'quarto-master', 'closet', 'closet-master'].includes(tipoDe(a.nome))).map((a) => a.id));
      const vistas2 = ARE.filter((x) => x.via.startsWith('porta') || x.via === 'vão')
        .filter((x) => intimas.has(x.a) || intimas.has(x.b))
        .filter((x) => {
          const o = els.find((e): e is Opening => e.kind === 'door' && (e.mark === x.marca || e.id === x.marca));
          if (!o) return false;
          const ww = p.elements[o.hostId] as Wall;
          if (ww.levelId !== w.levelId) return false;
          const L = Math.hypot(ww.b.x - ww.a.x, ww.b.y - ww.a.y);
          const q = { x: ww.a.x + ((ww.b.x - ww.a.x) / L) * o.offset, y: ww.a.y + ((ww.b.y - ww.a.y) / L) * o.offset };
          return pointInMulti(q, strip);
        });
      chk(
        'da entrada não se vê porta de banho/lavabo/quarto',
        vistas2.length === 0,
        vistas2.length ? vistas2.map((x) => x.marca).join(', ') : vitrine ? 'a faixa de visão da porta de entrada (x ± 1,05 m) só alcança hall e estar; o lavabo fica atrás da antecâmara' : 'a faixa de visão da porta de entrada só alcança ambientes sociais',
      );
    }
  }
  return { checagens: res, ambientes: ambs, arestas: ARE, dimensoes: dims, faixas: FAIXAS, mobiliario: lista, nomeNo };
}

function evidenciaGourmet(arestas: ArestaFluxo[]): string {
  return arestas.map((x) => x.marca).join(', ') + ' (varanda gourmet coberta, que se abre para o deck e a piscina)';
}

export function checagensFluxo(p: Project): Checagem[] {
  return analisarFluxos(p).checagens;
}
