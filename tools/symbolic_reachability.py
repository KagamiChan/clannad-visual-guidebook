"""Symbolic reachability on the PR 134 instruction stream; Linux with libbdd."""

import argparse, ctypes as C, gzip, heapq, functools, json, time
from pathlib import Path
from collections import defaultdict, deque
import quotient_explorer as q


def slotbits(bits):
    while bits:
        bit = bits & -bits
        yield bit.bit_length() - 1
        bits -= bit


class Diagram:
    def __init__(self, lib):
        self.lib = C.CDLL(lib)
        # BuDDy's bdd.h defines BDD as int. A variable-replacement pair is a
        # bddPair pointer, and the garbage-collection hook is a function pointer.
        integer, pointer = C.c_int, C.c_void_p
        signatures = {
            "bdd_init": (integer, integer, integer),
            "bdd_gbc_hook": (pointer, pointer),
            "bdd_setmaxincrease": (integer, integer),
            "bdd_setvarnum": (integer, integer),
            "bdd_newpair": (pointer,),
            "bdd_setpair": (integer, pointer, integer, integer),
            "bdd_replace": (integer, integer, pointer),
            "bdd_apply": (integer, integer, integer, integer),
            "bdd_appex": (integer, integer, integer, integer, integer),
            "bdd_exist": (integer, integer, integer),
        }
        for name in ("addref", "delref", "ithvar", "nithvar", "var", "low", "high", "nodecount"):
            signatures["bdd_" + name] = (integer, integer)
        for name, (result, *args) in signatures.items():
            function = getattr(self.lib, name)
            function.restype = result
            function.argtypes = args
        self.lib.bdd_init(1000003, 100003)
        self.lib.bdd_gbc_hook(None)
        self.lib.bdd_setmaxincrease(1000000)

    def ref(self, n):
        return DiagramRef(self, n)


class DiagramRef:
    __slots__ = ("d", "n")

    def __init__(self, d, n):
        self.d = d
        self.n = d.lib.bdd_addref(n)

    def __del__(self):
        self.d.lib.bdd_delref(self.n)

    def __and__(self, b):
        return self.d.ref(self.d.lib.bdd_apply(self.n, b.n, 0))

    def __or__(self, b):
        return self.d.ref(self.d.lib.bdd_apply(self.n, b.n, 2))

    def __sub__(self, b):
        return self.d.ref(self.d.lib.bdd_apply(self.n, b.n, 7))

    def exists(self, v):
        return self.d.ref(self.d.lib.bdd_exist(self.n, v.n)) if v.n != 1 else self

    def __bool__(self):
        return self.n != 0


