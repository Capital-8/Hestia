/**
 * Mobília as plantas das casas de prova com famílias da biblioteca, para as imagens mostrarem se os móveis cabem:
 * cada peça entra encostada numa parede do ambiente (ou solta no meio), sem invadir o giro das portas, as passagens
 * abertas nem outra peça; móvel alto não fica na frente de janela. O que não couber é devolvido em `semLugar`.
 */
import { caixaDoComponente, resolveRooms } from '@hestia/engine';
import { BIBLIOTECA_BASE, PERFIL_PADRAO, REGRAS_MOVEIS_QUARTO, applyCommand, categoriaDoMovel, dependenciasDaFamilia, isOpening, isWall, levelRoomSeparators, openingType, type Command, type Component, type ContextoRegra, type Familia, type MovelResumo, type Project } from '@hestia/model';

interface Pt {
  x: number;
  y: number;
}
interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Peca {
  familia: string;
  /** Larguras alternativas (mm), da preferida para a menor; vazio = a da família. */
  larguras?: number[];
  /** `parede`: fundo encostado; `canto`: encostado e junto de uma ponta; `meio`: solta no ambiente. */
  onde: 'parede' | 'canto' | 'meio';
  /** Folga livre exigida à volta (m), além da própria caixa. */
  folga?: number;
  /** A folga vale também para as paredes, não só para as outras peças. */
  afastada?: boolean;
  /** Encostar ao lado desta peça já colocada. */
  junto?: string;
  /** Peça que só entra se esta couber de frente para ela (sofá e rack se decidem juntos). */
  par?: Peca;
  /** Sem lugar no ambiente, uma mesa de parede vai para o cômodo com este uso. */
  senaoEm?: string;
}

/** Passagem (m) à volta da mesa de jantar. */
const PASSAGEM_DA_MESA = 0.6;

const PECAS: Record<string, Peca[]> = {
  // O quarto é arrumado em conjunto (`arrumarQuarto`).
  quarto: [],
  sala: [
    { familia: 'fam_rack', larguras: [1800, 1400, 1100], onde: 'parede', par: { familia: 'fam_sofa', larguras: [2000, 1600, 1400], onde: 'meio' } },
  ],
  jantar: [{ familia: 'fam_mesa_cadeiras', larguras: [1600, 1200, 900], onde: 'meio', folga: 0.35, senaoEm: 'cozinha' }],
  cozinha: [
    { familia: 'fam_geladeira', onde: 'canto' },
    { familia: 'fam_base_pia', larguras: [1200, 800], onde: 'parede' },
    { familia: 'fam_fogao', onde: 'parede', junto: 'fam_base_pia' },
  ],
  banho: [
    { familia: 'fam_box_canto', larguras: [900, 800], onde: 'canto' },
    { familia: 'fam_vaso_sanitario', onde: 'parede' },
    { familia: 'fam_bancada_banheiro', larguras: [800, 600, 450], onde: 'parede' },
  ],
  lavabo: [
    { familia: 'fam_vaso_sanitario', onde: 'parede' },
    { familia: 'fam_bancada_banheiro', larguras: [500, 400], onde: 'parede' },
  ],
  servico: [
    { familia: 'fam_maquina_lavar', onde: 'canto' },
    { familia: 'fam_base_pia', larguras: [600], onde: 'parede' },
  ],
  escritorio: [
    { familia: 'fam_mesa_escritorio_gavetas', larguras: [1400, 1200], onde: 'parede' },
    { familia: 'fam_cadeira', onde: 'parede', frente: 'fam_mesa_escritorio_gavetas' },
  ],
  varanda: [
    { familia: 'fam_cadeira_bracos', onde: 'parede' },
    { familia: 'fam_cadeira_bracos', onde: 'parede', junto: 'fam_cadeira_bracos' },
  ],
};

function usosDe(nome: string): string[] {
  const n = nome.toLowerCase();
  if (n.startsWith('quarto') || n.startsWith('suíte')) return ['quarto'];
  if (n.startsWith('banheiro')) return ['banho'];
  if (n.startsWith('lavabo')) return ['lavabo'];
  if (n.startsWith('cozinha')) return ['cozinha'];
  if (n.startsWith('sala de jantar')) return ['jantar'];
  if (n.startsWith('sala')) return n.includes('jantar') ? ['sala', 'jantar'] : ['sala'];
  if (n.startsWith('estar')) return ['sala'];
  if (n.startsWith('área de serviço')) return ['servico'];
  if (n.startsWith('escritório')) return ['escritorio'];
  if (n.startsWith('varanda')) return ['varanda'];
  return [];
}

