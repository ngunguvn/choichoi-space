# Dựng index.html từ chữ và lớp lấy ra từ file PSD.
# Cách chạy: python3 gen.py <thư mục ra> [/api]
#   không có /api: bản chạy thử, lượt đăng ký lưu trong trình duyệt
#   có /api: bản thật trên choichoi.space, lượt đăng ký lưu trên Cloudflare (worker/index.js)
import json, html, re, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/site'
API = sys.argv[2] if len(sys.argv) > 2 else ''
assert API in ('', '/api'), API
T = json.load(open(os.path.join(HERE, 'texts.json')))
M = json.load(open(os.path.join(HERE, 'meta.json')))
B = {k: v['bbox'] for k, v in M.items()}
B['logo2c'] = B['logo2']  # cả hai logo cùng màu nút #f4614a (Ngu 19/12)
# Ngu 19/12: tách hình bảng màu khỏi chữ "no-phone gatherings", sửa đoạn dẫn
_p = B['palette']; B['palette'] = [_p[0]-28, _p[1]+27, _p[2]-28, _p[3]+27]
for _t in T:
    if _t['name'].startswith('cất điện thoại'):
        _t['x'] += 21; _t['y'] -= 48
        _t['runs'] = [dict(_t['runs'][0], t='điều phối bởi\rhoạ sĩ Bút Chì', s=_t['runs'][0]['s'] * .85)]  # Ngu 22/12: chỉ giữ hai dòng này
        _t['w'] = 1000; _t['x'] = 2040 - 500; _t['y'] = 8500; _t['j'] = 2  # canh giữa dưới tựa (đã bỏ hình bảng màu)
    if _t['name'].startswith('Ở ngoại ô'):
        _r = _t['runs'][1]
        assert '\r\rSố chỗ ngồi' in _r['t']
        _t['runs'][1] = dict(_r, t=_r['t'].replace('\r\rSố chỗ ngồi', '\r\rThời gian: Từ 18:00 - 22:00\rNgày: 1/1/2027\r\rSố chỗ ngồi'))
        # Ngu 20/12 00:17: câu "không thu phí" mới, đặt lên trên câu "Phim dài 196 phút"
        _x = _t['runs'][1]['t']
        _old = '\r\rĐây là buổi chiếu phim không thu phí, chỉ dành cho mục đích thưởng thức và nghiên cứu. '
        assert _old in _x and '\r\rPhim dài 196 phút' in _x
        # Ngu 20/12 00:21: bỏ hẳn câu đó, thêm dòng chi phí dưới số chỗ ngồi
        assert _x.count('Số chỗ ngồi tối đa: 35 chỗ') == 1
        _x = _x.replace(_old, '').replace('Số chỗ ngồi tối đa: 35 chỗ', 'Số chỗ ngồi tối đa: 35 chỗ\rPhí tham gia: miễn phí, donation-based.')
        _t['runs'][1] = dict(_t['runs'][1], t=_x)
    if _t['name'].startswith('Chơi Chơi là một không gian'):  # Ngu 20/12 00:25
        for _r in _t['runs']:  # Ngu 20/12 08:04: chữ Light thay vì Regular
            if _r['f'].strip("'") == 'CascadiaCode-Regular': _r['f'] = "'CascadiaCode-Light'"
        for _r in _t['runs']:
            if 'Là phiên bản mới nhất' in _r['t']:
                _r['t'] = _r['t'].replace('Là phiên bản mới nhất', 'Là bản tiến hoá Pokemon mới nhất')
            _r['t'] = _r['t'].replace('sách, tranh, workshop, show diễn...vv...', 'sách, tranh, workshop...vv...')  # Ngu 20/12 00:30
        assert any('Pokemon' in _r['t'] for _r in _t['runs'])
    if _t['name'].strip() == 'All of a Sudden':  # Ngu 20/12 08:13: tựa tiếng Việt
        _t['runs'] = [dict(_t['runs'][0], t='Thốt nhiên')]
    if _t['name'].strip() == 'XEM PHIM':  # Ngu 20/12 08:07
        _t['runs'] = [dict(_t['runs'][0], t='XEM PHIM & TRÒ CHUYỆN')]
        _t['x'] -= 400; _t['w'] += 800  # nới khung hai bên, giữ tâm như PSD
    if _t['name'].strip() == 'no-phone gatherings':
        _t['y'] -= 24
        _t['runs'] = [dict(_r, t=_r['t'].replace('gatherings', 'gathering')) for _r in _t['runs']]  # Ngu 22/12
    if _t['name'].strip() == 'CHUỖI GẶP GỠ':  # Ngu 22/12: bỏ chữ "Chuỗi"
        _t['runs'] = [dict(_t['runs'][0], t='GẶP GỠ')]
