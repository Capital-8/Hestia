//! Rede de segurança: se sobrou alguma aresta sem par (lascas na casa da tolerância), o contorno do vão é seguido e
//! fechado com triângulos.


use super::base::{Mapa, chave_dir, cross, dot, norma, sub, unitario, Pontos, V3};
use super::limpeza::Tri;

/// Acima disto o contorno não é uma lasca: fica como está.
const MAIOR_CONTORNO: usize = 64;

/// Fecha um contorno recortando orelhas, sempre a de melhor forma.
fn fechar(tris: &mut Vec<Tri>, laco: &[usize], normais: &[V3], pontos: &Pontos) {
    let mut giro = [0.0; 3];
    for i in 0..laco.len() {
        let c = cross(pontos.p[laco[i]], pontos.p[laco[(i + 1) % laco.len()]]);
        giro = [giro[0] + c[0], giro[1] + c[1], giro[2] + c[2]];
    }
    let mut resto: Vec<usize> = (0..laco.len()).collect();
    while resto.len() >= 3 {
        let tam = resto.len();
        let mut melhor = 0;
        let mut nota = f64::NEG_INFINITY;
        for i in 0..tam {
            let a = pontos.p[laco[resto[(i + tam - 1) % tam]]];
            let b = pontos.p[laco[resto[i]]];
            let c = pontos.p[laco[resto[(i + 1) % tam]]];
            let n = cross(sub(b, a), sub(c, a));
            let m = dot(sub(b, a), sub(b, a)) + dot(sub(c, b), sub(c, b)) + dot(sub(a, c), sub(a, c));
            let q = if m > 0.0 { (if dot(n, giro) >= 0.0 { norma(n) } else { -norma(n) }) / m } else { 0.0 };
            if q > nota {
                nota = q;
                melhor = i;
            }
        }
        let (i, j, k) = (resto[(melhor + tam - 1) % tam], resto[melhor], resto[(melhor + 1) % tam]);
        let v = [laco[i], laco[j], laco[k]];
        let a = pontos.p[v[0]];
        let n = unitario(cross(sub(pontos.p[v[1]], a), sub(pontos.p[v[2]], a)), normais[j]);
        tris.push(Tri { v, n, cn: [normais[i], normais[j], normais[k]], vivo: true });
        resto.remove(melhor);
    }
}

pub fn tampar(tris: &mut Vec<Tri>, pontos: &Pontos) {
    let mut saldo: Mapa<u64, u32> = Mapa::default();
    for t in tris.iter().filter(|t| t.vivo) {
        for k in 0..3 {
            let (a, b) = (t.v[k], t.v[(k + 1) % 3]);
            match saldo.get_mut(&chave_dir(b, a)) {
                Some(volta) if *volta > 0 => *volta -= 1,
                _ => *saldo.entry(chave_dir(a, b)).or_default() += 1,
            }
        }
    }
    // Para cada ponto do contorno: (próximo, triângulo que tem a aresta no sentido oposto e empresta a normal).
    let mut saidas: Mapa<usize, Vec<(usize, usize)>> = Mapa::default();
    let mut inicios = Vec::new();
    for (i, t) in tris.iter().enumerate() {
        if !t.vivo {
            continue;
        }
        for k in 0..3 {
            let (a, b) = (t.v[k], t.v[(k + 1) % 3]);
            let Some(n) = saldo.get_mut(&chave_dir(a, b)) else { continue };
            if *n == 0 {
                continue;
            }
            *n -= 1;
            saidas.entry(b).or_default().push((a, i));
            inicios.push(b);
        }
    }
    for inicio in inicios {
        // Caminha pelo contorno; cada volta fechada vira uma tampa.
        let mut caminho = vec![inicio];
        let mut normais: Vec<V3> = Vec::new();
        let mut atual = inicio;
        while let Some((para, dono)) = saidas.get_mut(&atual).and_then(Vec::pop) {
            let t = &tris[dono];
            normais.push(t.cn[t.v.iter().position(|&w| w == atual).unwrap_or(0)]);
            if let Some(ja) = caminho.iter().position(|&w| w == para) {
                let mut laco = vec![para];
                laco.extend(caminho.split_off(ja + 1));
                let nl = normais.split_off(ja);
                if laco.len() >= 3 && laco.len() <= MAIOR_CONTORNO {
                    fechar(tris, &laco, &nl, pontos);
                }
            } else {
                caminho.push(para);
            }
            atual = para;
        }
    }
}