const sobrepoe = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 - 0.005 && b.x0 < a.x1 - 0.005 && a.y0 < b.y1 - 0.005 && b.y0 < a.y1 - 0.005;
const crescer = (c: Caixa, f: number): Caixa => ({ x0: c.x0 - f, y0: c.y0 - f, x1: c.x1 + f, y1: c.y1 + f });

function dentro(anel: readonly Pt[], q: Pt): boolean {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) d = !d;
  }
  return d;
}

function cabeNoAnel(anel: readonly Pt[], c: Caixa): boolean {
  const passos = (a: number, b: number): number[] => {
    const n = Math.max(2, Math.ceil((b - a) / 0.15));
    return Array.from({ length: n + 1 }, (_, i) => a + 0.01 + ((b - a - 0.02) * i) / n);
  };
  return passos(c.x0, c.x1).every((x) => passos(c.y0, c.y1).every((y) => dentro(anel, { x, y })));
}

/** Retângulo (mundo) que vai de `a` a `b` e avança `fundo` para o lado de `n`. */
function faixa(a: Pt, b: Pt, n: Pt, fundo: number): Caixa {
  const pts = [a, b, { x: a.x + n.x * fundo, y: a.y + n.y * fundo }, { x: b.x + n.x * fundo, y: b.y + n.y * fundo }];
  return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
}

interface Posta {
  familia: string;
  caixa: Caixa;
  /** Direção da frente. */
  n: Pt;
}

