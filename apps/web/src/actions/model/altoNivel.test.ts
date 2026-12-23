import { describe, expect, it } from 'vitest';
import {
  ActionError,
  createActionRegistry,
  type ActionContext,
  type JsonValue,
  type ProjectSnapshot,
} from '@hestia/action-api';
import { outerPerimeter, resolveRooms } from '@hestia/engine';
import { boxOf, pointInPolygon } from '@hestia/geom';
import {
  applyCommand,
  createEmptyProject,
  floorTypeThickness,
  isCeiling,
  isFloor,
  isOpening,
  isRoof,
  isRoom,
  isSlab,
  isWall,
  makeLevel,
  openingType,
  validateProject,
  wallLength,
  wallThicknessOf,
  wallType,
  type Command,
  type Project,
} from '@hestia/model';
import { modelActions } from './index.ts';

const registry = createActionRegistry(modelActions);

function cenario() {
  const base = createEmptyProject('teste-e3');
  base.levels.push(makeLevel({ id: 'lv_2', name: 'Cobertura', elevation: 6 }));
  const ensaio = structuredClone(base);
  let seq = 0;
  const ctx = (): ActionContext => ({
    sessionId: 'teste-e3',
    pluginId: null,
    rev: 1,
    read: () => structuredClone(ensaio) as unknown as ProjectSnapshot,
    newId: (prefix) => `${prefix}_${++seq}`,
  });
  return {
    base,
    ensaio,
    async run(id: string, params: Readonly<Record<string, JsonValue>>) {
      const saida = await registry.run(id, params, ctx());
      const comandos = (saida.commands ?? []) as readonly Command[];
      for (const c of comandos) applyCommand(ensaio, c);
      return {
        comandos,
        result: saida.result as Readonly<Record<string, JsonValue>>,
      };
    },
  };
}

async function erroDe(p: Promise<unknown>): Promise<ActionError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ActionError) return e;
    throw e;
  }
  throw new Error('esperava ActionError');
}

function errosDe(p: Project): string[] {
  return validateProject(p)
    .filter((i) => i.severity === 'error')
    .map((i) => `${i.code}:${i.elementId ?? ''}`);
}

describe('ambiente.completo', () => {
  it('cria paredes fechadas, Room, piso pela face interna e forro vinculado', async () => {
    const c = cenario();
    const res = await c.run('ambiente.completo', {
      levelId: 'lv_0',
      nome: 'Sala',
      origem: { x: 1, y: 2 },
      largura: 4,
      profundidade: 3,
    });
    expect(res.result.sobreLaje).toBe(false);

    const paredes = Object.values(c.ensaio.elements).filter(isWall);
    const pisos = Object.values(c.ensaio.elements).filter(isFloor);
    const forros = Object.values(c.ensaio.elements).filter(isCeiling);
    const rooms = Object.values(c.ensaio.elements).filter(isRoom);

    expect(paredes).toHaveLength(4);
    expect(rooms).toHaveLength(1);
    expect(pisos).toHaveLength(1);
    expect(forros).toHaveLength(1);

    const sala = resolveRooms(c.ensaio, 'lv_0')[0]!;
    expect(sala.problem).toBeNull();
    // Face interna descontando wt_alv14 (0.184 m de espessura): 3.816 x 2.816 m = ~10.746 m².
    expect(sala.area).toBeGreaterThan(10.5);
    expect(sala.area).toBeLessThan(11.1);

    // Piso fica estritamente dentro dos eixos das paredes (face interna, não eixo).
    const boxPiso = boxOf(pisos[0]!.boundary);
    expect(boxPiso.minX).toBeGreaterThan(1.05);
    expect(boxPiso.maxX).toBeLessThan(4.95);
    expect(boxPiso.minY).toBeGreaterThan(2.05);
    expect(boxPiso.maxY).toBeLessThan(4.95);
    expect(forros[0]!.roomId).toBe(rooms[0]!.id);
    expect(errosDe(c.ensaio)).toEqual([]);

    // Ambiente adjacente reaproveita a parede compartilhada em x = 5 sem sobrepor.
    const adj = await c.run('ambiente.completo', {
      levelId: 'lv_0',
      nome: 'Cozinha',
      origem: { x: 5, y: 2 },
      largura: 3,
      profundidade: 3,
    });
    expect((adj.result.paredesReutilizadas as string[]).length).toBe(1);
    expect(Object.values(c.ensaio.elements).filter(isWall)).toHaveLength(7);
    expect(validateProject(c.ensaio).filter((i) => i.code === 'wall-overlap')).toEqual([]);
    expect(errosDe(c.ensaio)).toEqual([]);
  });

  it('detecta laje existente e aplica sobreLaje automaticamente para evitar slab-floor-overlap', async () => {
    const c = cenario();
    await c.run('laje.criar', {
      levelId: 'lv_0',
      contorno: [
        { x: -0.2, y: -0.2 },
        { x: 5.2, y: -0.2 },
        { x: 5.2, y: 4.2 },
        { x: -0.2, y: 4.2 },
      ],
    });
    const res = await c.run('ambiente.completo', {
      levelId: 'lv_0',
      nome: 'Estúdio',
      largura: 5,
      profundidade: 4,
    });
    expect(res.result.sobreLaje).toBe(true);
    const piso = Object.values(c.ensaio.elements).filter(isFloor)[0]!;
    expect(piso.heightOffset).toBeCloseTo(floorTypeThickness(c.ensaio.floorTypes[piso.typeId]!), 6);
    expect(validateProject(c.ensaio).filter((i) => i.code === 'slab-floor-overlap')).toEqual([]);
  });
});

