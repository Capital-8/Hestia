# Resolve os conflitos esperados ao juntar duas frentes da biblioteca: soma contagens e mantém as linhas dos dois lados. Rodar na raiz, com a junção aberta.
import re,subprocess,sys
U=subprocess.run(['git','diff','--name-only','--diff-filter=U'],capture_output=True,text=True).stdout.split()
RX=re.compile(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
def base(f): return subprocess.run(['git','show','72808fccd:'+f],capture_output=True,text=True).stdout
for f in U:
    s=open(f).read(); b=base(f); sobra=[]
    def r(m):
        a,c=m[1],m[2]
        if f.endswith('.snap'): return a.rstrip('\n')+'\n\n'+c.rstrip('\n')+'\n'
        if f.endswith('.json') or 'conectores' in f:
            if re.search(r'toBe|length',a+c): sobra.append(m[0]); return m[0]
            return a+''.join(l+'\n' for l in c.splitlines() if l not in a.splitlines())
        if f.endswith('index.ts'):
            if 'readonly Familia[] = [' not in a+c: return a+''.join(l+'\n' for l in c.splitlines() if l not in a.splitlines())
            la=a.splitlines(); lc=c.splitlines(); assert len(la)==len(lc),(a,c); out=[]
            for x,y in zip(la,lc):
                ia=re.search(r'\[(.*)\]',x[x.index('='):])[1].split(', '); ic=re.search(r'\[(.*)\]',y[y.index('='):])[1].split(', ')
                out.append(x.replace(', '.join(ia),', '.join(ia+[t for t in ic if t not in ia])))
            return '\n'.join(out)+'\n'
        # contagens: soma as diferenças em relação à base
        va=dict(re.findall(r'(\S.*?\.toBe)\((\d+)\)',a)); vc=dict(re.findall(r'(\S.*?\.toBe)\((\d+)\)',c)); vb=dict(re.findall(r'(\S.*?\.toBe)\((\d+)\)',b))
        if not(va and set(va)==set(vc) and set(va)<=set(vb)): sobra.append(m[0]); return m[0]
        com=[l for l in c.splitlines() if l.strip().startswith('//') and l not in a]
        for k in va:
            n=int(va[k])+int(vc[k])-int(vb[k]); a=a.replace(f'{k}({va[k]})',f'{k}({n})'); print(f.split('/')[-1],k,vb[k],va[k],vc[k],'->',n)
        return '\n'.join(com)+('\n' if com else '')+a
    n=RX.sub(r,s); open(f,'w').write(n)
    for x in sobra: print('MANUAL',f,x)