export function mobiliar(p: Project, newId: (prefixo: string) => string): { commands: Command[]; semLugar: string[] } {
  const sim = structuredClone(p);
  const commands: Command[] = [];
  const semLugar: string[] = [];
  const aplicar = (c: Command): void => {
    applyCommand(sim, c);
    commands.push(c);
  };
  /** Põe no projeto a família e as que ela aninha. */
  const carregar = (alvo: Project, familia: Familia, por: (c: Command) => void): void => {
    for (const f of [...dependenciasDaFamilia(familia, (id) => BIBLIOTECA_BASE.find((b) => b.id === id)), familia]) {
      if (!alvo.componentFamilies?.[f.id]) por({ type: 'upsertFamily', family: f });
    }
  };
  const locais = new Map<string, { x0: number; y0: number; x1: number; y1: number; altura: number }>();

  const caixaLocal = (familia: Familia, levelId: string, values: Record<string, number>) => {
    const chave = `${familia.id}|${JSON.stringify(values)}`;
    let c = locais.get(chave);
    if (!c) {
      const ensaio = structuredClone(sim);
      carregar(ensaio, familia, (cmd) => applyCommand(ensaio, cmd));
      const id = 'cm_ensaio';
      applyCommand(ensaio, { type: 'addComponent', component: { id, kind: 'component', familyId: familia.id, typeId: null, levelId, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values } });
      const caixa = caixaDoComponente(ensaio, ensaio.elements[id] as Component);
      if (!caixa) throw new Error(`sem caixa: ${familia.id}`);
      const nivel = ensaio.levels.find((l) => l.id === levelId)!.elevation;
      c = { x0: caixa.min[0], y0: caixa.min[1], x1: caixa.max[0], y1: caixa.max[1], altura: caixa.max[2] - nivel };
      locais.set(chave, c);
    }
    return c;
  };

  for (const nivel of p.levels) {
    const paredes = Object.values(p.elements).filter(isWall).filter((w) => w.levelId === nivel.id);
    if (paredes.length === 0) continue;
    const vaos = Object.values(p.elements)
      .filter(isOpening)
      .flatMap((o) => {
        const w = p.elements[o.hostId];
        if (!w || !isWall(w) || w.levelId !== nivel.id) return [];
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
        const t = openingType(p, o);
        const em = (s: number): Pt => ({ x: w.a.x + u.x * s, y: w.a.y + u.y * s });
        return [{ porta: o.kind === 'door', giro: t.plan === 'swing' && t.leaves > 0, largura: t.width, a: em(o.offset - t.width / 2), b: em(o.offset + t.width / 2), meio: em(o.offset), n: { x: -u.y, y: u.x } }];
      });
    const degraus: Pt[] = Object.values(p.elements).flatMap((e) =>
      e.kind === 'stair' && (e.levelId === nivel.id || e.topLevelId === nivel.id)
        ? (e.components as unknown as { risers?: { a: Pt; b: Pt }[]; boundary?: { a: Pt; b: Pt }[] }[]).flatMap((c) => [...(c.risers ?? []), ...(c.boundary ?? [])].flatMap((r) => [r.a, r.b]))
        : [],
    );
    const escada: Caixa | null = degraus.length
      ? { x0: Math.min(...degraus.map((q) => q.x)) - 0.1, y0: Math.min(...degraus.map((q) => q.y)) - 0.8, x1: Math.max(...degraus.map((q) => q.x)) + 0.1, y1: Math.max(...degraus.map((q) => q.y)) + 0.8 }
      : null;

    const pendentes: { uso: string; peca: Peca }[] = [];
    const salas = resolveRooms(p, nivel.id).sort((a, b) => Number(usosDe(a.name).includes('cozinha')) - Number(usosDe(b.name).includes('cozinha')));
    for (const sala of salas) {
      if (!sala.polygon) continue;
      const anel = sala.polygon[0]!.slice() as unknown as Pt[];
      const proibido: Caixa[] = escada ? [escada] : [];
      const janelas: Caixa[] = [];
      const noAnel = (q: Pt, n: Pt): number => (dentro(anel, { x: q.x + n.x * 0.25, y: q.y + n.y * 0.25 }) ? 1 : dentro(anel, { x: q.x - n.x * 0.25, y: q.y - n.y * 0.25 }) ? -1 : 0);
      for (const v of vaos) {
        const lado = noAnel(v.meio, v.n);
        if (lado === 0) continue;
        const n = { x: v.n.x * lado, y: v.n.y * lado };
        if (v.porta) proibido.push(faixa(v.a, v.b, n, v.giro ? v.largura + 0.1 : 0.7));
        else janelas.push(faixa(v.a, v.b, n, 0.35));
      }
      // Passagem aberta (separação): fica um corredor livre junto dela.
      for (const s of levelRoomSeparators(p, nivel.id)) {
        const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
        const n = { x: -(s.b.y - s.a.y) / L, y: (s.b.x - s.a.x) / L };
        const meio = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
        const lado = noAnel(meio, n);
        if (lado !== 0) proibido.push(faixa(s.a, s.b, { x: n.x * lado, y: n.y * lado }, 0.6));
      }
      // Arestas do anel com a normal para dentro.
      const arestas = anel.flatMap((a, i) => {
        const b = anel[(i + 1) % anel.length]!;
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        if (L < 0.35) return [];
        const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
        const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const n = { x: -u.y, y: u.x };
        const lado = dentro(anel, { x: meio.x + n.x * 0.05, y: meio.y + n.y * 0.05 }) ? 1 : -1;
        return [{ a, u, L, n: { x: n.x * lado, y: n.y * lado } }];
      });
      const xs = anel.map((q) => q.x);
      const ys = anel.map((q) => q.y);
      const bbox = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      const postas: Posta[] = [];

      type Lugar = { nota: number; values: Record<string, number>; x: number; y: number; rotation: number; caixa: Caixa; n: Pt };
      /** Lugares válidos da peça, do melhor para o pior, na primeira largura que tiver algum. */
      const lugares = (peca: Peca, familia: Familia, alvo?: Posta): Lugar[] => {
        for (const L of peca.larguras ?? [0]) {
          const values: Record<string, number> = L ? { L } : {};
          const local = caixaLocal(familia, nivel.id, values);
          const achados: Lugar[] = [];
          const tentar = (n: Pt, encosto: (c: Caixa) => { dx: number; dy: number }, extra: number): void => {
            const rotation = Math.atan2(n.x, -n.y);
            const cos = Math.cos(rotation);
            const sin = Math.sin(rotation);
            const cantos = [[local.x0, local.y0], [local.x1, local.y0], [local.x1, local.y1], [local.x0, local.y1]].map(([x, y]) => ({ x: x! * cos - y! * sin, y: x! * sin + y! * cos }));
            const r = { x0: Math.min(...cantos.map((q) => q.x)), y0: Math.min(...cantos.map((q) => q.y)), x1: Math.max(...cantos.map((q) => q.x)), y1: Math.max(...cantos.map((q) => q.y)) };
            const { dx, dy } = encosto(r);
            const caixa = { x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy };
            if (!cabeNoAnel(anel, peca.afastada ? crescer(caixa, peca.folga ?? 0) : caixa)) return;
            const comFolga = crescer(caixa, peca.folga ?? 0);
            if (proibido.some((q) => sobrepoe(caixa, q)) || postas.some((q) => sobrepoe(comFolga, q.caixa))) return;
            if (local.altura > 1.2 && janelas.some((q) => sobrepoe(caixa, q))) return;
            const c = { x: (caixa.x0 + caixa.x1) / 2, y: (caixa.y0 + caixa.y1) / 2 };
            let nota = extra;
            const perto = postas.find((q) => q.familia === peca.junto);
            if (perto) nota -= 10 * Math.hypot(Math.max(0, perto.caixa.x0 - caixa.x1, caixa.x0 - perto.caixa.x1), Math.max(0, perto.caixa.y0 - caixa.y1, caixa.y0 - perto.caixa.y1)) + (perto.n.x * n.x + perto.n.y * n.y > 0.9 ? 0 : 5);
            if (alvo) {
              const a = { x: (alvo.caixa.x0 + alvo.caixa.x1) / 2, y: (alvo.caixa.y0 + alvo.caixa.y1) / 2 };
              const adiante = (c.x - a.x) * alvo.n.x + (c.y - a.y) * alvo.n.y;
              const desvio = Math.abs((c.x - a.x) * alvo.n.y - (c.y - a.y) * alvo.n.x);
              if (alvo.n.x * n.x + alvo.n.y * n.y > -0.9 || adiante < 1.6 || adiante > 3.8 || desvio > 0.5) return;
              nota = -desvio * 6 - Math.abs(adiante - 2.6);
            }
            achados.push({ nota, values, x: dx, y: dy, rotation, caixa, n });
          };
          if (peca.onde === 'meio') {
            const meio = { x: (bbox.x0 + bbox.x1) / 2, y: (bbox.y0 + bbox.y1) / 2 };
            for (const n of alvo ? [{ x: -alvo.n.x, y: -alvo.n.y }] : [{ x: 0, y: -1 }, { x: 1, y: 0 }]) {
              for (let x = bbox.x0; x <= bbox.x1; x += 0.15) {
                for (let y = bbox.y0; y <= bbox.y1; y += 0.15) tentar(n, (r) => ({ dx: x - r.x0, dy: y - r.y0 }), -Math.hypot(x - meio.x, y - meio.y));
              }
            }
          } else {
            for (const e of arestas) {
              const deitada = Math.abs(e.u.x) > 0.99;
              for (let s = 0; s <= e.L; s += 0.05) {
                const q = { x: e.a.x + e.u.x * s, y: e.a.y + e.u.y * s };
                const encosto = (r: Caixa): { dx: number; dy: number } =>
                  deitada ? { dx: q.x - (r.x0 + r.x1) / 2, dy: e.n.y > 0 ? q.y - r.y0 : q.y - r.y1 } : { dx: e.n.x > 0 ? q.x - r.x0 : q.x - r.x1, dy: q.y - (r.y0 + r.y1) / 2 };
                const meia = (local.x1 - local.x0) / 2;
                const sobraPontas = Math.min(s - meia, e.L - s - meia);
                if (sobraPontas < -0.01) continue;
                // Canto quer a ponta; parede quer o meio do pano mais comprido.
                tentar(e.n, encosto, peca.onde === 'canto' ? -sobraPontas * 3 : e.L * 0.3 - Math.abs(s - e.L / 2));
              }
            }
          }
          if (achados.length) return achados.sort((x, y) => y.nota - x.nota);
        }
        return [];
      };
      const familiaDe = (id: string): Familia => {
        const familia = BIBLIOTECA_BASE.find((f) => f.id === id);
        if (!familia) throw new Error(`família ausente: ${id}`);
        return familia;
      };
      const por = (familia: Familia, l: Lugar): Posta => {
        carregar(sim, familia, aplicar);
        aplicar({
          type: 'addComponent',
          component: { id: newId('cm'), kind: 'component', familyId: familia.id, typeId: null, levelId: nivel.id, x: l.x, y: l.y, z: 0, rotation: l.rotation, mirrored: false, mark: '', ...(Object.keys(l.values).length ? { values: l.values } : {}) },
        });
        const posta = { familia: familia.id, caixa: l.caixa, n: l.n };
        postas.push(posta);
        return posta;
      };

      /** Resumo de uma peça posta num lugar, como o crítico a lê. */
      const resumoDe = (familia: Familia, l: Lugar, id: string): MovelResumo => {
        const local = caixaLocal(familia, nivel.id, l.values);
        const cos = Math.cos(l.rotation);
        const sin = Math.sin(l.rotation);
        const retangulo = [[local.x0, local.y0], [local.x1, local.y0], [local.x1, local.y1], [local.x0, local.y1]].map(([x, y]) => ({ x: l.x + x! * cos - y! * sin, y: l.y + x! * sin + y! * cos })) as MovelResumo['retangulo'];
        return {
          id,
          origem: 'componente',
          nome: familia.nome,
          familiaId: familia.id,
          categoriaFamilia: familia.categoria,
          categoria: categoriaDoMovel(familia.id, familia.nome),
          pavimentoId: nivel.id,
          ambienteId: sala.id,
          retangulo,
          centro: { x: (l.caixa.x0 + l.caixa.x1) / 2, y: (l.caixa.y0 + l.caixa.y1) / 2 },
          largura: local.x1 - local.x0,
          profundidade: local.y1 - local.y0,
          rotacao: l.rotation,
          espelhado: false,
          z: 0,
          altura: local.altura,
          frente: { x: Math.sin(l.rotation), y: -Math.cos(l.rotation) },
          naParede: false,
          fonteCaixa: 'caixa',
        };
      };
      /** As regras de quarto do crítico aplicadas a um arranjo: vazio = aceito. */
      const reprovado = (moveis: MovelResumo[]): boolean => {
        const portasEJanelas = vaos.filter((v) => noAnel(v.meio, v.n) !== 0).map((v, i) => {
          const L = Math.hypot(v.b.x - v.a.x, v.b.y - v.a.y) || 1;
          return { id: `ab_${i}`, tipo: v.porta ? 'porta' : 'janela', centro: v.meio, u: { x: (v.b.x - v.a.x) / L, y: (v.b.y - v.a.y) / L }, largura: L, espessuraParede: 0.15 };
        });
        const ambiente = { id: sala.id, nome: sala.name, poligono: [anel], aberturaIds: portasEJanelas.map((o) => o.id) };
        const pav = { id: nivel.id, nome: nivel.name, ambientes: [ambiente], aberturas: portasEJanelas, moveis };
        const ctx = { planta: { pavimentos: [pav] }, perfil: PERFIL_PADRAO } as unknown as ContextoRegra;
        return REGRAS_MOVEIS_QUARTO.some((r) => r.verifica(ctx).length > 0);
      };
      /** Criado encostado num lado da cama, na linha da cabeceira. */
      const criadoAoLado = (cama: Lugar, lado: -1 | 1): Lugar | null => {
        const familia = familiaDe('fam_criado_mudo');
        const local = caixaLocal(familia, nivel.id, {});
        const n = cama.n;
        const t = { x: -n.y, y: n.x };
        const rotation = cama.rotation;
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const cantos = [[local.x0, local.y0], [local.x1, local.y0], [local.x1, local.y1], [local.x0, local.y1]].map(([x, y]) => ({ x: x! * cos - y! * sin, y: x! * sin + y! * cos }));
        const r = { x0: Math.min(...cantos.map((q) => q.x)), y0: Math.min(...cantos.map((q) => q.y)), x1: Math.max(...cantos.map((q) => q.x)), y1: Math.max(...cantos.map((q) => q.y)) };
        const horizontal = Math.abs(t.x) > 0.5;
        const paraMais = (horizontal ? t.x : t.y) * lado > 0;
        const dx = horizontal ? (paraMais ? cama.caixa.x1 + 0.01 - r.x0 : cama.caixa.x0 - 0.01 - r.x1) : n.x > 0 ? cama.caixa.x0 - r.x0 : cama.caixa.x1 - r.x1;
        const dy = horizontal ? (n.y > 0 ? cama.caixa.y0 - r.y0 : cama.caixa.y1 - r.y1) : paraMais ? cama.caixa.y1 + 0.01 - r.y0 : cama.caixa.y0 - 0.01 - r.y1;
        const caixa = { x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy };
        if (!cabeNoAnel(anel, caixa) || proibido.some((q) => sobrepoe(caixa, q))) return null;
        return { nota: 0, values: {}, x: dx, y: dy, rotation, caixa, n };
      };
      /**
       * Cama, criados e armário decididos juntos: a primeira combinação sem reprovação, da cama maior para a menor e,
       * sem lugar para o armário (suíte com closet, por exemplo), o conjunto sem ele.
       */
      const arrumarQuarto = (): void => {
        const cama = familiaDe('fam_cama');
        const criado = familiaDe('fam_criado_mudo');
        const armario = familiaDe('fam_guarda_roupa_conjunto');
        const temCloset = salas.some((s) => s.name.toLowerCase().startsWith('closet'));
        for (const comArmario of [true, false]) {
          for (const larguraCama of [1380, 880]) {
            const camas = lugares({ familia: cama.id, larguras: [larguraCama], onde: 'parede' }, cama);
            let tentadas = 0;
            for (let i = 0; i < camas.length && tentadas < 60; i += 2) {
              const c = camas[i]!;
              const criados = ([-1, 1] as const).map((lado) => criadoAoLado(c, lado)).filter((x): x is Lugar => !!x);
              if (larguraCama >= 1200 && criados.length < 2) continue;
              const base = [resumoDe(cama, c, 'cama'), ...criados.map((x, k) => resumoDe(criado, x, `criado_${k}`))];
              if (reprovado(base)) continue;
              tentadas++;
              const por3 = (): void => {
                por(cama, c);
                for (const x of criados) por(criado, x);
              };
              if (!comArmario) {
                por3();
                if (!temCloset) semLugar.push(`${nivel.name} / ${sala.name}: ${armario.nome}`);
                return;
              }
              const antes = postas.length;
              postas.push({ familia: cama.id, caixa: c.caixa, n: c.n }, ...criados.map((x) => ({ familia: criado.id, caixa: x.caixa, n: x.n })));
              let escolhido: Lugar | undefined;
              for (const L of [1800, 1500, 1200, 900]) {
                const opcoes = lugares({ familia: armario.id, larguras: [L], onde: 'canto' }, armario);
                for (let k = 0; k < opcoes.length && k < 90 && !escolhido; k += 3) {
                  if (!reprovado([...base, resumoDe(armario, opcoes[k]!, 'armario')])) escolhido = opcoes[k];
                }
                if (escolhido) break;
              }
              postas.length = antes;
              if (!escolhido) continue;
              por3();
              por(armario, escolhido);
              return;
            }
          }
        }
        semLugar.push(`${nivel.name} / ${sala.name}: cama`);
      };

      const usos = usosDe(sala.name);
      if (usos.includes('quarto')) {
        arrumarQuarto();
        continue;
      }
      const extras = pendentes.filter((x) => usos.includes(x.uso));
      for (const peca of [...usos.flatMap((u) => PECAS[u] ?? []), ...extras.flatMap((): Peca[] => [
        { familia: 'fam_mesa', larguras: [900, 700], onde: 'parede' },
        { familia: 'fam_cadeira', onde: 'meio', junto: 'fam_mesa' },
        { familia: 'fam_cadeira', onde: 'meio', junto: 'fam_mesa' },
      ])]) {
        const familia = familiaDe(peca.familia);
        // Mesa: primeiro com a passagem inteira à volta, paredes incluídas.
        let opcoes = peca.folga ? lugares({ ...peca, folga: PASSAGEM_DA_MESA, afastada: true }, familia) : [];
        if (opcoes.length === 0) opcoes = lugares(peca, familia);
        if (peca.par) {
          const outra = familiaDe(peca.par.familia);
          let colocado = false;
          for (let i = 0; i < opcoes.length; i += 4) {
            const l = opcoes[i]!;
            const posta = { familia: familia.id, caixa: l.caixa, n: l.n };
            postas.push(posta);
            const frente = lugares(peca.par, outra, posta)[0];
            postas.pop();
            if (!frente) continue;
            const a = por(familia, l);
            const b = por(outra, frente);
            // Área de estar: nada entra entre o sofá e o rack.
            proibido.push({ x0: Math.min(a.caixa.x0, b.caixa.x0), y0: Math.min(a.caixa.y0, b.caixa.y0), x1: Math.max(a.caixa.x1, b.caixa.x1), y1: Math.max(a.caixa.y1, b.caixa.y1) });
            colocado = true;
            break;
          }
          if (colocado) continue;
          semLugar.push(`${nivel.name} / ${sala.name}: ${outra.nome} de frente para ${familia.nome}`);
          const solta = lugares({ ...peca.par, onde: 'parede' }, outra)[0];
          if (solta) por(outra, solta);
        }
        if (opcoes[0]) por(familia, opcoes[0]);
        else if (peca.senaoEm) pendentes.push({ uso: peca.senaoEm, peca });
        else semLugar.push(`${nivel.name} / ${sala.name}: ${familia.nome}`);
      }
    }
  }
  return { commands, semLugar };
}