# Sửa chữ nhỏ trong mọi đoạn (Ngu 20/12)
for _old, _new in [('bằng nghề vẽ tranh', 'bằng việc vẽ tranh')]:
    _n = 0
    for _t in T:
        for _r in _t['runs']:
            _n += _r['t'].count(_old); _r['t'] = _r['t'].replace(_old, _new)
    assert _n == 1, (_old, _n)
# Ngu 26/12: cả đoạn giới thiệu chỉ còn một câu
for _t in T:
    if _t['name'].strip().startswith('Người bình thường thường'):
        _t['runs'] = [dict(_t['runs'][0], t='\t' * 10 + 'Triển lãm nhỏ này là nỗ lực phi thường của một nhóm người bình thường để sống cho đã cái nư.')]
def find(prefix, bbox_y=None):
    c = [t for t in T if t['name'].strip().startswith(prefix)]
    if bbox_y is not None: c = [t for t in c if t['bbox'][1] == bbox_y]
    assert c, prefix
    return c[0]
# Ngu 19/12 23:42: đổi chỗ hai thẻ "cùng viết" và "cùng đọc" (mỗi buổi giữ nguyên chữ, ngày và nút của nó)
def _swap(a, b):
    a['runs'], b['runs'] = b['runs'], a['runs']
    a['name'], b['name'] = b['name'], a['name']
_swap(find('cùng viết'), find('cùng đọc'))
_swap(find('và trò chuyện về những điều'), find('và trò chuyện về những cuốn'))
# Ngu 19/12 23:46: lịch mới. cùng đọc 26/12 14:00-16:00, cùng viết 29/12 19:00-21:00, cùng vẽ 2/1/2027 10:00-12:00
def _when(prefix, old, new):
    t = find(prefix); hit = [r for r in t['runs'] if old in r['t']]
    assert len(hit) == 1, prefix
    hit[0]['t'] = hit[0]['t'].replace(old, new)
_when('và trò chuyện về những cuốn', '14:00 - 16:00 \r27/12/2026', '14:00 - 16:00 \r26/12/2026')
_when('và trò chuyện về những điều', '14:00 - 16:00 \r26/12/2026', '19:00 - 21:00 \r29/12/2026')
_when('và trò chuyện về những bức', '14:00 - 16:00 \r26/12/2026', '10:00 - 12:00 \r2/1/2027')
W = {'CascadiaCode-Light': (300, 0), 'CascadiaCode-Regular': (400, 0), 'CascadiaCode-SemiBold': (600, 0),
     'CascadiaCode-Italic': (400, 1), 'CascadiaCode-LightItalic': (300, 1), 'SquarePeg-Regular': (400, 0)}
def runs_html(t):
    out = []
    for r in t['runs']:
        wt, it = W[r['f'].strip("'")]
        s = html.escape(r['t'])
        s = re.sub(r'(^|\r)\t+', lambda m: m.group(1) + '<i class="ind"></i>', s)
        s = s.replace('\r', '<br>')
        s = s.replace('\u2028', ' <br class="bd">').replace('\u2029', ' <br class="bm">')  # máy tính / điện thoại
        cls = (['l'] if wt == 300 else ['b'] if wt == 600 else []) + (['it'] if it else [])
        out.append(f'<span class="{" ".join(cls)}">{s}</span>' if cls else s)
    h = ''.join(out)
    h = re.sub(r'(?:<br>)+((?:</span>)?)$', r'\1', h)
    return h
