# vira a cena de cabeça para baixo (z -> -z, com y -> -y para não espelhar): mostra a peça por baixo
import sys,numpy as np,shutil
D='/tmp/oficina/cenas/d_'
for n in sys.argv[1:]:
    a=np.fromfile(D+n+'.bin',dtype=np.float32).reshape(-1,19).copy()
    for o in (1,10):
        for k in range(3): a[:,o+k*3+1]*=-1; a[:,o+k*3+2]*=-1
    zm=a[:,[3,6,9]].min()
    for k in range(3): a[:,3+k*3]-=zm
    a.tofile(D+n+'_v.bin'); shutil.copy(D+n+'.txt',D+n+'_v.txt'); v=a[:,1:10].reshape(-1,3); print(n,v.min(0),v.max(0))
