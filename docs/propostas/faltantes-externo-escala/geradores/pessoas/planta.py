# contornos de planta em frações da altura: ombros (elipse girada), cabeça (círculo) e a parte dos pés que aparece fora dos ombros
import pickle,numpy as np
info=pickle.load(open('/tmp/info.pkl','rb')); 
def casco(p):
    p=sorted(map(tuple,p)); 
    def m(ps):
        h=[]
        for q in ps:
            while len(h)>1 and (h[-1][0]-h[-2][0])*(q[1]-h[-2][1])-(h[-1][1]-h[-2][1])*(q[0]-h[-2][0])<=0: h.pop()
            h.append(q)
        return h
    a=m(p);b=m(p[::-1]); return np.array(a[:-1]+b[:-1])
for (n,pose),(t,J,lo,H) in info.items():
    B=J['blusa'][0]; top=B[:,2].max(); S=B[(B[:,2]>top-.115*H)]; h=casco(S[:,:2]); c=(h.min(0)+h.max(0))/2
    D=h-h.mean(0); cov=np.linalg.svd(S[:,:2]-S[:,:2].mean(0),full_matrices=False)[2][0]; ang=np.degrees(np.arctan2(cov[1],cov[0])); ang=(ang+90)%180-90
    R=np.array([[np.cos(np.radians(ang)),np.sin(np.radians(ang))],[-np.sin(np.radians(ang)),np.cos(np.radians(ang))]]); q=h@R.T; r=(q.max(0)-q.min(0))/2; cc=((q.max(0)+q.min(0))/2)@R
    C=J['cabelo'][0]; C=np.vstack([C,J['cabeca'][0][J['cabeca'][0][:,2]>C[:,2].min()]]) if n!='Mulher' else C; hc=(C[:,:2].max(0)+C[:,:2].min(0))/2; rc=(C[:,:2].max(0)-C[:,:2].min(0)).mean()/2
    F=J['sola'][0]; meio=len(F)//2; pes=[]; X=F[:,0].mean(); Lg=J['calca' if 'calca' in J else 'pernas'][0]; Lg=np.vstack([Lg]+([J['pernas'][0]] if 'pernas' in J else [])); cx_=(F[:meio,0].mean()+F[meio:,0].mean())/2
    Lg=Lg[Lg[:,2]<(.50 if pose=='ANDANDO' else .06)*H]; A=J['bracos'][0]; mb=len(A)//2
    for f in(np.vstack([F[:meio],Lg[Lg[:,0]>cx_]]),np.vstack([F[meio:],Lg[Lg[:,0]<=cx_]]),A[:mb],A[mb:]):
        k=casco(f[:,:2])
        # reamostra
        k2=np.vstack([k,k[:1]]); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(k2,axis=0),axis=1))]; s=np.linspace(0,l[-1],241); z=np.c_[np.interp(s,l,k2[:,0]),np.interp(s,l,k2[:,1])][:-1]
        e=(((z-cc)@R.T)/r); fora=(e**2).sum(1)>1
        if fora.all(): w=z[::10]; w=np.vstack([w,w[:1]]); pes.append(w); continue
        i0=[i for i in range(240) if fora[i] and not fora[i-1]]
        for i in i0:
            g=[]; j=i
            while fora[j%240] and len(g)<240: g.append(z[j%240]); j+=1
            if len(g)>14 and np.hypot(*np.ptp(np.array(g),axis=0))>.045*H and not (lambda g: (((((g-cc)@R.T)/r)**2).sum(1)).max()<1.18)(np.array(g)):
                g=np.array(g); pes.append(g[np.linspace(0,len(g)-1,max(3,len(g)//9)).round().astype(int)])
    fx=lambda p:'['+', '.join(f'{x:.4f}' for x in p)+']'
    rel=lambda p:(np.asarray(p)-lo[:2])/H
    print(f"  {n.upper()}_{pose}: ombros {fx([*rel(cc),*(r/H)])} giro {ang:.1f} cabeca {fx([*rel(hc),rc/H])}")
    for w in pes: print('     pe',', '.join(fx(rel(x)) for x in w))
