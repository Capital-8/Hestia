import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATERIALS,
  SCHEMA_VERSION,
  createEmptyProject,
  definicoesPorFonte,
  materialDoCatalogoUnico,
  materialEfetivo,
  materials,
  migrateProject,
  normalizarMaterial,
  superficiePadraoDoMaterial,
  type Material,
} from './index.ts';

const BASE: Material = { id: 'mat_teste', name: 'Teste', color: '#336699', hatch: 'diagonal', gloss: 0.2, opacity: 1, cost: 0, unit: 'm2' };

/** Todos os materiais que vêm no programa: padrões + extras + registros do catálogo único. */
function todosOsMateriais(): Material[] {
  const out: Material[] = [...materials('pt')];
  for (const fonte of ['movel', 'papel', 'instalacao', 'placa', 'tecido', 'terreno'] as const) {
    for (const d of definicoesPorFonte(fonte)) {
      const m = materialDoCatalogoUnico(d.id, 'pt');
      if (m) out.push(m);
      if (d.idCatalogoProjeto) {
        const proj = materialDoCatalogoUnico(d.idCatalogoProjeto, 'pt');
        if (proj) out.push(proj);
      }
    }
  }
  return out;
}

describe('superficiePadraoDoMaterial', () => {
  it('não herda a hachura de corte em nenhum material padrão do programa', () => {
    for (const m of todosOsMateriais()) {
      const a = superficiePadraoDoMaterial(m);
      const outraHachura: Material['hatch'] = m.hatch === 'diagonal' ? 'cross' : 'diagonal';
      const b = superficiePadraoDoMaterial({ ...m, hatch: outraHachura });
      expect(a, m.id).toEqual(b);
      if (a.padrao !== 'none') {
        expect(a.tamanho, `${m.id} tem tamanho real`).toBeDefined();
        expect(a.tamanho!.larguraM, m.id).toBeGreaterThan(0);
        expect(a.tamanho!.alturaM, m.id).toBeGreaterThan(0);
      } else {
        expect(a.tamanho, m.id).toBeUndefined();
      }
    }
  });

  it('lisos (pintura, reboco, argamassa, gesso, metal, vidro, tecido) saem sem hachura', () => {
    const lisos = [
      'mat_tinta', 'mat_reboco', 'mat_argamassa', 'mat_gesso', 'mat_perfil', 'mat_aco', 'mat_aluminio',
      'mat_vidro', 'mat_tecido_linho', 'mat_pvc', 'mat_camara_ar', 'mat_la', 'mat_eps',
    ];
    const porId = new Map(materials('pt').map((m) => [m.id, m]));
    for (const id of lisos) {
      const m = porId.get(id);
      expect(m, id).toBeDefined();
      expect(superficiePadraoDoMaterial(m!), id).toEqual({ padrao: 'none' });
    }
  });

  it('categorias explícitas do catálogo e materiais do usuário seguem a tabela', () => {
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'wood' })).toMatchObject({ padrao: 'horizontal' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'stone' })).toMatchObject({ padrao: 'stone' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'brick' })).toMatchObject({ padrao: 'exposedBrick' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'ceramic' })).toMatchObject({ padrao: 'cross' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'metal' })).toEqual({ padrao: 'none' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'glass' })).toEqual({ padrao: 'none' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'fabric' })).toEqual({ padrao: 'none' });
    expect(superficiePadraoDoMaterial({ ...BASE, category: 'paint' })).toEqual({ padrao: 'none' });
    // Desconhecido do usuário: liso, sem tamanho e sem copiar a hachura de corte.
    expect(superficiePadraoDoMaterial({ ...BASE, id: 'mat_do_usuario', category: undefined, hatch: 'timber' })).toEqual({ padrao: 'none' });
    expect(superficiePadraoDoMaterial({ ...BASE, id: 'mat_do_usuario', category: 'minha_categoria', hatch: 'diagonal' })).toEqual({ padrao: 'none' });
  });

  it('madeira e laminado: réguas na largura real, nunca o timber ondulado', () => {
    const porId = new Map(materials('pt').map((m) => [m.id, m]));
    for (const id of ['mat_madeira', 'mat_piso_madeira', 'mat_carvalho_claro', 'mat_piso_vinilico', 'mat_pvc_amadeirado']) {
      const r = superficiePadraoDoMaterial(porId.get(id)!);
      expect(r.padrao, id).toBe('horizontal');
      expect(r.padrao, id).not.toBe('timber');
      expect(r.tamanho!.larguraM, id).toBeGreaterThan(0);
      expect(r.tamanho!.alturaM, id).toBeGreaterThan(0);
    }
    expect(superficiePadraoDoMaterial(porId.get('mat_madeira')!)).toEqual({ padrao: 'horizontal', tamanho: { larguraM: 0.15, alturaM: 1.2 } });
  });

  it('porcelanato/cerâmica, tijolo/bloco, pedra, telha, grama, brita, areia e água têm padrão próprio', () => {
    const porId = new Map(todosOsMateriais().map((m) => [m.id, m]));
    for (const id of ['mat_ceramica', 'mat_porcelanato', 'mat_ceramica_revestimento']) {
      const r = superficiePadraoDoMaterial(porId.get(id)!);
      expect(r.padrao, id).toBe('cross');
      expect(r.tamanho!.larguraM, id).toBeGreaterThan(0);
      expect(r.tamanho!.alturaM, id).toBeGreaterThan(0);
    }
    for (const id of ['mat_tijolo_aparente', 'mat_bloco14', 'mat_tijolinho_ingles']) {
      const r = superficiePadraoDoMaterial(porId.get(id)!);
      expect(r.padrao, id).toBe('exposedBrick');
      expect(r.tamanho!.larguraM, id).toBeGreaterThan(0);
      expect(r.tamanho!.alturaM, id).toBeGreaterThan(0);
    }
    expect(superficiePadraoDoMaterial(porId.get('mat_pedra')!)).toMatchObject({ padrao: 'stone' });
    expect(superficiePadraoDoMaterial(porId.get('mat_telha_ceramica')!).padrao).not.toBe('none');
    expect(superficiePadraoDoMaterial(porId.get('mat_grama')!)).toMatchObject({ padrao: 'grass' });
    expect(superficiePadraoDoMaterial(porId.get('mat_brita')!)).toMatchObject({ padrao: 'gravel' });
    expect(superficiePadraoDoMaterial(porId.get('mat_areia_solo')!)).toMatchObject({ padrao: 'sand' });
    expect(superficiePadraoDoMaterial(porId.get('mat_agua')!)).toMatchObject({ padrao: 'water' });
  });

  it('tamanho padrão é coerente com a textura quando ela declara escalaMetros', () => {
    for (const m of todosOsMateriais()) {
      const t = m.aparencia?.textura;
      const r = superficiePadraoDoMaterial(m);
      if (!t || !(t.escalaMetros > 0) || !r.tamanho) continue;
      const sx = t.escalaMetros;
      const sy = t.escalaMetrosY && t.escalaMetrosY > 0 ? t.escalaMetrosY : sx;
      const nx = sx / r.tamanho.larguraM;
      const ny = sy / r.tamanho.alturaM;
      expect(Math.abs(nx - Math.round(nx)), `${m.id} X`).toBeLessThan(1e-6);
      expect(Math.abs(ny - Math.round(ny)), `${m.id} Y`).toBeLessThan(1e-6);
    }
    const porcelanato = materials('pt').find((m) => m.id === 'mat_porcelanato')!;
    expect(porcelanato.aparencia?.textura?.escalaMetros).toBe(1.2);
    expect(superficiePadraoDoMaterial(porcelanato).tamanho).toEqual({ larguraM: 0.6, alturaM: 0.6 });
  });

  it('materialEfetivo devolve o tamanho e escolha explícita em graficos.superficie vence', () => {
    const madeira = DEFAULT_MATERIALS.find((m) => m.id === 'mat_madeira')!;
    const ef = materialEfetivo(madeira);
    expect(ef.superficie.primeiroPlano).toEqual({ padrao: 'horizontal', cor: undefined, tamanho: { larguraM: 0.15, alturaM: 1.2 } });
    expect(ef.corte.primeiroPlano.padrao).toBe('timber');

    const explicito = normalizarMaterial({
      ...madeira,
      graficos: { superficie: { primeiroPlano: { padrao: 'dots', cor: '#112233', tamanho: { larguraM: 0.6, alturaM: 0.3 } } } },
    });
    const ee = materialEfetivo(explicito);
    expect(ee.superficie.primeiroPlano).toEqual({ padrao: 'dots', cor: '#112233', tamanho: { larguraM: 0.6, alturaM: 0.3 } });
  });
});