class Graph:
    """Control graph with concrete call stacks, interrupt points and live locals."""

    def __init__(self, m, maxdepth, stops=()):
        self.m = m
        self.depth = maxdepth
        self.nodes = []
        self.adj = []
        self.lookup = {}
        queue = deque()

        @functools.lru_cache(None)
        def normalize(pc, stack, sy):
            narr = False
            visited = set()
            while pc >= 0:
                op = m.p[pc]
                code = op[0]
                if pc in stops or code in (q.SET, q.TEST, q.NAME, q.MENU, q.DIALOG, q.SKILL):
                    break
                t = (pc, stack, sy)
                if t in visited:
                    pc = -1
                    break
                visited.add(t)
                if code == q.TITLE or (code == q.RET and not stack):
                    pc = -2
                    break
                if code == q.RET:
                    pc, stack = stack[-1], stack[:-1]
                    continue
                if code == q.CALL:
                    stack = stack + (m.fwd[pc][1],)
                    pc = m.fwd[pc][0]
                    continue
                if code in (q.GO, q.JUMP):
                    pc = m.fwd[pc][0]
                    continue
                if code == q.SYS:
                    sy = op[1]
                if code == q.NAR:
                    narr |= sy
                    step = pc + m.narr_room[pc]
                    pc = (
                        step
                        if step < len(m.p) and m.op_scene[pc] == m.op_scene[step]
                        else -1
                    )
                else:
                    pc = m.fwd[pc][0] if m.fwd[pc] else -1
            return pc, stack, sy, narr

        def intern(pc, stack, sy, depth):
            key = (*normalize(pc, stack, sy), depth)
            if key not in self.lookup:
                self.lookup[key] = len(self.nodes)
                self.nodes.append(key)
                queue.append(key)
            return self.lookup[key]

        self.entries = [intern(m.scene_start[s], (), True, 0) for s, _ in m.entries]
        while queue:
            pc, stack, sy, narr, depth = queue.popleft()
            adj = []
            if pc >= 0 and pc not in stops:
                op = m.p[pc]
                decide = op[0] in (q.MENU, q.DIALOG, q.SKILL)
                if not decide or depth != maxdepth:
                    if op[0] == q.TEST:
                        fall = (
                            pc + 1
                            if pc + 1 < len(m.p)
                            and m.op_scene[pc + 1] == m.op_scene[pc]
                            else -1
                        )
                        targets = (
                            fall,
                            (
                                m.scene_start[m.op_scene[pc]] + op[1]
                                if 0 <= op[1] < m.scene_len[m.op_scene[pc]]
                                else -1
                            ),
                        )
                    else:
                        targets = m.fwd[pc] or (-1,)
                    adj = [
                        intern(
                            j, stack, sy, depth + int(decide and maxdepth is not None)
                        )
                        for j in targets
                    ]
            self.adj.append(adj)
        # Postorder respects forward flow and puts loop headers before their bodies.
        order = []
        seen = set()
        for root in self.entries:
            todo = [(root, False)]
            while todo:
                i, done = todo.pop()
                if done:
                    order.append(i)
                    continue
                if i in seen:
                    continue
                seen.add(i)
                todo.append((i, True))
                todo.extend((j, False) for j in self.adj[i])
        self.rank = {i: k for k, i in enumerate(reversed(order))}
        rev = [[] for _ in self.nodes]
        for i, adj in enumerate(self.adj):
            for j in adj:
                rev[j].append(i)
        done = set()
        self.cyclic = set()
        for root in reversed(order):
            if root in done:
                continue
            component = []
            todo = [root]
            done.add(root)
            while todo:
                i = todo.pop()
                component.append(i)
                for j in rev[i]:
                    if j not in done:
                        done.add(j)
                        todo.append(j)
            if len(component) > 1 or root in self.adj[root]:
                self.cyclic.update(component)
        self.live = [0] * len(self.nodes)
        parents = rev
        todo = deque(order)
        pending = set(order)
        while todo:
            i = todo.popleft()
            pending.discard(i)
            pc = self.nodes[i][0]
            bits = 0
            for j in self.adj[i]:
                bits |= self.live[j]
            if pc >= 0 and pc not in stops:
                op = m.p[pc]
                code = op[0]
                if code == q.TEST or (
                    code == q.SET and ((bits | m.all_g) >> op[1]) & 1
                ):
                    reads = sum(1 << k for k in {v for t, v in op[2] if t == q.READ})
                else:
                    reads = 0
                if code != q.TEST:
                    bits &= ~(1 << op[1])
                bits |= reads
            bits &= ~m.all_g
            if bits != self.live[i]:
                self.live[i] = bits
                for j in parents[i]:
                    if j not in pending:
                        todo.append(j)
                        pending.add(j)