describe('superficies.ambiente', () => {
  it('aplica piso sobre laje e forro vinculado na face interna de todos os ambientes fechados', async () => {
    const c = cenario();
    // Dois ambientes lado a lado sem piso nem forro + laje geral.
    await c.run('ambiente.completo', { levelId: 'lv_0', nome: 'Sala', largura: 4, profundidade: 4, comPiso: false, comForro: false });
    await c.run('ambiente.completo', { levelId: 'lv_0', nome: 'Quarto', origem: { x: 4, y: 0 }, largura: 3, profundidade: 4, comPiso: false, comForro: false });
    await c.run('laje.criar', { levelId: 'lv_0', modo: 'perimetro' });

    const res = await c.run('superficies.ambiente', { levelId: 'lv_0', todos: true });
    expect((res.result.pisos as unknown[]).length).toBe(2);
    expect((res.result.forros as unknown[]).length).toBe(2);
    expect(res.result.sobreLaje).toBe(true);

    const pisos = Object.values(c.ensaio.elements).filter(isFloor);
    expect(pisos).toHaveLength(2);
    for (const piso of pisos) {
      expect(piso.heightOffset).toBeCloseTo(floorTypeThickness(c.ensaio.floorTypes[piso.typeId]!), 6);
    }
    expect(validateProject(c.ensaio).filter((i) => i.code === 'slab-floor-overlap')).toEqual([]);
    expect(errosDe(c.ensaio)).toEqual([]);

    // Segunda chamada com ignorarExistentes=true (padrão) não duplica superfícies.
    const repetir = await c.run('superficies.ambiente', { levelId: 'lv_0', todos: true });
    expect((repetir.result.pisos as unknown[]).length).toBe(0);
    expect(repetir.result.ignorados).toBe(4);
  });
});