def pos(x, y, w, top, extra=''):
    return f'style="--x:{x:.0f};--y:{y-top:.0f};--w:{w:.0f}{extra}"'
def text(prefix, role, top, tag='div', bbox_y=None, attrs=''):
    t = find(prefix, bbox_y)
    fs = t['runs'][0]['s']
    align = {0: 'left', 1: 'right', 2: 'center'}[t['j']]
    ex = f';--fs:{fs:.1f}'
    if abs(t['rot']) > 0.01: ex += f';--r:{t["rot"]:.2f}deg'
    return f'<{tag} class="t {role} a-{align}" {pos(t["x"], t["y"], t["w"], top, ex)}{attrs}>{runs_html(t)}</{tag}>'
def img(src, top, alt='', cls='', eager=False):
    x0, y0, x1, y1 = B[src]
    return (f'<img class="im {cls}" src="i/{src}.webp" alt="{html.escape(alt)}" {pos(x0, y0, x1-x0, top)} '
            f'width="{x1-x0}" height="{y1-y0}"{"" if eager else " loading=\"lazy\" decoding=\"async\""}>')
def pillbox(bb, top):
    x0, y0, x1, y1 = bb
    return pos(x0, y0, x1-x0, top, f';--h:{y1-y0}')
def stack(x, y, w, inner, top, cls=''):
    # chữ và nút đi liền nhau, khoảng cách cố định (Ngu 19/12)
    return f'<div class="stk{(" " + cls) if cls else ""}" {pos(x, y, w, top)}>\n{inner}\n</div>'
def tbox(prefix):
    t = find(prefix)
    return t['x'], t['y'], t['w']
def btn(act, bb, top):
    return f'<button type="button" class="pill reg" data-act="{act}" {pillbox(bb, top)}>Đăng ký</button>'

S = []
top = 0
# Ngu 24/12: bỏ "Giới thiệu", thêm "Trò chuyện", "Gặp gỡ" đổi thành "Sự kiện" (mỗi chữ mới đứng ở chỗ chữ cũ trong PSD)
_navnew = {'Giới thiệu': 'Triển lãm', 'Triển lãm': 'Trò chuyện', 'Gặp gỡ': 'Sự kiện'}
_navT = [t for t in T if t['name'].strip() in ('Giới thiệu', 'Triển lãm', 'Gặp gỡ', 'Xem Phim', 'Về Chơi Chơi')]
for _t in _navT:
    _t['name'] = 'NAV ' + _t['name'].strip()
for _t in _navT:
    _o = _t['name'][4:]
    if _o in _navnew:
        _t['runs'] = [dict(_t['runs'][0], t=_navnew[_o])]
nav = [('NAV Giới thiệu', 'trien-lam'), ('NAV Triển lãm', 'tro-chuyen'), ('NAV Gặp gỡ', 'gap-go'), ('NAV Xem Phim', 'xem-phim'), ('NAV Về Chơi Chơi', 've-choi-choi')]
lx0, ly0, lx1, ly1 = B['logo']
S.append(f'''<header id="top" class="cv hero" style="--h:3100">
<div class="hcanvas">
{img('photo', top, 'Bốn người ngồi quanh cuộn tranh dài nhiều màu, cùng vẽ trên sàn', 'photo', True)}
{img('title', top, 'người bình thường', 'ttl', True)}
{img('dates', top, 'Từ 26.12.2026 đến 3.1.2027', 'dts', True)}
{img('khaimac', top, 'Khai mạc 10:00 Thứ Bảy 26.12', 'km', True)}
<a class="im logo" href="#top" {pos(lx0, ly0, lx1-lx0, top)}><img src="i/logoc.webp" alt="Chơi Chơi" width="{lx1-lx0}" height="{ly1-ly0}"></a>
</div>
<nav class="nav" aria-label="Các phần của trang">
{"".join(text(n, 'navl', top, 'a', attrs=f' href="#{h}"') for n, h in nav)}
</nav>
</header>''')

