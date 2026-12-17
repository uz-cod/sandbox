import struct, sys, os, zipfile

def u16(*a): return struct.pack('<'+'H'*len(a), *a)
def u32(*a): return struct.pack('<'+'I'*len(a), *a)

def string_pool(strings, utf8=False):
    offs, data = [], b''
    for s in strings:
        offs.append(len(data))
        if utf8:
            b = s.encode('utf-8'); assert len(s) < 128 and len(b) < 128
            data += bytes([len(s), len(b)]) + b + b'\0'
        else:
            data += u16(len(s)) + s.encode('utf-16-le') + b'\0\0'
    while len(data) % 4: data += b'\0'
    hdr = 28
    start = hdr + 4*len(strings)
    body = u32(*offs) + data
    return u16(0x0001, hdr) + u32(hdr + len(body), len(strings), 0, 0x100 if utf8 else 0, start, 0) + body

# ---------- AndroidManifest.xml (binary) ----------
ANDROID = 'http://schemas.android.com/apk/res/android'
RES = {'theme':0x01010000,'label':0x01010001,'icon':0x01010002,'name':0x01010003,'exported':0x01010010,
       'screenOrientation':0x0101001e,'configChanges':0x0101001f,'minSdkVersion':0x0101020c,
       'versionCode':0x0101021b,'versionName':0x0101021c,'targetSdkVersion':0x01010270,'hardwareAccelerated':0x010102d3}
STR, DEC, HEX, BOOL, REF = 0x03, 0x10, 0x11, 0x12, 0x01

def manifest(pkg, vcode, vname, label, icon_ref):
    tree = ('manifest', [(None,'package',STR,pkg),('a','versionCode',DEC,vcode),('a','versionName',STR,vname)], [
        ('uses-sdk', [('a','minSdkVersion',DEC,24),('a','targetSdkVersion',DEC,34)], []),
        ('uses-permission', [('a','name',STR,'android.permission.VIBRATE')], []),   # navigator.vibrate
        ('application', [('a','label',STR,label),('a','icon',REF,icon_ref),('a','hardwareAccelerated',BOOL,True)], [
            ('activity', [('a','name',STR,pkg+'.MainActivity'),('a','exported',BOOL,True),
                          ('a','theme',REF,0x0103000a),   # Theme.NoTitleBar.Fullscreen
                          ('a','screenOrientation',DEC,6),  # sensorLandscape
                          ('a','configChanges',HEX,0x80|0x20|0x10|0x400|0x800|0x100)], [
                ('intent-filter', [], [
                    ('action', [('a','name',STR,'android.intent.action.MAIN')], []),
                    ('category', [('a','name',STR,'android.intent.category.LAUNCHER')], [])])])])])
    # strings: attribute names with resource ids first (resource map), then the rest
    attr_names = sorted({a[1] for a in walk_attrs(tree) if a[0]}, key=lambda n: RES[n])
    strings = list(attr_names)
    def sid(s):
        if s not in strings: strings.append(s)
        return strings.index(s)
    for s in ['android', ANDROID]: sid(s)
    def node(t, ext): return u16(t, 16) + u32(16 + len(ext), 1, 0xffffffff) + ext
    body = node(0x0100, u32(sid('android'), sid(ANDROID)))
    def emit(el):
        nonlocal body
        name, attrs, kids = el
        attrs = sorted(attrs, key=lambda a: RES.get(a[1], 0) if a[0] else -1)
        ab = b''
        for ns, an, typ, val in attrs:
            nsid = sid(ANDROID) if ns else 0xffffffff
            if typ == STR: raw = data = sid(val)
            else: raw, data = 0xffffffff, (0xffffffff if val is True else 0 if val is False else val)
            ab += u32(nsid, sid(an), raw) + u16(8) + bytes([0, typ]) + u32(data)
        body += node(0x0102, u32(0xffffffff, sid(name)) + u16(20, 20, len(attrs), 0, 0, 0) + ab)
        for k in kids: emit(k)
        body += node(0x0103, u32(0xffffffff, sid(name)))
    emit(tree)
    body += node(0x0101, u32(sid('android'), sid(ANDROID)))
    sp = string_pool(strings)
    rmap = u16(0x0180, 8) + u32(8 + 4*len(attr_names)) + u32(*[RES[n] for n in attr_names])
    content = sp + rmap + body
    return u16(0x0003, 8) + u32(8 + len(content)) + content

def walk_attrs(el):
    yield from el[1]
    for k in el[2]: yield from walk_attrs(k)

# ---------- resources.arsc: one drawable, mipmap/icon -> 0x7f010000 ----------
def arsc(pkg, icon_path):
    gpool = string_pool([icon_path], utf8=True)
    tpool = string_pool(['mipmap'])
    kpool = string_pool(['icon'])
    spec = u16(0x0202, 16) + u32(16 + 4) + bytes([1, 0]) + u16(0) + u32(1) + u32(0)
    cfg = u32(64) + b'\0' * 60
    th = 20 + len(cfg)
    entry = u16(8, 0) + u32(0) + u16(8) + bytes([0, STR]) + u32(0)
    typ = u16(0x0201, th) + u32(th + 4 + len(entry)) + bytes([1, 0]) + u16(0) + u32(1, th + 4) + cfg + u32(0) + entry
    name = pkg.encode('utf-16-le').ljust(256, b'\0')
    ph = 288
    pbody = tpool + kpool + spec + typ
    package = u16(0x0200, ph) + u32(ph + len(pbody), 0x7f) + name + u32(ph, 1, ph + len(tpool), 1, 0) + pbody
    content = gpool + package
    return u16(0x0002, 12) + u32(12 + len(content), 1) + content

pkg, out, www, dex, icon, vcode, vname = sys.argv[1:8]
with zipfile.ZipFile(out, 'w') as z:
    def put(name, data, store=False):
        zi = zipfile.ZipInfo(name, (2026, 12, 8, 0, 0, 0))
        zi.compress_type = zipfile.ZIP_STORED if store else zipfile.ZIP_DEFLATED
        if store:   # 4-byte align the data (Android R+ wants resources.arsc aligned and uncompressed)
            off = z.fp.tell() + 30 + len(name.encode())
            zi.extra = b'\0' * ((4 - off % 4) % 4)
        z.writestr(zi, data)
    put('AndroidManifest.xml', manifest(pkg, int(vcode), vname, 'UZ Soccer', 0x7f010000))
    put('resources.arsc', arsc(pkg, 'res/mipmap/icon.png'), store=True)
    put('classes.dex', open(dex, 'rb').read())
    put('res/mipmap/icon.png', open(icon, 'rb').read(), store=True)
    for root, _, files in os.walk(www):
        for f in sorted(files):
            if f.endswith(('.br', '.gz')): continue
            p = os.path.join(root, f)
            put('assets/www/' + os.path.relpath(p, www).replace(os.sep, '/'), open(p, 'rb').read())