describe('porta.posicionar', () => {
  it('posiciona porta dentro da parede, com boneca de canto, sentido para o ambiente e dobradiça na parede próxima', async () => {
    const c = cenario();
    const s = await c.run('ambiente.completo', { levelId: 'lv_0', nome: 'Quarto', largura: 4, profundidade: 4 });
    const qId = s.result.ambienteId as string;
    const paredes = Object.values(c.ensaio.elements).filter(isWall);
    const paredeSul = paredes.find((w) => Math.abs(w.a.y) < 1e-4 && Math.abs(w.b.y) < 1e-4)!;
    const espCanto = wallThicknessOf(wallType(c.ensaio, paredeSul));

    // A parede vai de (0,0) a (4,0); com outro quarto/espaço em +y, o lado interno é +n (flipFacing=false).
    const porta = await c.run('porta.posicionar', {
      hostId: paredeSul.id,
      typeId: 'ot_p80',
      alinhamento: 'inicio',
      afastamento: 0.15,
      abrirPara: 'ambiente',
      ambienteId: qId,
      dobradica: 'parede_proxima',
    });

    const ab = Object.values(c.ensaio.elements).filter(isOpening)[0]!;
    const tipo = openingType(c.ensaio, ab);
    const L = wallLength(paredeSul);
    // Vão estritamente dentro da parede e afastado 0,15 m da face interna da parede perpendicular (espCanto / 2).
    expect(ab.offset - tipo.width / 2).toBeGreaterThanOrEqual(espCanto / 2 + 0.15 - 1e-6);
    expect(ab.offset + tipo.width / 2).toBeLessThanOrEqual(L - espCanto / 2 + 1e-6);
    expect(ab.flipHand).toBe(false);
    expect(porta.result.folgaInicio).toBeCloseTo(0.15, 4);

    // Verifica que a folha abre de fato para dentro do polígono resolvido do Quarto.
    const sala = resolveRooms(c.ensaio, 'lv_0')[0]!;
    const u = { x: (paredeSul.b.x - paredeSul.a.x) / L, y: (paredeSul.b.y - paredeSul.a.y) / L };
    const n = { x: -u.y, y: u.x };
    const sinal = ab.flipFacing ? -1 : 1;
    const pontoSwing = {
      x: paredeSul.a.x + u.x * ab.offset + n.x * sinal * (espCanto / 2 + 0.4),
      y: paredeSul.a.y + u.y * ab.offset + n.y * sinal * (espCanto / 2 + 0.4),
    };
    expect(pointInPolygon(pontoSwing, sala.polygon!)).toBe(true);
    expect(validateProject(c.ensaio).filter((i) => i.code === 'opening-out-of-wall')).toEqual([]);
  });

  it('alinha porta frente a frente com referência e recusa vão sem espaço', async () => {
    const c = cenario();
    await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0' });
    await c.run('parede.criar', { a: { x: 0, y: 2 }, b: { x: 4, y: 2 }, levelId: 'lv_0' });
    const p1 = await c.run('porta.posicionar', { hostId: 'w_1', alinhamento: 'centro' });
    const p2 = await c.run('porta.posicionar', { hostId: 'w_2', alinhamento: 'alinhada', referenciaId: p1.result.id as string });
    expect(p2.result.offset).toBeCloseTo(p1.result.offset as number, 6);

    const curtaWall = await c.run('parede.criar', { a: { x: 10, y: 0 }, b: { x: 10.6, y: 0 }, levelId: 'lv_0' });
    const curta = await erroDe(c.run('porta.posicionar', { hostId: curtaWall.result.id as string, typeId: 'ot_p80' }));
    expect(curta.code).toBe('invalid_params');
  });
});