top = 3100
S.append(f'''<section id="gioi-thieu" class="cv intro" style="--h:1720">
{text('Người bình thường thường', 'body para', top)}
{stack(2919, 3100 + 59, 888, text('Nhóm hoạ sĩ', 'body small', top).replace('<br>', ' <br>') + chr(10) + text('Hải Dương', 'art', top), top, 'artists al')}
</section>''')

top = 5160
S.append(f'''<section id="trien-lam" class="cv expo" style="--h:2490">
{img('supplies', top, 'Bút chì màu và hộp màu nước', 'deco')}
{text('TRIỂN LÃM TRANH', 'label', top, 'p')}
{text('người bình thường', 'script', top, 'h2')}
{stack(*tbox('Giờ mở cửa'), text('Giờ mở cửa', 'body info', top) + chr(10) + f'<span class="pill free" {pillbox(B["pill"], top)}>Vào cửa miễn phí</span>', top)}
</section>''')

# Ngu 24/12: phần Trò chuyện "giờ mình làm gì trời?" giữa Triển lãm và Gặp gỡ (theo hình Ngu gửi, hình người lấy từ nguoi1.psd / nguoi2.psd)
top = 30000  # không có trong PSD gốc: toạ độ riêng, đơn vị PSD tính từ đầu phần này
B['nguoi1'] = [788, top + 70, 788 + 3032, top + 70 + 1429]
B['nguoi2'] = [108, top + 3150, 108 + 2697, top + 3150 + 1865]
_L = "'CascadiaCode-Light'"; _R = "'CascadiaCode-Regular'"; _SB = "'CascadiaCode-SemiBold'"
T += [
    {'name': 'TRÒ CHUYỆN', 'x': 1370, 'y': top + 1050, 'w': 1236, 'rot': 0.0, 'j': 2,
     'runs': [{'t': 'TRÒ CHUYỆN', 'f': _R, 's': 107.75}]},
    {'name': 'giờ mình làm gì trời?', 'x': 640, 'y': top + 1230, 'w': 2800, 'rot': -1.14, 'j': 2,
     'runs': [{'t': 'giờ mình làm gì trời?', 'f': "'SquarePeg-Regular'", 's': 440}]},
    {'name': 'Mấy con AI', 'x': 1120, 'y': top + 1800, 'w': 1840, 'rot': 0.0, 'j': 2,
     'runs': [{'t': 'Mấy con AI chẳng mấy chốc sẽ tiến hoá thành siêu AI và làm hết việc của loài người. '
                    'Lúc ấy - tức là khoảng sang năm - chúng ta sẽ làm gì? Nhóm 11 hoạ sĩ của triển lãm '
                    '"Người Bình Thường" sẽ cùng thảo luận xoay quanh chủ đề này, và mở rộng trò chuyện cùng khán giả.\r\r', 'f': _L, 's': 75},
              {'t': 'Thời gian\r', 'f': _L, 's': 75}, {'t': '14:30 - 16:30\r26/12/2026\r\r', 'f': _SB, 's': 75},
              {'t': 'Số lượng tối đa:\r', 'f': _L, 's': 75}, {'t': '30 chỗ\r\r', 'f': _SB, 's': 75},
              {'t': 'Miễn phí tham gia', 'f': _SB, 's': 75}]},
]
_tx, _ty, _tw = tbox('Mấy con AI')
S.append(f'''<section id="tro-chuyen" class="cv talk" style="--h:5100">
{img('nguoi1', top, 'Bốn hoạ sĩ ngồi vẽ quanh một cuộn giấy dài trên sàn', 'ppl p1')}
{text('TRÒ CHUYỆN', 'label', top, 'p')}
{text('giờ mình làm gì trời?', 'script', top, 'h2')}
{stack(_tx, _ty, _tw, text('Mấy con AI', 'body ttxt', top) + chr(10) + btn('talk', (_tx + _tw / 2 - 275, 0, _tx + _tw / 2 + 275, 192), top), top)}
{img('nguoi2', top, 'Năm người ngồi vẽ màu nước trên sàn', 'ppl p2')}
</section>''')

