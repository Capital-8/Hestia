//! Cobertura da elevação com porta, janela ou vão livre numa célula, sob topo mais baixo, inclinado, em V e em degrau (critérios de
//! `cortina_cobertura_testes`, contando o vão da esquadria como peça). Nenhuma caixa da folha ou do batente fica fora do vão.

use crate::cortina_cobertura_testes::{medir, Sorte};
use crate::cortina_pecas::testes::*;
use crate::cortina_pecas::{resolver, Geom};
use crate::cortina_porta::caixas;
use crate::cortina_tipos::*;
use crate::secoes_a3::TipoAbertura;
use crate::secoes_cortina::{CelulaAberturaLinha, PerfilTopoLinha};

const TOL: f64 = 1e-6;

fn tipo(largura: f64, altura: f64, janela: bool, folhas: u8) -> TipoAbertura {
    TipoAbertura {
        largura,
        altura,
        peitoril: if janela { 0.9 } else { 0.0 },
        folga_w: 0.0,
        folga_h: 0.0,
        folhas,
        plano: 0,
        janela,
        fechamento: 0,
        tem_alizar: false,
        estilo_batente: 0,
        modo_prof: 0,
        prof_pedida: 0.0,
        larg_batente: 0.05,
        esp_folha: 0.04,
    }
}

/// Um caso: a cortina, a esquadria numa célula e o topo de uma das quatro formas.
fn caso(semente: u64) -> (crate::cena::Cena, String) {
    let mut r = Sorte(semente.wrapping_mul(2_654_435_761).wrapping_add(17));
    let l = [2.0, 4.0, 6.0][r.ate(3) as usize];
    let h = [3.0, 4.0][r.ate(2) as usize];
    let nu = 1 + r.ate(if l > 2.0 { 4 } else { 2 }) as u32;
    let nv = 1 + r.ate(3) as u32;
    let mut e = Espec::novo(EixoEfetivo::numero(nu), EixoEfetivo::numero(nv));
    if r.ate(3) == 0 {
        e.prioridade = PRIORIDADE_HORIZONTAL;
    }
    let cota = |r: &mut Sorte| 0.5 + 0.05 * r.ate((20.0 * h) as u64 - 9) as f64;
    let meio = 0.25 * (1 + r.ate((l / 0.25) as u64 - 1)) as f64;
    let forma = r.ate(4);
    let pts: Vec<(f64, f64)> = match forma {
        0 => {
            let z = cota(&mut r);
            vec![(0.0, z), (l, z)]
        }
        1 => vec![(0.0, cota(&mut r)), (l, cota(&mut r))],
        2 => {
            let fundo = if r.ate(4) == 0 { 0.02 } else { cota(&mut r).min(1.5) };
            vec![(0.0, h), (meio, fundo), (l, h)]
        }
        _ => {
            let (a, b) = (cota(&mut r), cota(&mut r));
            vec![(0.0, a), (meio, a), (meio, b), (l, b)]
        }
    };
    let mut c = cena_simples(&e, l, h);
    for (k, &(t, z)) in pts.iter().enumerate() {
        c.cortina.perfis_topo.insert((k + 1) as u32, PerfilTopoLinha { cortina: 1, ordem: k as u32, t, h: z });
    }
    let tipos = [tipo(0.8, 2.1, false, 1), tipo(1.0, 1.0, true, 1), tipo(0.9, 2.1, false, 0), tipo(5.0, 5.0, false, 2)];
    let qual = r.ate(4) as usize;
    c.a3.tipos.insert(1, tipos[qual]);
    let (i, j) = (r.ate(u64::from(nu)) as u32, if r.ate(3) == 0 { r.ate(u64::from(nv)) as u32 } else { 0 });
    let grade = r.ate(3) == 0;
    let alinhamento = r.ate(4) as u8;
    let soleira = [f64::NAN, 0.0, 0.9][r.ate(3) as usize];
    let (s, z) = ((f64::from(i) + 0.5) / f64::from(nu), (f64::from(j) + 0.5) / f64::from(nv));
    c.cortina.aberturas_celula.insert(1, CelulaAberturaLinha { cortina: 1, i, j, s, z, nu, nv, tipo: 1, flip_mao: false, flip_sentido: false, grade, alinhamento, soleira });
    let texto = format!("forma={forma} l={l} h={h} nu={nu} nv={nv} prio={} tipo={qual} cel=({i},{j}) grade={grade} al={alinhamento} sol={soleira} topo={pts:?}", e.prioridade);
    (c, texto)
}

/// Caixas fora do vão ou sobrepostas entre si no plano `(s, z)`.
fn caixas_soltas(g: &Geom) -> usize {
    let mut n = 0;
    for e in &g.esquadrias {
        let cs = caixas(e, g.d);
        for (k, a) in cs.iter().enumerate() {
            let fora = a.t0 < e.s0 - TOL || a.t1 > e.s1 + TOL || a.z0 < e.z0 - TOL || a.z1 > e.z1 + TOL;
            let cruza = cs[k + 1..].iter().any(|b| a.t1.min(b.t1) - a.t0.max(b.t0) > TOL && a.z1.min(b.z1) - a.z0.max(b.z0) > TOL);
            n += usize::from(fora || cruza);
        }
    }
    n
}

#[test]
fn esquadria_sob_topo_variavel_cobre_a_area_uma_so_vez() {
    let (mut ruins, mut com_vao) = (Vec::new(), 0);
    let mut conta = [0; 5];
    for s in 0..4000 {
        let (c, texto) = caso(s);
        let g = resolver(&c, 0).expect("resolver").remove(0).g.expect("geom");
        com_vao += usize::from(g.esquadrias.iter().any(|e| e.tem_vao()));
        let m = medir(&g);
        let soltas = caixas_soltas(&g);
        let defeitos = [m.sobreposta > TOL, m.falta > TOL, m.fora > TOL, m.nao_simples > 0, soltas > 0];
        for (n, d) in conta.iter_mut().zip(defeitos) {
            *n += usize::from(d);
        }
        if defeitos.contains(&true) {
            ruins.push(format!("semente {s}: {m:?} soltas={soltas} {texto}"));
        }
    }
    assert!(com_vao > 1500, "poucos casos com vão: {com_vao}");
    ruins.sort_by_key(|t| t.len());
    assert!(ruins.is_empty(), "[sobreposta, falta, fora, nao_simples, soltas] = {conta:?}, com vão {com_vao}; {} casos:\n{}", ruins.len(), ruins.iter().take(8).cloned().collect::<Vec<_>>().join("\n"));
}
