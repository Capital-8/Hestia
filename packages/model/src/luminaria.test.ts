import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { exportarFamilias, importarFamilias } from './familia/arquivo.ts';
import { familiaDaBiblioteca, ILUMINACAO } from './familia/biblioteca/index.ts';
import type { Project } from './types.ts';
import { deslocamentoAteOTetoMm, peDireitoDoNivel, zInicialNoNivel } from './luminaria.ts';

/*
 * Altura de inserção da luminária de teto (ficha W57). Todos os números são literais calculados à mão a partir da
 * geometria das famílias (`packages/model/src/familia/biblioteca/iluminacao.ts`): origem da família no fundo/pé da peça e
 * `A` = altura total (pendente/lustre) ou altura da peça (plafon/painel/fita); embutida usa a espessura do aro.
 */

const pendente = familiaDaBiblioteca('fam_luz_pendente')!;
const plafon = familiaDaBiblioteca('fam_luz_plafon')!;
const spot = familiaDaBiblioteca('fam_luz_spot_embutir')!;
const lustre = familiaDaBiblioteca('fam_luz_lustre')!;
const painel = familiaDaBiblioteca('fam_luz_painel_led')!;
const fita = familiaDaBiblioteca('fam_luz_fita_led')!;
const arandela = familiaDaBiblioteca('fam_luz_arandela')!;
const piso = familiaDaBiblioteca('fam_luz_piso')!;

const projeto = (): Project => createEmptyProject('t');

describe('pé-direito do nível', () => {
  it('usa a elevação do nível imediatamente acima (3,0 m no projeto vazio)', () => {
    const p = projeto();
    expect(peDireitoDoNivel(p, 'lv_0')).toBe(3);
    // lv_1 não tem nível acima: cai na altura padrão do projeto (wallHeight = 2,8).
    expect(peDireitoDoNivel(p, 'lv_1')).toBe(2.8);
  });

  it('pega o vizinho de cima, não o nível mais alto', () => {
    const p = projeto();
    p.levels.push({ ...p.levels[0]!, id: 'lv_meio', elevation: 2.5 });
    expect(peDireitoDoNivel(p, 'lv_0')).toBe(2.5);
    expect(peDireitoDoNivel(p, 'lv_meio')).toBe(0.5);
  });

  it('nível inexistente usa a altura padrão', () => {
    expect(peDireitoDoNivel(projeto(), 'lv_sumiu')).toBe(2.8);
  });
});

describe('deslocamento até o teto por família', () => {
  it('pendurada/sobreposta encosta o topo da peça no forro; embutida fica a espessura do aro', () => {
    expect(deslocamentoAteOTetoMm(pendente, { A: 1500 })).toBe(1500);
    expect(deslocamentoAteOTetoMm(pendente, { A: 600 })).toBe(600);
    expect(deslocamentoAteOTetoMm(plafon, { A: 80 })).toBe(80);
    expect(deslocamentoAteOTetoMm(painel, { A: 30 })).toBe(30);
    expect(deslocamentoAteOTetoMm(fita, { A: 5 })).toBe(5);
    expect(deslocamentoAteOTetoMm(lustre, { A: 500 })).toBe(500);
    // Spot de embutir: o corpo de 85 mm sobe para dentro do forro; só o aro de 5 mm fica abaixo.
    expect(deslocamentoAteOTetoMm(spot, { A: 85 })).toBe(5);
  });

  it('piso e arandela não têm montagem no teto', () => {
    expect(deslocamentoAteOTetoMm(piso, { A: 1780 })).toBeNull();
    expect(deslocamentoAteOTetoMm(arandela, { A: 200 })).toBeNull();
  });

  it('sem o ambiente resolvido (A ausente) não há deslocamento', () => {
    expect(deslocamentoAteOTetoMm(pendente)).toBeNull();
  });

  it('as famílias de teto do catálogo são exatamente as seis com montagemTeto', () => {
    const modos = ILUMINACAO.map((f) => [f.id, f.montagemTeto?.modo ?? null] as const);
    expect(modos).toEqual([
      ['fam_luz_spot_embutir', 'embutida'],
      ['fam_luz_plafon', 'sobreposta'],
      ['fam_luz_pendente', 'pendurada'],
      ['fam_luz_arandela', null],
      ['fam_luz_piso', null],
      ['fam_luz_painel_led', 'sobreposta'],
      ['fam_luz_fita_led', 'sobreposta'],
      ['fam_luz_lustre', 'pendurada'],
    ]);
    expect(spot.montagemTeto?.espessuraMm).toBe(5);
  });

  it('montagemTeto sobrevive ao arquivo de famílias', () => {
    const r = importarFamilias(exportarFamilias([pendente, arandela]));
    expect(r.ignoradas).toEqual([]);
    expect(r.familias.map((f) => f.montagemTeto ?? null)).toEqual([{ modo: 'pendurada' }, null]);
  });
});

describe('z inicial da instância no nível', () => {
  it('pendente de 1500 mm num nível de 3,0 m nasce a 1,5 m', () => {
    expect(zInicialNoNivel(projeto(), pendente, 'lv_0', { A: 1500 })).toBe(1.5);
  });

  it('pendente de 2000 mm no mesmo nível fica a 1,0 m', () => {
    expect(zInicialNoNivel(projeto(), pendente, 'lv_0', { A: 2000 })).toBe(1);
  });

  it('plafon de 80 mm fica a 2,92 m; painel de 30 mm a 2,97 m; fita de 5 mm a 2,995 m', () => {
    expect(zInicialNoNivel(projeto(), plafon, 'lv_0', { A: 80 })).toBe(2.92);
    expect(zInicialNoNivel(projeto(), painel, 'lv_0', { A: 30 })).toBe(2.97);
    expect(zInicialNoNivel(projeto(), fita, 'lv_0', { A: 5 })).toBe(2.995);
  });

  it('spot de embutir desce só a espessura do aro: 3,0 − 0,005 = 2,995 m', () => {
    expect(zInicialNoNivel(projeto(), spot, 'lv_0', { A: 85 })).toBe(2.995);
  });

  it('lustre de 500 mm nasce a 2,5 m', () => {
    expect(zInicialNoNivel(projeto(), lustre, 'lv_0', { A: 500 })).toBe(2.5);
  });

  it('nível de cima sem nível acima usa o pé-direito padrão: 2,8 − 1,5 = 1,3 m', () => {
    expect(zInicialNoNivel(projeto(), pendente, 'lv_1', { A: 1500 })).toBe(1.3);
  });

  it('peça mais alta que o pé-direito fica apoiada no piso, nunca abaixo dele', () => {
    const p = projeto();
    p.levels = [p.levels[0]!, { ...p.levels[1]!, elevation: 1 }];
    expect(zInicialNoNivel(p, pendente, 'lv_0', { A: 1500 })).toBe(0);
  });

  it('piso e arandela continuam em z = 0 (null = não mexe)', () => {
    expect(zInicialNoNivel(projeto(), piso, 'lv_0', { A: 1780 })).toBeNull();
    expect(zInicialNoNivel(projeto(), arandela, 'lv_0', { A: 200 })).toBeNull();
  });

  it('arredonda a 1 µm para o resultado ser determinístico', () => {
    expect(zInicialNoNivel(projeto(), pendente, 'lv_0', { A: 1500.5 })).toBe(1.4995);
  });
});
