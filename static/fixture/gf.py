# Minimal GF(p^k) arithmetic + Paley 2-block-circulant construction + verifier.
def factor_pp(q):
    # return (p,k) if q=p^k prime power, else None
    for p in range(2, q+1):
        if q % p == 0:
            k=0; t=q
            while t%p==0: t//=p; k+=1
            return (p,k) if t==1 else None
    return None

def poly_mod(a, r, p):
    # reduce poly a (list, low->high) mod monic r (degree k), over GF(p)
    a=a[:]; k=len(r)-1
    for i in range(len(a)-1, k-1, -1):
        c=a[i]%p
        if c:
            for j in range(k+1):
                a[i-k+j]=(a[i-k+j]-c*r[j])%p
    return [x%p for x in a[:k]] + [0]*(k-len(a[:k]))

def poly_mul(a,b,p):
    res=[0]*(len(a)+len(b)-1)
    for i,ai in enumerate(a):
        if ai:
            for j,bj in enumerate(b):
                res[i+j]=(res[i+j]+ai*bj)%p
    return res

def is_irreducible(r,p):
    # r monic deg k over GF(p); irreducible iff x^(p^k)=x mod r and gcd(x^(p^d)-x,r)=1 for d|k,d<k
    k=len(r)-1
    # compute x^(p^m) mod r by repeated Frobenius
    def xq_pow(m):  # x^(p^m) mod r as poly
        cur=[0,1]  # x
        for _ in range(m):
            # raise cur to p-th power mod r: (poly)^p = sum coeff^p x^{i p} but easier: repeated mult
            res=[1]
            base=cur[:]; e=p
            while e:
                if e&1: res=poly_mod(poly_mul(res,base,p),r,p)
                base=poly_mod(poly_mul(base,base,p),r,p); e>>=1
            cur=res
        return cur
    def gcd_poly(a,b):
        a=[x%p for x in a]; b=[x%p for x in b]
        def deg(x):
            d=len(x)-1
            while d>0 and x[d]==0: d-=1
            return d
        def lead(x): return x[deg(x)]
        while any(c%p for c in b):
            # a mod b
            a=a[:]
            while deg(a)>=deg(b) and any(c%p for c in a):
                d=deg(a)-deg(b); c=(lead(a)*pow(lead(b),p-2,p))%p
                for j in range(deg(b)+1):
                    a[d+j]=(a[d+j]-c*b[j])%p
            a,b=b,a
        return a
    xpk=xq_pow(k)
    xpk_minus_x=xpk[:]
    while len(xpk_minus_x)<2: xpk_minus_x.append(0)
    xpk_minus_x[1]=(xpk_minus_x[1]-1)%p
    if any(c%p for c in poly_mod(xpk_minus_x,r,p)): return False
    for d in range(1,k):
        if k%d==0:
            xpd=xq_pow(d); v=xpd[:]
            while len(v)<2: v.append(0)
            v[1]=(v[1]-1)%p
            g=gcd_poly(v,r)
            dg=len(g)-1
            while dg>0 and g[dg]==0: dg-=1
            if dg>=1: return False
    return True

def find_irreducible(p,k):
    if k==1: return [0,1]  # placeholder (handled separately)
    import itertools
    for coeffs in itertools.product(range(p),repeat=k):
        r=list(coeffs)+[1]  # monic
        if is_irreducible(r,p): return r
    raise RuntimeError("no irreducible found")

class GF:
    def __init__(self,q):
        pk=factor_pp(q); assert pk, f"{q} not prime power"
        self.p,self.k=pk; self.q=q
        if self.k==1:
            self.r=None
        else:
            self.r=find_irreducible(self.p,self.k)
    def _tovec(self,e):
        v=[]; 
        for _ in range(self.k): v.append(e%self.p); e//=self.p
        return v
    def _toint(self,v):
        e=0
        for c in reversed(v): e=e*self.p+(c%self.p)
        return e
    def add(self,a,b):
        if self.k==1: return (a+b)%self.q
        va,vb=self._tovec(a),self._tovec(b)
        return self._toint([(va[i]+vb[i])%self.p for i in range(self.k)])
    def sub(self,a,b):
        if self.k==1: return (a-b)%self.q
        va,vb=self._tovec(a),self._tovec(b)
        return self._toint([(va[i]-vb[i])%self.p for i in range(self.k)])
    def mul(self,a,b):
        if self.k==1: return (a*b)%self.q
        va,vb=self._tovec(a),self._tovec(b)
        prod=poly_mod(poly_mul(va,vb,self.p),self.r,self.p)
        return self._toint(prod)
    def QR(self):
        s=set()
        for x in range(1,self.q):
            s.add(self.mul(x,x))
        return s

def build_paley_2block(n):
    q=2*n-1
    F=GF(q); qr=F.QR(); allnz=set(range(1,q)); qnr=allnz-qr
    N=2*q; adj=[[0]*N for _ in range(N)]
    def setadj(a,b):
        if a!=b: adj[a][b]=adj[b][a]=1
    for i in range(q):
        for j in range(q):
            d=F.sub(i,j)
            if i!=j:
                if d in qr: setadj(i,j)
                if d in qnr: setadj(q+i,q+j)
            if d in qr: setadj(i,q+j)   # off-diagonal uses QR
    return adj,N

def ok(adj,N,n):
    for i in range(N):
        for j in range(i+1,N):
            c=sum(1 for w in range(N) if w!=i and w!=j and adj[i][w] and adj[j][w])
            if adj[i][j]:
                if c>n-2: return False
            else:
                cnn=sum(1 for w in range(N) if w!=i and w!=j and not adj[i][w] and not adj[j][w])
                if cnn>n-1: return False
    return True
