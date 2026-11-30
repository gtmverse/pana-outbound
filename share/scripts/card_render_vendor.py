import os,re,sys,shutil
src_root, listfile, dest_root, variant = sys.argv[1:5]
files=[l.strip() for l in open(listfile) if l.strip() and not l.startswith("MISSING")]
closure=set(files)
def strip_ext(p):
    for e in (".tsx",".ts",".jsx",".js"):
        if p.endswith(e): return p[:-len(e)]
    return p
mods={strip_ext(f):f for f in files}
for f in files:
    if f.endswith("/index.tsx") or f.endswith("/index.ts"): mods[os.path.dirname(f)]=f
pat=re.compile(r'''(from\s*|import\s*\(\s*|^import\s+)(['"])@/([^'"]+)\2''',re.M)
for f in files:
    s=open(os.path.join(src_root,f)).read()
    def sub(m):
        spec=m.group(3)
        key=strip_ext(spec)
        if key in mods or spec in closure:
            return f'{m.group(1)}{m.group(2)}@/card-render/{variant}/{spec}{m.group(2)}'
        raise SystemExit(f"unvendored import @/{spec} in {f}")
    s=pat.sub(sub,s)
    out=os.path.join(dest_root,f)
    os.makedirs(os.path.dirname(out),exist_ok=True)
    header=f"// Vendored from {os.path.basename(src_root.rstrip('/'))}/{f} by scripts/sync-card-render.sh — do not edit here.\n"
    if f.endswith(".json"): pass  # JSON has no comment syntax; a header breaks the import
    elif s.startswith('"use client"') or s.startswith("'use client'"):
        first,rest=s.split("\n",1); s=first+"\n"+header+rest
    else: s=header+s
    open(out,"w").write(s)
print(variant, len(files), "files")