describe('normalizarMaterial: tamanho real da camada gráfica', () => {
  it('aceita e preserva tamanho válido; descarta inválido sem recusar o material', () => {
    const valido = normalizarMaterial({
      ...BASE,
      id: 'mat_x',
      graficos: { superficie: { primeiroPlano: { padrao: 'cross', tamanho: { larguraM: 0.6, alturaM: 0.3 } } } },
    });
    expect(valido.graficos).toEqual({ superficie: { primeiroPlano: { padrao: 'cross', tamanho: { larguraM: 0.6, alturaM: 0.3 } } } });

    const invalido = normalizarMaterial({
      ...BASE,
      id: 'mat_y',
      graficos: { superficie: { primeiroPlano: { padrao: 'cross', tamanho: { larguraM: 0, alturaM: NaN } } } },
    });
    expect(invalido.graficos).toEqual({ superficie: { primeiroPlano: { padrao: 'cross' } } });
    const soInvalido = normalizarMaterial({
      ...BASE,
      id: 'mat_z',
      graficos: { superficie: { primeiroPlano: { tamanho: { larguraM: -1, alturaM: 0.5 } } } },
    });
    expect(soInvalido.graficos).toBeUndefined();
  });
});

describe('projeto salvo sem graficos', () => {
  it('abre na mesma versão sem migrar nem gravar e materialEfetivo já decide a superfície nova', () => {
    const p = createEmptyProject();
    const raw = JSON.parse(JSON.stringify(p)) as { schemaVersion: number; materials: Record<string, Material> };
    expect(raw.schemaVersion).toBe(SCHEMA_VERSION);
    for (const m of Object.values(raw.materials)) expect(m.graficos).toBeUndefined();
    const antes = materialEfetivo(raw.materials.mat_madeira!).superficie.primeiroPlano;
    const aberto = migrateProject(raw);
    expect(aberto.schemaVersion).toBe(SCHEMA_VERSION);
    expect(aberto.materials.mat_madeira!.graficos).toBeUndefined();
    for (const m of Object.values(aberto.materials)) expect(m.graficos).toBeUndefined();
    expect(materialEfetivo(aberto.materials.mat_madeira!).superficie.primeiroPlano).toEqual(antes);
    expect(antes).toEqual({ padrao: 'horizontal', cor: undefined, tamanho: { larguraM: 0.15, alturaM: 1.2 } });
  });

  it('repetidas consultas usam o cache do mesmo material (decisão O(1))', () => {
    const m = DEFAULT_MATERIALS.find((x) => x.id === 'mat_madeira')!;
    expect(superficiePadraoDoMaterial(m)).toBe(superficiePadraoDoMaterial(m));
  });
});
