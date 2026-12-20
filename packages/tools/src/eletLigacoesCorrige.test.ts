import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Ficha elet-ligacoes-corrige: o comando de conexão (Eletroduto, Ligar e connectComponents) enxerga os pontos novos das
 * famílias corrigidas — forca das luminárias, laço das de alarme, saída do quadro e placa iluminada condicional.
 */

type Ctx = ReturnType<typeof makeEnv>;

function colocar(ctx: Ctx, familiaId: string, id: string, x: number, y: number, values: Record<string, unknown> = {}): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  if (!ctx.store.project.componentFamilies?.[familiaId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: familiaId, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId: 'lv_0',
      x, y, z: 0, rotation: 0, mirrored: false, values, mark: id,
    } as unknown as Component,
  });
}

const abertasDo = (ctx: Ctx, id: string): string[] => ligacoesAbertas(ctx.store.project).filter((a) => a.componentId === id).map((a) => `${a.lig.dominio}:${a.lig.id}`).sort();

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.modoCota = 'subir_primeiro';
  opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
});

describe('pontos novos das ligações corrigidas no comando de conexão', () => {
  it('ligacoesAbertas expõe força das luminárias, laço de alarme, saída do quadro e placa iluminada condicional', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_luz_plafon', 'luz', 1, 1);
    colocar(ctx, 'fam_inc_detector_fumaca', 'det', 2, 2);
    colocar(ctx, 'fam_quadro_distribuicao', 'qd', 3, 3);
    colocar(ctx, 'fam_inc_placa_saida', 'pl-foto', 4, 4);
    colocar(ctx, 'fam_inc_placa_saida', 'pl-ilum', 5, 4, { tecnologia: 'iluminada' });

    expect(abertasDo(ctx, 'luz')).toContain('eletrica_forca:forca');
    expect(abertasDo(ctx, 'det')).toContain('incendio:laco');
    expect(abertasDo(ctx, 'qd')).toContain('eletroduto:eletroduto_saida');
    expect(abertasDo(ctx, 'pl-foto')).toEqual([]);
    expect(abertasDo(ctx, 'pl-ilum')).toEqual(['eletrica_forca:forca', 'eletroduto:eletroduto']);
  });

  it('Eletroduto ativo reconhece a saída do quadro e a entrada da placa iluminada', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_quadro_distribuicao', 'qd', 3, 3);
    colocar(ctx, 'fam_inc_placa_saida', 'pl', 6, 3, { tecnologia: 'iluminada' });
    const t = tool('eletroduto', ctx.env);

    const q = ctx.store.project.elements['qd'] as Component;
    const lq = resolverComponente(ctx.store.project, q).ligacoes?.find((l) => l.id === 'eletroduto_saida');
    if (!lq) throw new Error('sem saída no quadro');
    const mq = ligacaoNoMundo(lq, q);
    opcoesEletroduto.dn = Math.round(mq.diametro * 1000);
    opcoesEletroduto.z = mq.posicaoMundo[2];
    t.move(P(mq.posicaoMundo[0] + 0.02, mq.posicaoMundo[1] + 0.02));
    expect(t.preview().some((i) => i.kind === 'label' && i.text.startsWith('Porta: ') && /Saída de eletrodutos/.test(i.text))).toBe(true);

    const p = ctx.store.project.elements['pl'] as Component;
    const lp = resolverComponente(ctx.store.project, p).ligacoes?.find((l) => l.id === 'eletroduto');
    if (!lp) throw new Error('sem eletroduto na placa iluminada');
    const mp = ligacaoNoMundo(lp, p);
    opcoesEletroduto.dn = Math.round(mp.diametro * 1000);
    opcoesEletroduto.z = mp.posicaoMundo[2];
    t.move(P(mp.posicaoMundo[0] + 0.02, mp.posicaoMundo[1] + 0.02));
    expect(t.preview().some((i) => i.kind === 'label' && i.text.startsWith('Porta: ') && /eletroduto/i.test(i.text))).toBe(true);
  });

  it('connectComponents grava a conexão dos pontos novos e saem das portas abertas', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_luz_plafon', 'l1', 1, 1);
    colocar(ctx, 'fam_luz_plafon', 'l2', 2, 1);
    ctx.store.exec({ type: 'connectComponents', a: 'l1', ligacaoA: 'forca', b: 'l2', ligacaoB: 'forca' });
    const l1 = ctx.store.project.elements['l1'] as Component;
    const l2 = ctx.store.project.elements['l2'] as Component;
    expect(isComponent(l1) && l1.ligacoes?.forca?.componenteId).toBe('l2');
    expect(isComponent(l2) && l2.ligacoes?.forca?.componenteId).toBe('l1');
    expect(abertasDo(ctx, 'l1')).not.toContain('eletrica_forca:forca');
    expect(abertasDo(ctx, 'l2')).not.toContain('eletrica_forca:forca');
  });
});

// Garante que clickAt/ferramenta continuam exercitando o caminho de conexão direto pelo ponto novo.
describe('ligar pelo ponto novo com o Eletroduto', () => {
  it('sai da saída do quadro com eletroduto rígido e grava a ligação no componente', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_quadro_distribuicao', 'qd', 3, 3);
    const q = ctx.store.project.elements['qd'] as Component;
    const lq = resolverComponente(ctx.store.project, q).ligacoes?.find((l) => l.id === 'eletroduto_saida');
    if (!lq) throw new Error('sem eletroduto_saida no quadro');
    const mq = ligacaoNoMundo(lq, q);
    opcoesEletroduto.dn = Math.round(mq.diametro * 1000);
    opcoesEletroduto.z = mq.posicaoMundo[2];
    const t = tool('eletroduto', ctx.env);
    clickAt(t, mq.posicaoMundo[0], mq.posicaoMundo[1]);
    clickAt(t, mq.posicaoMundo[0] + 1.5, mq.posicaoMundo[1]);
    const qDepois = ctx.store.project.elements['qd'] as Component;
    expect(qDepois.ligacoes?.eletroduto_saida).toBeTruthy();
  });
});
