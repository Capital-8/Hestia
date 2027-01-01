import { describe, expect, it } from 'vitest';
import { FAMILIA_ARMARIO } from '../exemplos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_BASE, EXTERNO_ESCALA, FAMILIAS_NOVAS, ILUMINACAO } from './index.ts';

/*
 * Conectores da biblioteca base (ficha CONECT-biblioteca): todas as famílias ganham os pontos de encaixe laterais e, com
 * exceção da gaveta (módulo de apoio sem fundo), também o conector de fundo voltado para a parede.
 */

/** Etiqueta esperada de cada família, conforme a tabela da ficha. */
const ETIQUETAS: Record<string, string> = {
  fam_armario_baixo: 'base',
  fam_base_gavetas: 'base',
  fam_base_pia: 'base',
  fam_base_cooktop: 'base',
  fam_canto_l: 'base',
  fam_armario_lavanderia: 'base',
  fam_gabinete_banheiro: 'base',
  fam_aereo: 'aereo',
  fam_aereo_basculante: 'aereo',
  fam_torre_forno: 'torre',
  fam_paneleiro: 'torre',
  fam_guarda_roupa_modulo: 'torre',
  fam_guarda_roupa_conjunto: 'torre',
  fam_estante: 'torre',
  fam_comoda: 'movel',
  fam_criado_mudo: 'movel',
  fam_cama_bau: 'movel',
  fam_rack: 'movel',
  fam_mesa_gaveteiro: 'movel',
  fam_escrivaninha: 'movel',
  fam_mesa: 'movel',
  fam_banco: 'movel',
  fam_painel_tv: 'painel',
  fam_painel_ripado: 'painel',
  fam_prateleira: 'painel',
  fam_modulo_branco: 'modulo',
  fam_bloco_livre: 'modulo',
  fam_gaveta: 'peca',
  fam_ilha_gourmet: 'base',
  fam_cristaleira_vidro: 'torre',
  fam_balcao_cava: 'base',
  fam_aereo_vidro: 'aereo',
  fam_roupeiro_correr: 'torre',
  fam_painel_ripado_rack: 'painel',
  fam_bancada_cuba: 'base',
  // Famílias de exemplo por disciplina (ficha 3.4b): etiquetas próprias, sem papel de marcenaria.
  fam_vaso_sanitario: 'louca',
  fam_lavatorio: 'louca',
  fam_ralo: 'louca',
  fam_tomada: 'equipamento',
  fam_interruptor: 'equipamento',
  fam_luminaria_teto: 'equipamento',
  fam_quadro_distribuicao: 'equipamento',
  fam_difusor_teto: 'equipamento',
  // Acessórios de banheiro.
  fam_espelheira: 'aereo',
  fam_papeleira: 'louca',
  // Banheiro, cozinha e lavanderia: acessórios de parede e peças soltas.
  fam_barra_apoio: 'louca',
  fam_barra_apoio_l: 'louca',
  fam_barra_apoio_lateral: 'louca',
  fam_barra_apoio_lavatorio: 'louca',
  fam_cabide_banheiro: 'louca',
  fam_cabideiro_ganchos: 'louca',
  fam_saboneteira: 'louca',
  fam_dispenser_sabonete: 'louca',
  fam_filtro_barro: 'movel',
  fam_tanquinho: 'movel',
  fam_varal_teto: 'movel',
  fam_varal_sanfonado: 'louca',
  fam_varal_chao: 'movel',
  fam_cadeira_escritorio: 'movel',
  fam_berco: 'movel',
  fam_penteadeira: 'movel',
  fam_tapete: 'tapete',
  fam_quadro: 'quadro',
  fam_rede: 'movel',
  fam_persiana_rolo: 'movel',
};

/** As famílias novas (ficha "famílias novas") têm teste próprio mais abaixo; a tabela acima cobre as anteriores.
 * Iluminação (fichas de iluminação) tem teste próprio e não são módulos de encaixe: ficam fora da tabela. */
const IDS_FORA_DA_TABELA = new Set([...FAMILIAS_NOVAS, ...ILUMINACAO, ...EXTERNO_ESCALA].map((f) => f.id));
const FAMILIAS = [FAMILIA_ARMARIO, ...BIBLIOTECA_BASE.filter((f) => f.id !== FAMILIA_ARMARIO.id && !IDS_FORA_DA_TABELA.has(f.id))];

describe('conectores da biblioteca', () => {
  it('cobre exatamente as famílias da tabela', () => {
    expect(FAMILIAS.map((f) => f.id).sort()).toEqual(Object.keys(ETIQUETAS).sort());
  });

  it('cada família tem os conectores na ordem e com as etiquetas da tabela', () => {
    for (const familia of FAMILIAS) {
      const etiqueta = ETIQUETAS[familia.id]!;
      const ids = familia.id === 'fam_gaveta' ? ['cesq', 'cdir'] : ['cesq', 'cdir', 'cfundo'];
      expect(familia.conectores, familia.id).toHaveLength(ids.length);
      expect(familia.conectores!.map((c) => c.id), familia.id).toEqual(ids);
      expect(new Set(familia.conectores!.map((c) => c.id)).size, familia.id).toBe(ids.length);
      for (const conector of familia.conectores!) {
        expect(conector.etiqueta, `${familia.id}:${conector.id}`).toBe(etiqueta);
      }
    }
  });

  it('laterais aceitam a própria etiqueta e painel; o fundo aceita parede', () => {
    for (const familia of FAMILIAS) {
      const etiqueta = ETIQUETAS[familia.id]!;
      const porId = new Map(familia.conectores!.map((c) => [c.id, c]));
      expect(porId.get('cesq')!.lado).toBe('esquerda');
      expect(porId.get('cdir')!.lado).toBe('direita');
      expect(porId.get('cesq')!.aceita).toEqual([etiqueta, 'painel']);
      expect(porId.get('cdir')!.aceita).toEqual([etiqueta, 'painel']);
      if (familia.id !== 'fam_gaveta') {
        expect(porId.get('cfundo')!.lado).toBe('fundo');
        expect(porId.get('cfundo')!.aceita).toEqual(['parede']);
      }
    }
  });

  it('validarFamilia continua sem erros', () => {
    for (const familia of FAMILIAS) {
      const erros = validarFamilia(familia).filter((p) => p.nivel === 'erro');
      expect(erros, familia.id).toEqual([]);
    }
  });

  it('as famílias novas têm cesq, cdir e cfundo com a mesma etiqueta nos três conectores', () => {
    for (const familia of FAMILIAS_NOVAS) {
      expect(familia.conectores!.map((c) => c.id), familia.id).toEqual(['cesq', 'cdir', 'cfundo']);
      const etiqueta = familia.conectores![0]!.etiqueta;
      for (const c of familia.conectores!) expect(c.etiqueta, `${familia.id}:${c.id}`).toBe(etiqueta);
      expect(familia.conectores![0]!.aceita, familia.id).toEqual([etiqueta, 'painel']);
      expect(familia.conectores![2]!.aceita, familia.id).toEqual(['parede']);
    }
  });
});
