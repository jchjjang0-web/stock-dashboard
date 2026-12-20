# 종가베팅 화면에 쓸 '지켜볼 종목' 자료(watch.json)를 만듭니다.
# 깃허브가 하루 두 번 자동으로 실행합니다. 직접 실행할 일은 없습니다.
#
# 기준봉: 하루 거래대금 1,000억 이상 + 5% 이상 상승 + 그때까지 최대 거래량의 90% 이상
# 여기서는 최근 120거래일 안에 기준봉이 있는 종목만 추리고,
# 20일선·정배열·시가총액 조건은 화면(new.html)에서 실시간 가격으로 확인합니다.
# 신고가 재도전: 1년(자료가 있는 만큼) 최고가를 찍고 1~2일 쉰 종목도 함께 추립니다.
#
# 기록(record.json): 날마다 기준에 맞은 종목과 다음 날 결과를 쌓습니다.
# 수급이 좋은 종목과 나쁜 종목을 모두 남겨 나중에 비교할 수 있게 합니다.
# 시간대별 가격: 산 날 저녁(te)과 다음 날(tm)에 몇 시쯤 얼마였는지 산 가격 대비 %로 남깁니다.
import csv, datetime, glob, json, math, os, sys, time, urllib.parse, urllib.request

SRC = sys.argv[1]                     # 날짜별 시세 csv 폴더
KQ = sys.argv[2] if len(sys.argv) > 2 else ''
OUT = 'watch.json'
REC = 'record.json'
SITE = os.environ.get('SITE', 'https://stock-dashboard-sigma-khaki.vercel.app')
BACK = 130                            # 거꾸로 채울 거래일 수 (수급은 최근 30일만 받을 수 있음)
LIMIT = 25 * 60                       # 시간대별 가격을 받는 데 쓸 최대 시간(초). 남은 것은 다음 실행 때 이어서 받음


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def load(path):
    day = {}
    with open(path, encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            c = num(r.get('Close'))
            if c > 0 and r.get('Code'):
                day[r['Code']] = dict(c=c, ch=num(r['Changes']), r=num(r['ChagesRatio']), o=num(r['Open']),
                                      h=num(r.get('High')), l=num(r.get('Low')),
                                      v=num(r['Volume']), a=num(r['Amount']) / 1e8, n=num(r['Stocks']))
    return day


days = []                             # [(날짜, {종목코드: 시세})]
for p in sorted(glob.glob(os.path.join(SRC, '*.csv')))[-750:]:
    d = load(p)
    if len(d) < 1000:                 # 주말·휴일처럼 빈 파일
        continue
    if days:                          # 시가와 거래량이 앞 파일과 거의 같으면 같은 날을 다시 저장한 것
        prev = days[-1][1]
        both = [k for k in d if k in prev]
        if both and sum(d[k]['o'] == prev[k]['o'] for k in both) / len(both) > .6:
            # 휴일에 저장된 파일이면 날짜는 앞의 것을 쓰고 값만 최종값으로 바꿈
            days[-1] = (days[-1][0], d)
            continue
    days.append((os.path.basename(p)[:10], d))

if len(days) < 61:
    sys.exit('시세가 61일보다 적어 만들지 않았습니다: %d일' % len(days))

last = days[-1][1]
out, near, hist = {}, {}, {}
for code, now in last.items():
    if now['c'] * now['n'] / 1e8 < 1400:
        continue
    rows = [d[code] for _, d in days if code in d]
    dates = [k for k, d in days if code in d]
    if len(rows) < 61:
        continue
    # 액면분할 등 가격이 끊긴 곳을 이어 붙이고, 장중에 저장된 종가는 다음 날 기준가로 바로잡음
    f = 1.0
    C, V, O, H = ([0.0] * len(rows) for _ in range(4))
    for i in range(len(rows) - 1, -1, -1):
        c = rows[i]['c']
        if i < len(rows) - 1:
            base = rows[i + 1]['c'] - rows[i + 1]['ch']
            if base > 0:
                g = base / c
                if abs(g - 1) > .2:
                    f *= g
                else:
                    c = base
        C[i], V[i], O[i], H[i] = c * f, rows[i]['v'] / f, rows[i]['o'] * f, max(rows[i]['h'], c) * f
    hist[code] = (dates, rows, C, V, O, H)
    top = H[-250:]
    k = max(range(len(top)), key=lambda i: (top[i], i))
    if 1 <= len(top) - 1 - k <= 3 and C[-1] >= top[k] * .85:
        near[code] = [int(now['n']), [round(x, 1) if x < 1000 else round(x) for x in C[-20:]], [round(x) for x in H[-5:]], round(max(H[-250:-5]))]
    best = None
    for i in range(max(60, len(rows) - 120), len(rows)):
        r = rows[i]
        if r['a'] >= 1000 and r['r'] >= 5 and r['o'] > 0 and V[i] >= max(V[:i]) * .9:
            if best is None or r['a'] >= rows[best]['a']:
                best = i
    if best is None:
        continue
    out[code] = [dates[best], round(rows[best]['a']), round((O[best] + C[best]) / 2, 1), int(now['n']),
                 [round(x, 1) if x < 1000 else round(x) for x in C[-60:]]]

if len(out) < 20:
    sys.exit('종목이 너무 적어 만들지 않았습니다: %d개' % len(out))

kq = []                               # 코스닥 지수 최근 20일 (없으면 비워 둠)
if KQ:
    for k, _ in days[-20:]:
        try:
            with open(os.path.join(KQ, k + '.csv'), encoding='utf-8-sig', newline='') as fp:
                x = num(list(csv.DictReader(fp))[-1].get('Close'))
            if x > 0:
                kq.append(round(x, 2))
        except (OSError, IndexError):
            pass
    if len(kq) < 18:
        kq = []

caps = sorted((x['c'] * x['n'] / 1e8 for x in last.values()), reverse=True)
with open(OUT, 'w', encoding='utf-8') as fp:
    json.dump({'date': days[-1][0], 'kq': kq, 's': out, 'h': near, 'dt': [k for k, _ in days[-5:]], 'c100': round(caps[99])},
              fp, ensure_ascii=False, separators=(',', ':'))
print(days[-1][0], len(out), '종목, 신고가 근처', len(near))


# ── 여기부터 기록 쌓기 ──
WEIGHT = {'정책/정치인': .5, '증시/신규상장': .5, '남북/국제': .7, '기업 관련주': .7, '질병/방역': .8, '재해/기후': .8}


def strong(day, themes):              # new.html 의 strong() 과 같은 계산
    base = max(.01, sum(x['r'] >= 3 for x in day.values()) / max(1, len(day)))

    def power(c):
        return min(day[c]['r'], 30) * math.sqrt(day[c]['a'])
    up = {i: sorted((c for c in t[2] if c in day and day[c]['r'] >= 3 and day[c]['a'] >= 30), key=lambda c: -power(c))
          for i, t in enumerate(themes) if len(t[2]) >= 3}
    left, used, res = set(up), set(), []
    while len(res) < 10:
        win = None
        for i in sorted(left):
            r = up[i]
            t5 = [c for c in r if c not in used][:5]
            if len(t5) < 3:
                left.discard(i)
                continue
            n, cat, m = themes[i]
            v = (sum(map(power, t5)) * math.sqrt(min(2, len(r) / len(m) / base)) * min(1.3, .8 + len(r) / 20)
                 * WEIGHT.get(cat, 1) * (.7 if n == '해양플랜트' else 1))
            if win is None or v > win[0]:
                win = (v, i, t5)
        if win is None:
            break
        res.append(win[1])
        used |= set(win[2])
        left.discard(win[1])
    return res


def get(path):
    with urllib.request.urlopen(SITE + path, timeout=30) as r:
        return json.load(r)


def minutes(items):
    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    # 저녁 거래가 끝난 날만, 최근 것부터. 세 번 실패한 것은 그만 시도
    done = (now - datetime.timedelta(hours=20, minutes=10)).strftime('%Y-%m-%d')
    todo = [x for x in items if 'nx' in x and 'tm' not in x and x['nd'] <= done and x.get('try', 0) < 3]
    if not todo:
        return
    tok, end, memo, good = urllib.parse.quote(get('/api/stock?action=token')['token']), time.time() + LIMIT, {}, 0

    def day(c, d, start):
        if (c, d, start) not in memo:
            memo[c, d, start] = get('/api/day?code=%s&date=%s&from=%s&token=%s' % (c, d.replace('-', ''), start, tok))
            time.sleep(.1)
        return memo[c, d, start]
    miss = 0
    for n, x in enumerate(todo):
        if time.time() > end or miss >= 15:          # 계속 실패하면 멈춤
            print('시간대별 가격은 여기까지. 남은', len(todo) - n, '건은 다음에 이어서 받습니다')
            break
        y = x['_']
        try:
            m = day(x['c'], x['nd'], '0800')
            if not m.get('success'):
                raise ValueError(m.get('reason'))
            e = day(x['c'], x['d'], '1531')
            if not e.get('success') and e.get('reason') != '자료 없음':
                raise ValueError(e.get('reason'))

            def rel(r):
                return [[z[0]] + [round((v / x['b'] - 1) * 100, 2) for v in z[1:]] for z in r.get('s', [])]
            y['tm'], y['ht'], y['lt'], y['te'] = rel(m), m['ht'], m['lt'], rel(e)
            y.pop('try', None)
            good, miss = good + 1, 0
        except Exception as err:
            miss += 1
            if miss == 1:
                print('시간대별 가격 실패 예:', x['n'], x['nd'], repr(err)[:120])
            if isinstance(err, ValueError):
                y['try'] = y.get('try', 0) + 1
    print('시간대별 가격', good, '건 받음')


def record():
    with open('theme-db.json', encoding='utf-8') as fp:
        db = json.load(fp)
    themes = [[n, cat, []] for cat, names in db['cats'] for n in names]
    name, tags = {}, {}
    for s in db['stocks']:
        name[s[0]], tags[s[0]] = s[1], s[2]
        for i in s[2]:
            themes[i][2].append(s[0])
    try:
        with open(REC, encoding='utf-8') as fp:
            old = {d['d']: d for d in json.load(fp)['days']}
    except (OSError, ValueError, KeyError):
        old = {}
    where = {k: i for i, (k, _) in enumerate(days)}
    for di in range(max(61, len(days) - BACK), len(days)):
        date, full = days[di]
        day = {c: full[c] for c in name if c in full}
        # 다음 날 파일이 빠진 날은 결과를 남기지 않음 (기준가가 오늘 종가와 크게 다르면 하루가 빠진 것)
        gap = sorted(abs((y['c'] - y['ch']) / full[c]['c'] - 1) for c, y in (days[di + 1][1] if di + 1 < len(days) else {}).items() if c in full)
        linked = bool(gap) and gap[len(gap) // 2] < .005
        plus, minus = sum(x['ch'] > 0 for x in full.values()), sum(x['ch'] < 0 for x in full.values())
        rank = strong(day, themes)
        big = {c: i + 1 for i, c in enumerate(sorted((c for c in day if day[c]['r'] > 0), key=lambda c: -day[c]['a'])[:5])}
        keep = {(x['c'], x['k']): x for x in old.get(date, {}).get('x', [])}
        found = []
        for c in day:
            if c not in hist:
                continue
            dates, rows, C, V, O, H = hist[c]
            try:
                j = dates.index(date)
            except ValueError:
                continue
            now = rows[j]
            if j < 60 or now['a'] < 100 or now['c'] * now['n'] / 1e8 < 2000:
                continue
            m20, m60 = sum(C[j - 19:j + 1]) / 20, sum(C[j - 59:j + 1]) / 60
            if C[j] <= m20:
                continue
            tr = [(rank.index(i) + 1, themes[i][0]) for i in tags[c] if i in rank]
            tr = min(tr) if tr else (0, '')
            kinds = []
            a = max(0, j - 250)
            k = max(range(a, j), key=lambda i: (H[i], i))
            rest = j - 1 - k
            if rest in (1, 2) and H[j] < H[k] and C[j - 1] < C[k] and C[j] >= H[k] * .92 and C[j] > C[j - 1]:
                kinds.append(('신고가', {'pk': dates[k], 'rest': rest, 'gap': round((H[k] / C[j] - 1) * 100, 1)}))
            if m20 > m60 and (0 < tr[0] <= 5 or c in big):
                g = None
                for i in range(max(60, j - 119), j + 1):
                    r = rows[i]
                    if r['a'] >= 1000 and r['r'] >= 5 and r['o'] > 0 and V[i] >= max(V[:i]) * .9 and (g is None or r['a'] >= rows[g]['a']):
                        g = i
                if g is not None and C[j] >= (O[g] + C[g]) / 2:
                    kinds.append(('기준봉', {'gd': dates[g]}))
            for kind, more in kinds:
                x = {'c': c, 'n': name[c], 'k': kind, 'p': round(now['c']), 'r': round(now['r'], 2), 'a': round(now['a']),
                     't': tr[1], 'tr': tr[0], **more}
                # 다음 거래일 결과(%): 시가, 고가, 저가, 종가
                if linked and j + 1 < len(rows) and where.get(dates[j + 1]) == di + 1:
                    y = rows[j + 1]
                    b = y['c'] - y['ch']
                    if b > 0 and y['o'] > 0:
                        x['nd'], x['b'] = dates[j + 1], round(b, 2)
                        x['nx'] = [round((y[z] / b - 1) * 100, 2) for z in 'ohlc']
                was = keep.get((c, kind), {})
                for z in ('f', 'o', 'f0', 'o0', 'te', 'tm', 'ht', 'lt', 'try'):
                    if z in was:
                        x[z] = was[z]
                found.append(x)
        old[date] = {'d': date, 'up': round(plus / max(1, plus + minus) * 100), 'x': found}

    # 수급: f·o = 전날까지 3일 합계(장중 화면에서 보이는 값), f0·o0 = 그날 하루
    need = {}
    for d in old.values():
        for x in d['x']:
            if 'f0' not in x and d['d'] in where and where[d['d']] >= len(days) - 25:
                need.setdefault(x['c'], []).append((d['d'].replace('-', ''), x))
    if need:
        try:
            tok = urllib.parse.quote(get('/api/stock?action=token')['token'])
            bad = 0
            for c, xs in need.items():
                try:
                    r = get('/api/flow?code=' + c + '&token=' + tok)
                    fl = sorted(r.get('d') or [])
                    for k, x in xs:
                        pre = [z for z in fl if z[0] < k][-3:]
                        if len(pre) == 3:
                            x['f'], x['o'] = round(sum(z[1] for z in pre), 1), round(sum(z[2] for z in pre), 1)
                        for z in fl:
                            if z[0] == k:
                                x['f0'], x['o0'] = z[1], z[2]
                    bad = bad if fl else bad + 1
                except Exception:
                    bad += 1
                time.sleep(.15)
            print('수급 조회', len(need), '종목, 실패', bad)
        except Exception as e:
            print('수급을 받지 못했습니다. 다음 실행 때 다시 시도합니다:', type(e).__name__)
    try:
        minutes([x for d in sorted(old, reverse=True) for x in [{**y, '_': y, 'd': d} for y in old[d]['x']]])
    except Exception as e:
        print('시간대별 가격을 받지 못했습니다. 다음 실행 때 다시 시도합니다:', type(e).__name__)
    res = [old[k] for k in sorted(old)]
    lines = ',\n'.join(json.dumps(d, ensure_ascii=False, separators=(',', ':')) for d in res)
    with open(REC, 'w', encoding='utf-8') as fp:
        fp.write('{"days":[\n' + lines + '\n]}\n')
    print('기록', len(res), '일,', sum(len(d['x']) for d in res), '건')


try:
    record()
except Exception as e:                # 기록이 실패해도 화면 자료는 저장되게 함
    print('기록을 만들지 못했습니다:', repr(e))