class Solver:
    def __init__(self, m, g, lib):
        self.m = m
        self.g = g
        self.d = Diagram(lib)
        self.false = self.d.ref(0)
        self.true = self.d.ref(1)
        sizes = [{0} for _ in m.slot_labels]
        dynamic = set()
        for op in m.p:
            if op[0] == q.SET:
                if len(op[2]) == 1 and op[2][0][0] == q.LIT:
                    sizes[op[1]].add(op[2][0][1])
                else:
                    dynamic.add(op[1])
            if op[0] in (q.MENU, q.SKILL, q.DIALOG):
                sizes[op[1]].update(range(op[2] if op[0] == q.MENU else 2))
            if op[0] == q.NAME:
                sizes[op[1]].add(int(op[3]))
        for k, v, _ in m.promotions:
            sizes[k].add(v)
        defs = defaultdict(list)
        for op in m.p:
            if op[0] == q.SET:
                defs[op[1]].append(op)
        # Propagate finite alphabets through copies before reserving bits for counters.
        unknown = {k for k in dynamic}
        progress = True
        while progress:
            progress = False
            for k in list(unknown):
                domain = {*sizes[k]}
                safe = True
                for op in defs[k]:
                    expr = op[2]
                    if len(expr) == 1:
                        t, v = expr[0]
                        if t == q.LIT:
                            domain.add(v)
                        elif v not in unknown:
                            domain.update(sizes[v])
                        else:
                            safe = False
                            break
                    elif expr[-1][1] in ("=", "!=", "<", ">", "<=", ">=", "&", "|"):
                        domain.update((0, 1))
                    else:
                        safe = False
                        break
                if safe:
                    sizes[k] = domain
                    unknown.remove(k)
                    progress = True
        # Input alphabets for the pinned model. Every generated title is checked
        # against these domains during closure; overflow cannot silently truncate.
        for label, lo, hi in [
            ("g20", 0, 7),
            ("g0", -1, 16),
            ("g123", 0, 21),
            ("g1010", 0, 70),
        ]:
            if label in m.slot_labels:
                sizes[m.slot_labels.index(label)].update(range(lo, hi + 1))
        for k in slotbits(m.all_g):
            if m.slot_labels[k] in ["g" + str(i) for i in range(50, 64)]:
                sizes[k].add(1)
                unknown.discard(k)
        self.bits = {}
        n = 0
        N = len(sizes)
        self.N = N
        # Keep correlated route clears and awards adjacent in the BDD order.
        paired = [
            1007,
            45,
            40,
            1,
            103,
            2,
            104,
            3,
            107,
            4,
            106,
            5,
            105,
            6,
            108,
            9,
            110,
            12,
            111,
            13,
            109,
            15,
            112,
            44,
            116,
            41,
            42,
            119,
            22,
            117,
            8,
            11,
            7,
            30,
            31,
            32,
            33,
            10,
            14,
            0,
            101,
            114,
            115,
            113,
            118,
            120,
            121,
            122,
            123,
            102,
        ]
        priority = {v: i for i, v in enumerate(paired)}

        def ordering(k):
            label = m.slot_labels[k]
            idx = int(label[1:])
            return (
                m.slot_banks[k] == 0,
                priority.get(idx, 10000 + idx) if label[0] == "g" else k,
            )

        for k in sorted(range(len(sizes)), key=ordering):
            w = (
                {"g20": 4, "g123": 5, "g0": 5, "g1010": 8}.get(m.slot_labels[k], 8)
                if k in unknown
                else max(1, (len(sizes[k]) - 1).bit_length())
            )
            if m.slot_banks[k] == 0:
                self.bits[k] = list(range(n, n + 2 * w, 2))
                self.bits[k + N] = list(range(n + 1, n + 2 * w, 2))
                n += 2 * w
            else:
                self.bits[k] = list(range(n, n + w))
                n += w
        self.d.lib.bdd_setvarnum(n)
        self.positive = [self.d.ref(self.d.lib.bdd_ithvar(i)) for i in range(n)]
        self.negative = [self.d.ref(self.d.lib.bdd_nithvar(i)) for i in range(n)]
        self.values = [{} for _ in range(2 * N)]
        self.exprs = {}
        for k, vs in enumerate(sizes):
            for v in sorted(vs, key=lambda v: (v != 0, v)):
                self.literal(k, v)
        self.input_domains = {k: set(self.values[k]) for k in slotbits(m.all_g)}
        for k in slotbits(m.all_g):
            for v in self.values[k]:
                self.literal(k + N, v)
        self.sites = set()
        self.options = set()

    def literal(self, k, v):
        enc = self.values[k]
        if v not in enc:
            code = len(enc)
            out = self.true
            if code >= 1 << len(self.bits[k]):
                raise ValueError(
                    ("domain exhausted", self.m.slot_labels[k % self.N], v)
                )
            for j, b in enumerate(self.bits[k]):
                out = out & (self.positive[b] if code >> j & 1 else self.negative[b])
            enc[v] = out
            self.exprs.clear()
        return enc[v]

    @functools.lru_cache(None)
    def cube(self, slots):
        b = self.true
        for k in slotbits(slots):
            for j in self.bits[k]:
                b = b & self.positive[j]
        return b

    @functools.lru_cache(None)
    def zero(self, slots):
        b = self.true
        for k in slotbits(slots):
            b = b & self.literal(k, 0)
        return b

    def expression(self, e):
        if e in self.exprs:
            return self.exprs[e]
        s = []
        for t, v in e:
            if t == q.LIT:
                s.append({v: self.true})
                continue
            if t == q.READ:
                s.append(self.values[v])
                continue
            right = s.pop()
            left = s.pop()
            out = {}
            for x, a in left.items():
                for y, b in right.items():
                    c = a & b
                    if c:
                        z = q.BIN_OPS[v](x, y)
                        out[z] = (out[z] | c) if z in out else c
            s.append(out)
        self.exprs[e] = dict(s[0])
        return self.exprs[e]

    def assign(self, r, k, e):
        out = self.false
        for v, b in self.expression(e).items():
            old = r & b
            if old:
                out = out | (old.exists(self.cube(1 << k)) & self.literal(k, v))
        return out

    def guard(self, r, e):
        zero = self.expression(e).get(0, self.false)
        return r - zero, r & zero

    def compile(self):
        """Collect first-return relations and decision guards for symbolic input titles."""
        m, g = self.m, self.g
        N = self.N
        rels = {}
        visits = {}
        queue = []
        pending = {}
        seen = {}

        def add(i, mask, r):
            if not r:
                return
            key = (i, mask)
            if key not in pending:
                heapq.heappush(queue, (g.rank[i], i, mask))
                pending[key] = r
            else:
                pending[key] = pending[key] | r

        for idx, (_, e) in enumerate(m.entries):
            if g.depth is not None and idx:
                continue
            i = g.entries[idx]
            add(i, 0, self.guard(self.true, e)[0] & self.zero(g.live[i]))

        @functools.lru_cache(None)
        def expr(e, mask):
            return tuple(
                (t, k + N if t == q.READ and mask >> k & 1 else k) for t, k in e
            )

        pops = 0
        while queue:
            _, i, mask = heapq.heappop(queue)
            r = pending.pop((i, mask))
            if i in g.cyclic:
                old = seen.get((i, mask), self.false)
                r = r - old
                if not r:
                    continue
                seen[i, mask] = old | r
            pops += 1
            pc, stack, sy, narr, dep = g.nodes[i]
            op = m.p[pc] if pc >= 0 else None
            if narr or pc == -2 or (pc >= 0 and op[0] == q.MENU and sy):
                rels[mask] = rels.get(mask, self.false) | r.exists(self.cube(g.live[i]))
            if pc < 0:
                continue
            code = op[0]
            adj = g.adj[i]

            def send(j, r, newmask):
                add(j, newmask, r.exists(self.cube(g.live[i] & ~g.live[j])))

            if code == q.TEST:
                yes, no = self.guard(r, expr(op[2], mask))
                send(adj[0], yes, mask)
                send(adj[1], no, mask)
                continue
            k = op[1]
            newmask = mask
            if code in (q.MENU, q.DIALOG, q.SKILL):
                sc = m.op_scene[pc]
                site = (dep, sc, pc - m.scene_start[sc])
                count = op[2] if code == q.MENU else 2
                witness = r.exists(self.cube(g.live[i] | (mask << N)))
                prev = visits.get(site, (self.false, 0))[0]
                visits[site] = (prev | witness, count if adj else 0)
                if not adj:
                    continue
            j = adj[0]
            if (g.live[j] | m.all_g) >> k & 1:
                if m.all_g >> k & 1:
                    newmask |= 1 << k
                    k += N
                if code == q.SET:
                    r = self.assign(r, k, expr(op[2], mask))
                else:
                    vals = range(count) if code != q.NAME else [int(op[3])]
                    choices = self.false
                    for v in vals:
                        choices = choices | self.literal(k, v)
                    r = r.exists(self.cube(1 << k)) & choices
            send(j, r, newmask)
        print(
            "compiled",
            pops,
            "control/mask visits",
            len(rels),
            "return relations",
            len(visits),
            "candidate sites",
            flush=True,
        )
        return rels, visits

    def run(self, output, source_lines):
        m, g = self.m, self.g
        rels, visits = self.compile()
        lib = self.d.lib
        pair = C.c_void_p(lib.bdd_newpair())
        for k in slotbits(m.all_g):
            for new, old in zip(self.bits[k + self.N], self.bits[k]):
                lib.bdd_setpair(pair, new, old)
            # Input labels retain the same code as computed output labels.
            for v in self.values[k + self.N]:
                self.literal(k, v)
            assert list(self.values[k + self.N]) == list(self.values[k])
        valid = self.true
        for k, domain in self.input_domains.items():
            vs = self.false
            for v in domain:
                vs = vs | self.literal(k, v)
            valid = valid & vs
        titles = self.zero(m.all_g)

        def image(r, mask, relation):
            n = lib.bdd_appex(r.n, relation.n, 0, self.cube(mask).n)
            tmp = self.d.ref(n)
            return self.d.ref(lib.bdd_replace(tmp.n, pair))

        @functools.lru_cache(None)
        def same(k):
            out = self.true
            for a, b in zip(self.bits[k], self.bits[k + self.N]):
                out = out & self.d.ref(
                    lib.bdd_apply(self.positive[a].n, self.positive[b].n, 6)
                )
            return out

        # Partition related updates. Add explicit identity only for slots
        # absent from one member of a partition; all other slots keep an implicit frame.
        families = []
        for mask in sorted(rels, key=int.bit_count, reverse=True):
            if not any(mask & ~u == 0 for u in families):
                families.append(mask)
        print("maximal masks", len(families), flush=True)
        merged = {}
        for mask, r in rels.items():
            u = min((u for u in families if mask & ~u == 0), key=int.bit_count)
            for k in slotbits(u & ~mask):
                r = r & same(k)
            merged[u] = merged.get(u, self.false) | r
        # Fold the sequential title promotions into each return relation. A
        # missing output slot has the same value as its input (implicit frame).
        rels = {}
        for mask, r in merged.items():
            for k, v, e in m.promotions:
                if not mask >> k & 1:
                    r = r & same(k)
                    mask |= 1 << k
                test = tuple(
                    (t, x + self.N if t == q.READ and mask >> x & 1 else x)
                    for t, x in e
                )
                yes, no = self.guard(r, test)
                r = no | (
                    yes.exists(self.cube(1 << (k + self.N)))
                    & self.literal(k + self.N, v)
                )
            rels[mask] = rels.get(mask, self.false) | r
        print(
            "grouped",
            len(rels),
            "relations; total diagram nodes",
            sum(lib.bdd_nodecount(r.n) for r in rels.values()),
            flush=True,
        )
        rounds = 0
        started = time.monotonic()
        while True:
            rounds += 1
            old = titles
            ends = self.false
            for mask, rel in sorted(
                rels.items(), key=lambda item: (item[0].bit_count(), item[0])
            ):
                r = image(titles, mask, rel)
                if r - valid:
                    raise RuntimeError(
                        ("reachable title outside compiled input domain", rounds, mask)
                    )
                if g.depth is None:
                    titles = titles | r
                else:
                    ends = ends | r
            print(
                "sweep",
                rounds,
                "title BDD nodes",
                lib.bdd_nodecount(titles.n),
                "elapsed",
                round(time.monotonic() - started, 2),
                flush=True,
            )
            if g.depth is not None or old.n == titles.n:
                break
        for site, (pred, count) in visits.items():
            if titles & pred:
                self.sites.add(site)
                self.options.update((*site, v) for v in range(count))
        final = ends if g.depth is not None else titles
        # Count exact satisfying assignments over global bits (all other bits are free).
        vars = sorted(i for k in slotbits(m.all_g) for i in self.bits[k])
        ranks = {v: i for i, v in enumerate(vars)}

        @functools.lru_cache(None)
        def countbdd(n):
            if n <= 1:
                return len(vars), n
            pos = ranks[self.d.lib.bdd_var(n)]
            a, x = countbdd(self.d.lib.bdd_low(n))
            b, y = countbdd(self.d.lib.bdd_high(n))
            return pos, (x << (a - pos - 1)) + (y << (b - pos - 1))

        # Serialize shared BDD nodes once. IDs 0 and 1 are Boolean terminals;
        # subsequent rows contain (bit, false child, true child).
        rows = []
        ids = {0: 0, 1: 1}

        def save(n):
            if n not in ids:
                lo = save(lib.bdd_low(n))
                hi = save(lib.bdd_high(n))
                ids[n] = len(rows) + 2
                rows.append((lib.bdd_var(n), lo, hi))
            return ids[n]

        title_root = save(final.n)
        decisions = []
        for site, (pred, count) in sorted(visits.items()):
            if site not in self.sites:
                continue
            dep, sc, pc = site
            addr = m.scene_start[sc] + pc
            op = m.p[addr]
            eligible = pred & titles
            pos, num_for_site = countbdd(eligible.n)
            decisions.append(
                dict(
                    depth=dep if g.depth is not None else None,
                    scene=sc,
                    pc=pc,
                    line=source_lines[addr],
                    kind={q.MENU: "menu", q.DIALOG: "dialog", q.SKILL: "skill"}[op[0]],
                    options=list(range(count)),
                    starting_title_count=num_for_site << pos,
                    guard_root=save(pred.n),
                )
            )
        relation_rows = [
            dict(written=[m.slot_labels[k] for k in slotbits(mask)], root=save(r.n))
            for mask, r in rels.items()
        ]
        encoding = {
            m.slot_labels[k]: dict(
                input_bits=self.bits[k],
                output_bits=self.bits[k + self.N],
                values=list(self.values[k]),
            )
            for k in slotbits(m.all_g)
        }
        with gzip.open(output.with_suffix(".bdd.json.gz"), "wt", encoding="utf-8") as f:
            json.dump(
                dict(
                    encoding=encoding,
                    title_root=title_root,
                    nodes=rows,
                    returns=relation_rows,
                ),
                f,
                separators=(",", ":"),
            )
        pos, num = countbdd(final.n)
        result = dict(
            model=m.sha256,
            status="bounded" if g.depth is not None else "closed",
            depth=g.depth,
            rounds=rounds,
            title_count=num << pos,
            site_count=len(self.sites),
            option_count=len(self.options),
            decisions=decisions,
        )
        output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print("saved", output, "titles", num << pos, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("model", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--depth", type=int)
    p.add_argument("--lib", default="libbdd.so.0")
    a = p.parse_args()
    m = q.load_model(a.model)
    g = Graph(m, a.depth)
    print("control locations", len(g.nodes), flush=True)
    source_lines = [
        int(line.split()[0])
        for line in a.model.read_text().splitlines()
        if line[:1].isdigit()
    ]
    Solver(m, g, a.lib).run(a.output, source_lines)
