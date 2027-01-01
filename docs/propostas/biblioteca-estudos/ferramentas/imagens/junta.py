# junta.py saida a b dx dy dz (m)
import sys,array
D='/tmp/oficina/cenas/d_'
o,a,b=sys.argv[1:4]; d=[float(v) for v in sys.argv[4:7]]
ta=open(D+a+'.txt').read(); tb=open(D+b+'.txt').read(); n=len(ta.strip().split('\n'))
A=array.array('f',open(D+a+'.bin','rb').read()); B=array.array('f',open(D+b+'.bin','rb').read())
for t in range(0,len(B),19):
    B[t]+=n
    for k in range(9): B[t+1+k]+=d[k%3]
open(D+o+'.txt','w').write(ta.strip()+'\n'+tb); open(D+o+'.bin','wb').write(A.tobytes()+B.tobytes())