top = 7650
# Ngu 19/12 23:49: thu ngắn hình nền thẻ để khoảng trống dưới nút Đăng ký chỉ còn 1/4 (đơn vị PSD)
BLOB_H = {'blob1': 2494 - 370 + 100, 'blob2': 2520 - 352 + 100, 'blob3': 2543 - 414 + 100}  # +100: giãn dòng 1.32 (Ngu 20/12)
# Ngu 22/12: bỏ hai buổi cùng đọc và cùng vẽ, chỉ còn cùng viết (ở giữa), kéo lên vì đã bỏ hình bảng màu
CARD_UP = 300
cards = [('viet', 'cùng viết', 'và trò chuyện về những điều', 'blob2', (1770, 11006, 2319, 11198))]
ch = ''.join(f'''<article class="card" id="c-{a}">
{img(blob, top + CARD_UP, '', 'blob').replace('"\n', '"', 0).replace(';--w:', f';--bh:{BLOB_H[blob]};--w:', 1)}
{text(tt, 'script sub', top + CARD_UP, 'h3')}
{stack(*tbox(body), text(body, 'body ctxt', top + CARD_UP) + chr(10) + btn(a, pb, top + CARD_UP), top + CARD_UP)}
</article>''' for a, tt, body, blob, pb in cards)
S.append(f'''<section id="gap-go" class="cv gather" style="--h:3450">
{text('CHUỖI GẶP GỠ', 'label', top, 'p')}
{text('no-phone gatherings', 'script', top, 'h2')}
<div class="lead">
{text('cất điện thoại', 'body tease', top)}
</div>
<div class="cards">{ch}</div>
</section>''')

top = 11400
S.append(f'''<section id="xem-phim" class="cv film" style="--h:4000">
{text('XEM PHIM', 'label', top, 'p')}
{text('All of a Sudden', 'script', top, 'h2')}
{text('(Soudain, 2026)', 'label sub2', top, 'p')}
<div class="fbody">
{img('poster', top, 'Poster phim Thốt nhiên (All of a Sudden) của Ryusuke Hamaguchi', 'poster')}
<div class="fcol">
{stack(*tbox('Ở ngoại ô Paris'), text('Ở ngoại ô Paris', 'body ftxt', top) + chr(10) + btn('film', (2132, 14427, 2681, 14619), top), top, 'al')}
</div>
</div>
</section>''')

top = 15400
S.append(f'''<footer id="ve-choi-choi" class="cv about" style="--h:1680">
{text('VỀ', 'label', top, 'p')}
{img('logo2c', top, 'Chơi Chơi', 'logo2')}
{stack(*tbox('Chơi Chơi là một'), text('Chơi Chơi là một', 'body abt', top) + chr(10) + '''<div class="lienhe">
<a class="pill lh" href="mailto:choichoi.space@gmail.com" style="--x:1521;--y:1216;--w:549;--h:192" aria-label="Gửi email cho Chơi Chơi: choichoi.space@gmail.com">Email</a>
<a class="pill lh fb" href="https://www.facebook.com/choichoispace/" target="_blank" rel="noopener" style="--x:2150;--y:1216;--w:549;--h:192" aria-label="Facebook của Chơi Chơi (mở thẻ mới)">Facebook</a>
</div>''', top)}
</footer>''')
body = '\n'.join(S)
tpl = open(os.path.join(HERE, 'template.html')).read()
ff = open(os.path.join(HERE, 'ff.css')).read()
tpl = tpl.replace('/*FONTS*/', ff).replace('/*API*/', API)
out = tpl.replace('<!--BODY-->', body).replace('/*PAGE*/', '')
open(os.path.join(OUT, 'index.html'), 'w').write(out)
if API:
    # standalone manager page, served at /admin (Cloudflare assets drop the .html)
    adm = (tpl.replace('<!--BODY-->', '').replace('/*PAGE*/', 'admin')
           .replace('<title>Chơi Chơi</title>', '<title>Chơi Chơi – Quản lý</title>\n<meta name="robots" content="noindex">')
           .replace('<html lang="vi">', '<html lang="vi" class="admpage">'))
    open(os.path.join(OUT, 'admin.html'), 'w').write(adm)
print('ok', OUT, API or 'demo', len(out))
