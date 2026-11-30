import os,re,sys
root=sys.argv[1]; start=sys.argv[2]
exts=[".tsx",".ts",".jsx",".js","/index.tsx","/index.ts","/index.js"]
def resolve(frm,spec):
    if spec.startswith("@/"): base=os.path.join(root,spec[2:])
    elif spec.startswith("."): base=os.path.normpath(os.path.join(os.path.dirname(frm),spec))
    else: return None
    if os.path.isfile(base): return base
    for e in exts:
        if os.path.isfile(base+e): return base+e
    return "MISSING:"+base
seen=set(); stack=[os.path.join(root,start)]
while stack:
    f=stack.pop()
    if f in seen: continue
    seen.add(f)
    if f.startswith("MISSING"): continue
    src=open(f).read()
    for m in re.finditer(r'''(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^import\s+['"]([^'"]+)['"]''',src,re.M):
        spec=m.group(1) or m.group(2) or m.group(3)
        r=resolve(f,spec)
        if r and r not in seen: stack.append(r)
for f in sorted(seen): print(os.path.relpath(f,root) if not f.startswith("MISSING") else f)
