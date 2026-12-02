# Begriffe, die auf zwei Bilder zeigen: beim Synonym-Eintrag entfernen, wenn der andere es als Hauptnamen hat,
# sonst beim später definierten Eintrag entfernen (das ältere, allgemeinere Bild behält den Begriff).
import glob, unicodedata, re
def norm(s):
    s=unicodedata.normalize('NFD',s.lower()); s=''.join(c for c in s if unicodedata.category(c)!='Mn').replace('ß','ss')
    return re.sub(r'[^a-z0-9]+',' ',s).strip()
files=sorted(glob.glob('data/ingredients/*.txt'))
data={f:open(f).read().split('\n') for f in files}
items=[]
for f in files:
    for i,l in enumerate(data[f]):
        p=l.split('|')
        if len(p)==5 and not l.startswith(('#','@')): items.append([f,i,p])
mains={norm(p[1]):p[0] for _,_,p in items}
owner={}
removed=0
for f,i,p in items:
    syn=[s for s in p[4].split(';') if s]; keep=[]
    for s in syn:
        k=norm(s)
        if k in mains and mains[k]!=p[0]: removed+=1; continue
        if k in owner and owner[k]!=p[0]: removed+=1; continue
        owner.setdefault(k,p[0]); keep.append(s)
    owner.setdefault(norm(p[1]),p[0])
    p[4]=';'.join(keep); data[f][i]='|'.join(p)
for f in files: open(f,'w').write('\n'.join(data[f]))
print('entfernt',removed)