describe('casa.criar', () => {
  it('gera casa completa (2 quartos, 1 banheiro) com paredes fechadas, laje, pisos sobre laje, portas e janelas válidas', async () => {
    const c = cenario();
    const res = await c.run('casa.criar', {
      levelId: 'lv_0',
      quartos: 2,
      banheiros: 1,
    });

    const paredes = Object.values(c.ensaio.elements).filter(isWall);
    const lajes = Object.values(c.ensaio.elements).filter(isSlab);
    const pisos = Object.values(c.ensaio.elements).filter(isFloor);
    const forros = Object.values(c.ensaio.elements).filter(isCeiling);
    const aberturas = Object.values(c.ensaio.elements).filter(isOpening);

    expect(lajes).toHaveLength(1);
    // Programa padrão: sala, cozinha, serviço, circulação, 2 quartos, banheiro, varanda e garagem.
    const nomes = (res.result.ambientes as Array<{ nome: string }>).map((a) => a.nome);
    expect(nomes).toEqual(expect.arrayContaining(['Cozinha', 'Área de Serviço', 'Circulação', 'Quarto 1', 'Quarto 2', 'Garagem', 'Varanda']));
    const abertos = nomes.filter((n) => n.startsWith('Varanda') || n.startsWith('Garagem')).length;
    expect(pisos).toHaveLength(nomes.length);
    expect(forros).toHaveLength(nomes.length - abertos);
    expect(paredes.length).toBeGreaterThanOrEqual(10);

    // Todos os ambientes fecham circuito válido e os pisos ficam contidos na face interna.
    const resolvidos = resolveRooms(c.ensaio, 'lv_0');
    expect(resolvidos).toHaveLength(nomes.length);
    for (const r of resolvidos) {
      expect(r.problem).toBeNull();
      expect(r.polygon).not.toBeNull();
      expect(r.area).toBeGreaterThan(2.5);
    }

    // A laje cobre o perímetro das paredes (e as áreas abertas) e os pisos repousam sobre ela.
    const perim = boxOf(outerPerimeter(c.ensaio, 'lv_0')!);
    const laje = boxOf(lajes[0]!.boundary);
    expect(laje.minX).toBeLessThanOrEqual(perim.minX + 1e-6);
    expect(laje.minY).toBeLessThanOrEqual(perim.minY + 1e-6);
    expect(laje.maxX).toBeGreaterThanOrEqual(perim.maxX - 1e-6);
    expect(laje.maxY).toBeGreaterThanOrEqual(perim.maxY - 1e-6);
    for (const piso of pisos) {
      expect(piso.heightOffset).toBeCloseTo(floorTypeThickness(c.ensaio.floorTypes[piso.typeId]!), 6);
    }

    // Toda porta/janela cabe na parede hospedeira e não há colisões.
    const portas = aberturas.filter((a) => a.kind === 'door');
    const janelas = aberturas.filter((a) => a.kind === 'window');
    expect(portas.length).toBeGreaterThanOrEqual(6);
    expect(janelas.length).toBeGreaterThanOrEqual(5);
    for (const ab of aberturas) {
      const host = paredes.find((w) => w.id === ab.hostId)!;
      const tipo = openingType(c.ensaio, ab);
      expect(ab.offset - tipo.width / 2).toBeGreaterThanOrEqual(0);
      expect(ab.offset + tipo.width / 2).toBeLessThanOrEqual(wallLength(host) + 1e-6);
    }

    const issues = validateProject(c.ensaio);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues.filter((i) => ['wall-overlap', 'opening-out-of-wall', 'opening-overlap', 'slab-floor-overlap'].includes(i.code))).toEqual([]);
  });

  it('gera programa completo com suíte, lavanderia, dimensões explícitas e telhado com paredes anexadas', async () => {
    const c = cenario();
    const res = await c.run('casa.criar', {
      levelId: 'lv_0',
      quartos: 2,
      suites: 1,
      banheiros: 2,
      cozinhaIntegrada: true,
      lavanderia: true,
      largura: 11,
      profundidade: 9,
      telhado: true,
      telhadoForma: 'hip',
    });
    // A largura pedida é ocupada; a profundidade é o limite.
    expect(res.result.largura).toBe(11);
    expect(res.result.profundidade).toBeLessThanOrEqual(9);
    const roof = Object.values(c.ensaio.elements).filter(isRoof)[0]!;
    expect(roof.shape).toBe('hip');
    const paredes = Object.values(c.ensaio.elements).filter(isWall);
    expect(paredes.every((w) => w.attachTopToRoof === true)).toBe(true);
    expect(errosDe(c.ensaio)).toEqual([]);

    const pequeno = await erroDe(c.run('casa.criar', { levelId: 'lv_0', quartos: 3, banheiros: 2, largura: 4 }));
    expect(pequeno.code).toBe('invalid_params');
  });

  it('permite quartos: 0 (térreo social com sala, cozinha, lavabo e lavanderia opcional)', async () => {
    const c = cenario();
    const res = await c.run('casa.criar', {
      levelId: 'lv_0',
      quartos: 0,
      banheiros: 1,
      lavanderia: true,
    });
    const nomes = (res.result.ambientes as Array<{ nome: string }>).map((a) => a.nome);
    expect(nomes).toEqual(expect.arrayContaining(['Sala de Estar e Jantar', 'Lavabo', 'Cozinha', 'Área de Serviço']));
    expect(nomes.filter((n) => n.startsWith('Quarto') || n.startsWith('Suíte'))).toEqual([]);
    const resolvidos = resolveRooms(c.ensaio, 'lv_0');
    expect(resolvidos.every((r) => r.problem === null)).toBe(true);
    expect(errosDe(c.ensaio)).toEqual([]);
  });
});
