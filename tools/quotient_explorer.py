#!/usr/bin/env python3
"""Explore the generated Lean game model. See the README for local commands.

Both modes use the same SQLite worklist. A key retains the cursor, call stack,
system-menu flag, every global register, and local values that future VM
instructions can read. Each transaction expands one queued state.

Edge labels record entries, choices, answers and interrupts. The advances
column counts deterministic steps. For a narration range, add the offset
within the range to replay a particular interrupt. Run the local regressions
with `python3 tools/quotient_explorer.py selftest`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
import sys
import tempfile
import time
from collections import deque

BANK_OF = {"g": 0, "f": 1, "a": 2, "d": 3}
BANK_NAME = ("g", "f", "a", "d")

SET, TEST, GO, JUMP, CALL, RET, TITLE, NAR, MENU, SYS, EVENT, DIALOG, NAME, SKILL = range(14)

LIT, READ, BIN = 0, 1, 2
BIN_OPS = {
    "+": lambda a, b: a + b,
    "-": lambda a, b: a - b,
    "*": lambda a, b: a * b,
    "=": lambda a, b: int(a == b),
    "!=": lambda a, b: int(a != b),
    "<": lambda a, b: int(a < b),
    ">": lambda a, b: int(a > b),
    "<=": lambda a, b: int(a <= b),
    ">=": lambda a, b: int(a >= b),
    "&": lambda a, b: int(bool(a) and bool(b)),
    "|": lambda a, b: int(bool(a) or bool(b)),
}

SPAN_CUT = 1024  # break long deterministic spans into ordinary queued states
STUCK = -1  # Lean fetch fails: no instruction and no legal successor
CACHE_KIB = 16 * 1024
ENC = lambda value: json.dumps(value, separators=(",", ":"))


class ModelError(Exception):
    pass


class ExplorationError(Exception):
    pass


class Model:
    __slots__ = (
        "sha256",
        "p",
        "scene_start",
        "scene_ids",
        "scene_len",
        "op_scene",
        "narr_room",
        "fwd",
        "may",
        "live",
        "all_g",
        "slot_labels",
        "slot_banks",
        "_slot_ids",
        "entries",
        "promotions",
    )


def _slot(model, token, where):
    if len(token) < 2 or token[0] not in BANK_OF:
        raise ModelError(f"{where}: bad slot {token!r}")
    bank = BANK_OF[token[0]]
    index = int(token[1:])
    key = (bank, index)
    found = model._slot_ids.get(key)  # type: ignore[attr-defined]
    if found is None:
        found = len(model.slot_labels)
        model._slot_ids[key] = found  # type: ignore[attr-defined]
        model.slot_labels.append(f"{BANK_NAME[bank]}{index}")
        model.slot_banks.append(bank)
    return found


def _expr(model, tokens, where):
    out = []
    for token in tokens:
        if token in BIN_OPS:
            out.append((BIN, token))
            continue
        try:
            out.append((LIT, int(token)))
        except ValueError:
            out.append((READ, _slot(model, token, where)))
    return tuple(out)


def load_model(path):
    model = Model()
    model.slot_labels = []
    model.slot_banks = []
    model._slot_ids = {}
    model.p = []
    model.scene_start = {}
    model.scene_ids = []
    model.scene_len = {}
    model.op_scene = []
    model.entries = []
    model.promotions = []
    raw = open(path, "rb").read()
    model.sha256 = hashlib.sha256(raw).hexdigest()
    text = raw.decode("utf-8")
    scene = None
    for lineno, line in enumerate(text.splitlines(), 1):
        t = line.split()
        if not t:
            continue
        where = f"{path}:{lineno}"
        if t[0] == "entry":
            model.entries.append((int(t[1]), _expr(model, t[2:], where)))
            continue
        if t[0] == "promotion":
            model.promotions.append(
                (_slot(model, t[1], where), int(t[2]), _expr(model, t[3:], where))
            )
            continue
        if t[0] == "scene":
            scene = int(t[1])
            if scene in model.scene_start:
                raise ModelError(f"{where}: duplicate scene {scene}")
            model.scene_ids.append(scene)
            model.scene_start[scene] = len(model.p)
            continue
        if scene is None:
            raise ModelError(f"{where}: instruction outside a scene")
        if len(t) < 2:
            raise ModelError(f"{where}: incomplete instruction")
        opname = t[1]
        if opname == "set":
            op = (SET, _slot(model, t[2], where), _expr(model, t[3:], where))
        elif opname == "test":
            op = (TEST, int(t[2]), _expr(model, t[3:], where))
        elif opname == "go":
            op = (GO, int(t[2]))
        elif opname == "jump":
            op = (JUMP, int(t[2]), int(t[3]))
        elif opname == "call":
            op = (CALL, int(t[2]), int(t[3]))
        elif opname == "ret":
            op = (RET,)
        elif opname in ("title", "returnmenu"):
            op = (TITLE,)
        elif opname == "nar":
            op = (NAR,)
        elif opname == "menu":
            op = (MENU, _slot(model, t[2], where), int(t[3]))
        elif opname == "sys":
            op = (SYS, t[2] == "true")
        elif opname == "event":
            op = (EVENT,)
        elif opname == "dialog":
            op = (DIALOG, _slot(model, t[2], where))
        elif opname == "name":
            op = (NAME, _slot(model, t[2], where), int(t[3]), t[4] == "true")
        elif opname == "skill":
            op = (SKILL, _slot(model, t[2], where))
        else:
            raise ModelError(f"{where}: unknown opcode {opname!r}")
        model.p.append(op)
        model.op_scene.append(scene)

    if not model.entries:
        raise ModelError("model has no entries")
    for scene_id, _ in model.entries:
        if scene_id not in model.scene_start:
            raise ModelError(f"entry references missing scene {scene_id}")
    n = len(model.p)
    for index, scene_id in enumerate(model.scene_ids):
        end = model.scene_start[model.scene_ids[index + 1]] if index + 1 < len(model.scene_ids) else n
        model.scene_len[scene_id] = end - model.scene_start[scene_id]
    for op in model.p:
        if op[0] in (JUMP, CALL) and op[1] not in model.scene_start:
            raise ModelError(f"branch references missing scene {op[1]}")
    _analyse(model)
    return model


def _analyse(model):
    p = model.p
    n = len(p)
    start = model.scene_start
    scene_of = model.op_scene
    all_g = 0
    for sid, bank in enumerate(model.slot_banks):
        if bank == 0:
            all_g |= 1 << sid
    model.all_g = all_g

    def reads(expr):
        bits = 0
        for tag, value in expr:
            if tag == READ:
                bits |= 1 << value
        return bits

    def target(scene, pc):
        return STUCK if pc < 0 or pc >= model.scene_len[scene] else start[scene] + pc

    fwd = [()] * n
    may = [False] * n
    pred = [[] for _ in range(n)]
    kills = [0] * n
    local = [0] * n
    for i, op in enumerate(p):
        code = op[0]
        sc = scene_of[i]
        nexts = (i + 1,) if i + 1 < n and scene_of[i + 1] == sc else ()
        if code in (RET, TITLE):
            nexts = ()
        if code == RET:
            may[i] = True
        if code == TEST:
            nexts += (target(sc, op[1]),)
            local[i] = reads(op[2])
        elif code == GO:
            nexts = (target(sc, op[1]),)
        elif code == JUMP:
            nexts = (target(op[1], op[2]),)
        elif code == CALL:
            fall = i + 1 if i + 1 < n and scene_of[i + 1] == sc else STUCK
            nexts = (target(op[1], op[2]), fall)
        if code in (MENU, DIALOG, SKILL, SET, NAME):
            kills[i] = 1 << op[1]
        if code == SET:
            local[i] = reads(op[2])
        fwd[i] = nexts
        for j in nexts:
            if j != STUCK:
                pred[j].append(i)

    work = deque(i for i in range(n) if may[i])
    while work:
        j = work.popleft()
        for k in pred[j]:
            if may[k]:
                continue
            adj = fwd[k]
            returns = [x != STUCK and may[x] for x in adj]
            ret = all(returns) if p[k][0] == CALL else any(returns)
            if ret:
                may[k] = True
                work.append(k)

    live = [local[i] | all_g for i in range(n)]
    work = deque(reversed(range(n)))
    pending = set(work)
    while work:
        i = work.popleft()
        pending.discard(i)
        adj = fwd[i]
        if p[i][0] == CALL:
            if adj[0] == STUCK or not may[adj[0]]:
                adj = adj[:1]
        out = 0
        for j in adj:
            if j != STUCK:
                out |= live[j]
        new = live[i] | (out & ~kills[i])
        if new != live[i]:
            live[i] = new
            for k in pred[i]:
                if k not in pending:
                    pending.add(k)
                    work.append(k)

    room = [0] * n
    for i in range(n - 1, -1, -1):
        if p[i][0] == NAR:
            same = i + 1 < n and scene_of[i + 1] == scene_of[i]
            room[i] = 1 + (room[i + 1] if same else 0)
    model.fwd = fwd
    model.may = may
    model.live = live
    model.narr_room = room


def ev(expr, regs):
    stack = []
    for tag, value in expr:
        if tag == LIT:
            stack.append(value)
        elif tag == READ:
            stack.append(regs.get(value, 0))
        else:
            b = stack.pop()
            a = stack.pop()
            stack.append(BIN_OPS[value](a, b))
    return stack[0]


def write(regs, slot, value):
    if value:
        regs[slot] = value
    else:
        regs.pop(slot, None)


def title(regs, model):
    g = {slot: value for slot, value in regs.items() if model.slot_banks[slot] == 0}
    for slot, mode, guard in model.promotions:
        if ev(guard, g):
            write(g, slot, mode)
    return tuple(sorted(g.items()))


def mask_at(model, pc, stack):
    mask = model.live[pc]
    if model.may[pc]:
        for addr in reversed(stack):
            if addr == STUCK or addr < 0 or addr >= len(model.p):
                break
            mask |= model.live[addr]
            if not model.may[addr]:
                break
    return mask


def _regs_key(model, pc, stack, regs):
    mask = mask_at(model, pc, stack)
    return tuple((slot, value) for slot, value in sorted(regs.items()) if (1 << slot) & mask)


def state_key(model, pc, stack, sy, regs, depth):
    sc = model.op_scene[pc]
    local = pc - model.scene_start[sc]
    return ENC(["S", depth, sc, local, stack, int(sy), _regs_key(model, pc, stack, regs)])


def site_key(model, pc, stack, sy, regs, depth):
    sc = model.op_scene[pc]
    local = pc - model.scene_start[sc]
    return ENC(["D", depth, sc, local, stack, int(sy), _regs_key(model, pc, stack, regs)])


def title_key(regs):
    return ENC(["T", regs])


# ---------------------------------------------------------------------------
# SQLite store
# ---------------------------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nodes (
  key TEXT PRIMARY KEY, kind TEXT NOT NULL, state TEXT NOT NULL, depth INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS frontier (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS edges (
  src TEXT NOT NULL, label TEXT NOT NULL, dst TEXT NOT NULL,
  advances INTEGER NOT NULL, PRIMARY KEY (src, label, dst, advances)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sites (
  depth INTEGER NOT NULL, scene INTEGER NOT NULL, pc INTEGER NOT NULL,
  PRIMARY KEY (depth, scene, pc)
);
CREATE TABLE IF NOT EXISTS options (
  depth INTEGER NOT NULL, scene INTEGER NOT NULL, pc INTEGER NOT NULL, val INTEGER NOT NULL,
  PRIMARY KEY (depth, scene, pc, val)
);
CREATE TABLE IF NOT EXISTS titles (key TEXT PRIMARY KEY);
"""


class Store:
    __slots__ = ("conn",)

    def __init__(self, path, cache_kib=CACHE_KIB):
        self.conn = sqlite3.connect(path, isolation_level=None, timeout=60)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.execute("PRAGMA temp_store=FILE")
        self.conn.execute(f"PRAGMA cache_size=-{cache_kib}")
        self.conn.executescript(SCHEMA)

    def meta(self, key, value=None):
        if value is None:
            row = self.conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
            return None if row is None else row[0]
        self.conn.execute("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", (key, value))

    def insert_node(self, key, kind, state, depth):
        cur = self.conn.execute(
            "INSERT OR IGNORE INTO nodes(key,kind,state,depth) VALUES(?,?,?,?)",
            (key, kind, ENC(state), depth),
        )
        return cur.rowcount == 1

    def enqueue(self, key):
        self.conn.execute("INSERT OR IGNORE INTO frontier(key) VALUES(?)", (key,))

    def edge(self, src, label, dst, advances):
        self.conn.execute(
            "INSERT OR IGNORE INTO edges(src,label,dst,advances) VALUES(?,?,?,?)",
            (src, label, dst, advances),
        )

    def site(self, depth, scene, pc):
        self.conn.execute(
            "INSERT OR IGNORE INTO sites(depth,scene,pc) VALUES(?,?,?)", (depth, scene, pc)
        )

    def option(self, depth, scene, pc, val):
        self.conn.execute(
            "INSERT OR IGNORE INTO options(depth,scene,pc,val) VALUES(?,?,?,?)",
            (depth, scene, pc, val),
        )

    def title(self, key):
        self.conn.execute("INSERT OR IGNORE INTO titles(key) VALUES(?)", (key,))

    def pop(self):
        row = self.conn.execute("SELECT seq,key FROM frontier ORDER BY seq LIMIT 1").fetchone()
        return row

    def counts(self):
        one = lambda sql: self.conn.execute(sql).fetchone()[0]
        return {
            "nodes": one("SELECT COUNT(*) FROM nodes"),
            "edges": one("SELECT COUNT(*) FROM edges"),
            "frontier": one("SELECT COUNT(*) FROM frontier"),
            "sites": one("SELECT COUNT(*) FROM sites"),
            "options": one("SELECT COUNT(*) FROM options"),
            "titles": one("SELECT COUNT(*) FROM titles"),
        }


def peak_mb():
    import resource

    value = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return value / (1024 * 1024 if sys.platform == "darwin" else 1024)


# ---------------------------------------------------------------------------
# One worklist for bounded and natural closure
# ---------------------------------------------------------------------------


def _expand_state(store, model, key, state, bounded, max_depth):
    pc, stack, sy, regs, depth = state
    advances = 0
    key_depth = depth if bounded else 0
    last = len(model.p)

    def after(step, scene):
        nxt = step
        return nxt if nxt < last and model.op_scene[nxt] == scene else STUCK

    def terminal(scene, target_pc, advances):
        tk = ENC(["K", scene, target_pc])
        store.insert_node(tk, "terminal", [scene, target_pc], 0)
        store.edge(key, f"terminal:{scene}:{target_pc}", tk, advances)

    while True:
        if pc == STUCK or pc < 0 or pc >= len(model.p):
            raise ExplorationError("internal stuck cursor")
        if advances >= SPAN_CUT:
            nk = state_key(model, pc, stack, sy, regs, key_depth)
            new = store.insert_node(
                nk, "state", [pc, list(stack), int(sy), sorted(regs.items()), key_depth], key_depth
            )
            store.edge(key, f"adv:{advances}", nk, advances)
            if new:
                store.enqueue(nk)
            return
        op = model.p[pc]
        code = op[0]
        sc = model.op_scene[pc]
        local_pc = pc - model.scene_start[sc]

        if code == NAR:
            room = model.narr_room[pc]
            end = local_pc + room - 1
            if sy:
                regs_title = title(regs, model)
                tk = title_key(regs_title)
                new = store.insert_node(tk, "title", list(regs_title), 0)
                store.title(tk)
                if not bounded and new:
                    store.enqueue(tk)
                store.edge(key, f"nar:{sc}:{local_pc}-{end};len:{room}", tk, advances)
            nxt = after(pc + room, sc)
            if nxt == STUCK:
                terminal(sc, local_pc + room, advances + room)
                return
            pc = nxt
            advances += room
            continue

        if code in (MENU, DIALOG, SKILL):
            sk = site_key(model, pc, stack, sy, regs, key_depth)
            store.site(key_depth, sc, local_pc)
            new = store.insert_node(
                sk, "site", [sc, local_pc, list(stack), int(sy), key_depth], key_depth
            )
            store.edge(key, f"adv:{advances}", sk, advances)
            if not new:
                return
            if code == MENU and sy:
                regs_title = title(regs, model)
                tk = title_key(regs_title)
                new_title = store.insert_node(tk, "title", list(regs_title), 0)
                store.title(tk)
                if not bounded and new_title:
                    store.enqueue(tk)
                store.edge(sk, "interrupt", tk, 0)
            if bounded and depth >= max_depth:
                return
            child_depth = depth + 1 if bounded else 0
            child_pc = after(pc + 1, sc)
            if child_pc == STUCK:
                tk = ENC(["K", sc, local_pc + 1])
                store.insert_node(tk, "terminal", [sc, local_pc + 1], 0)
                for val in range(op[2] if code == MENU else 2):
                    label = f"choose:{val}" if code == MENU else f"answer:{val}"
                    store.edge(sk, label, tk, 0)
                return
            for val in range(op[2] if code == MENU else 2):
                store.option(key_depth, sc, local_pc, val)
                child = dict(regs)
                write(child, op[1], val)
                ck = state_key(model, child_pc, stack, sy, child, child_depth)
                child_new = store.insert_node(
                    ck, "state", [child_pc, list(stack), int(sy), sorted(child.items()), child_depth],
                    child_depth,
                )
                label = f"choose:{val}" if code == MENU else f"answer:{val}"
                store.edge(sk, label, ck, 0)
                if child_new:
                    store.enqueue(ck)
            return

        if code == TITLE or (code == RET and not stack):
            advances += 1
            regs_title = title(regs, model)
            tk = title_key(regs_title)
            new = store.insert_node(tk, "title", list(regs_title), 0)
            store.title(tk)
            if not bounded and new:
                store.enqueue(tk)
            store.edge(key, f"adv:{advances}", tk, advances)
            return

        if code == RET:
            pc = stack[-1]
            stack = stack[:-1]
            advances += 1
            continue
        if code == CALL:
            stack = stack + (after(pc + 1, sc),)
            pc = model.fwd[pc][0]
            if pc == STUCK:
                terminal(op[1], op[2], advances + 1)
                return
            advances += 1
            continue
        if code in (JUMP, GO):
            pc = model.fwd[pc][0]
            if pc == STUCK:
                terminal(op[1] if code == JUMP else sc, op[2] if code == JUMP else op[1],
                         advances + 1)
                return
            advances += 1
            continue
        if code == SET:
            write(regs, op[1], ev(op[2], regs))
            nxt = after(pc + 1, sc)
            if nxt == STUCK:
                terminal(sc, local_pc + 1, advances + 1)
                return
            pc = nxt
            advances += 1
            continue
        if code == TEST:
            if ev(op[2], regs):
                nxt = after(pc + 1, sc)
                if nxt == STUCK:
                    terminal(sc, local_pc + 1, advances + 1)
                    return
                pc = nxt
            else:
                pc = model.fwd[pc][1]
                if pc == STUCK:
                    terminal(sc, op[1], advances + 1)
                    return
            advances += 1
            continue
        if code == SYS:
            sy = op[1]
            nxt = after(pc + 1, sc)
            if nxt == STUCK:
                terminal(sc, local_pc + 1, advances + 1)
                return
            pc = nxt
            advances += 1
            continue
        if code == NAME:
            write(regs, op[1], int(op[3]))
            nxt = after(pc + 1, sc)
            if nxt == STUCK:
                terminal(sc, local_pc + 1, advances + 1)
                return
            pc = nxt
            advances += 1
            continue
        if code == EVENT:
            nxt = after(pc + 1, sc)
            if nxt == STUCK:
                terminal(sc, local_pc + 1, advances + 1)
                return
            pc = nxt
            advances += 1
            continue
        raise ExplorationError(f"unsupported opcode at {sc}:{local_pc}")


def _expand_title(store, model, key, state, bounded):
    if bounded:
        return
    regs = dict(state)
    for index, (scene, guard) in enumerate(model.entries):
        if not ev(guard, regs):
            continue
        child = (model.scene_start[scene], (), True,
                 {slot: value for slot, value in regs.items() if model.slot_banks[slot] == 0})
        ck = state_key(model, child[0], (), True, child[3], 0)
        new = store.insert_node(
            ck, "state", [child[0], [], 1, sorted(child[3].items()), 0], 0
        )
        store.edge(key, f"enter:{index}", ck, 0)
        if new:
            store.enqueue(ck)


def run(model, db_path, depth=None, cache_kib=CACHE_KIB, max_expansions=None):
    started = time.perf_counter()
    bounded = depth is not None
    mode = "check" if bounded else "explore"
    store = Store(db_path, cache_kib)
    existing = store.meta("model")
    completed = None
    store.conn.execute("BEGIN IMMEDIATE")
    try:
        if existing is None:
            store.meta("model", model.sha256)
            store.meta("mode", mode)
            store.meta("depth", str(depth if bounded else -1))
            store.meta("status", "running")
            if bounded:
                scene, guard = model.entries[0]
                if not ev(guard, {}):
                    raise ExplorationError("entry 0 is disabled")
                state = (model.scene_start[scene], (), True, {}, 0)
                sk = state_key(model, state[0], (), True, {}, 0)
                store.insert_node(sk, "state", [state[0], [], 1, [], 0], 0)
                store.enqueue(sk)
            else:
                tk = title_key(())
                store.insert_node(tk, "title", [], 0)
                store.enqueue(tk)
        else:
            if existing != model.sha256:
                raise ExplorationError("database belongs to a different model")
            if store.meta("mode") != mode:
                raise ExplorationError("database belongs to a different mode")
            if store.meta("depth") != str(depth if bounded else -1):
                raise ExplorationError("database belongs to a different depth")
            completed = store.meta("status")
        store.conn.execute("COMMIT")
    except Exception:
        store.conn.execute("ROLLBACK")
        raise

    if completed in ("closed", "bounded", "error"):
        counts = store.counts()
        reason = store.meta("reason")
        store.conn.close()
        return counts | {
            "status": completed,
            "reason": reason,
            "elapsed": 0.0,
            "peak_mb": peak_mb(),
        }

    status = "running"
    reason = None
    expanded = 0
    try:
        while True:
            store.conn.execute("BEGIN IMMEDIATE")
            try:
                row = store.pop()
                if row is None:
                    store.conn.execute("COMMIT")
                    break
                seq, key = row
                node = store.conn.execute(
                    "SELECT kind,state FROM nodes WHERE key=?", (key,)
                ).fetchone()
                if node is None:
                    raise ExplorationError("frontier key is missing from nodes")
                kind, state_json = node
                state = json.loads(state_json)
                if kind == "state":
                    state = [
                        int(state[0]),
                        tuple(int(x) for x in state[1]),
                        bool(state[2]),
                        {int(slot): value for slot, value in state[3]},
                        int(state[4]),
                    ]
                    _expand_state(store, model, key, state, bounded, depth if bounded else 0)
                elif kind == "title":
                    state = [(int(slot), value) for slot, value in state]
                    _expand_title(store, model, key, state, bounded)
                else:
                    raise ExplorationError(f"unexpected node kind {kind}")
                store.conn.execute("DELETE FROM frontier WHERE seq=?", (seq,))
                store.conn.execute("COMMIT")
            except Exception:
                store.conn.execute("ROLLBACK")
                raise
            expanded += 1
            if max_expansions is not None and expanded >= max_expansions:
                status = "limited"
                reason = "expansion budget"
                break
        if status == "running":
            status = "bounded" if bounded else "closed"
    except ExplorationError as exc:
        status = "error"
        reason = str(exc)
    store.conn.execute("BEGIN IMMEDIATE")
    store.meta("status", status)
    if reason:
        store.meta("reason", reason)
    store.conn.execute("COMMIT")
    counts = store.counts()
    store.conn.close()
    return counts | {
        "status": status,
        "reason": reason,
        "elapsed": time.perf_counter() - started,
        "peak_mb": peak_mb(),
    }


# ---------------------------------------------------------------------------
# Self tests
# ---------------------------------------------------------------------------

SMALL = """\
entry 1 1
scene 1
0 dialog f1
1 test 3 f1 0 =
2 title
3 nar
4 skill f2
5 test 7 f2 0 =
6 title
7 nar
8 menu f0 2
9 test 11 f0 0 =
10 nar
11 title
12 test 14 f0 1 =
13 nar
14 title
"""

COUNTER = """\
entry 1 1
scene 1
0 test 3 g0 4 >=
1 title
2 title
3 menu f0 2
4 test 6 f0 0 =
5 set g0 g0 1 +
6 go 0
7 set g0 g0 1 +
8 go 0
"""

CYCLE = """\
entry 10 1
entry 20 g0
scene 10
1 nar
2 nar
3 menu f1 2
4 set g0 g0 0 =
5 title
scene 20
1 dialog f0
2 call 30 0
3 title
scene 30
1 skill f1
2 ret
"""

SCENE_END = """\
entry 1 1
scene 1
0 dialog f1
1 test 3 f1
2 title
scene 2
0 menu f0 2
1 title
"""

REPEAT = """\
entry 1 1
scene 1
0 nar
1 set f0 f0 1 +
2 test 4 f0 3 <
3 go 0
4 title
"""

GO_LOOP = """\
entry 1 1
scene 1
0 go 0
"""

LONG_SPAN = """\
entry 1 1
scene 1
0 test 3 g0 5000 >=
1 title
2 title
3 set g0 g0 1 +
4 go 0
"""


def _graph(path):
    conn = sqlite3.connect(path)
    nodes = sorted(conn.execute("SELECT kind,key FROM nodes").fetchall())
    edges = sorted(conn.execute("SELECT src,label,dst,advances FROM edges").fetchall())
    conn.close()
    return nodes, edges


def _selftest():
    with tempfile.TemporaryDirectory() as tmp:
        small_path = os.path.join(tmp, "small.stream")
        open(small_path, "w").write(SMALL)
        model = load_model(small_path)
        result = run(model, os.path.join(tmp, "small.sqlite"))
        assert result["status"] == "closed", result
        assert result["sites"] == 3 and result["options"] == 6, result
        assert result["titles"] == 1, result
        assert result["edges"] >= 12, result

        counter_path = os.path.join(tmp, "counter.stream")
        open(counter_path, "w").write(COUNTER)
        model = load_model(counter_path)
        low = run(model, os.path.join(tmp, "low.sqlite"), cache_kib=16)
        high = run(model, os.path.join(tmp, "high.sqlite"), cache_kib=16384)
        assert low["status"] == "closed" and high["status"] == "closed", (low, high)
        assert _graph(os.path.join(tmp, "low.sqlite")) == _graph(os.path.join(tmp, "high.sqlite"))

        cycle_path = os.path.join(tmp, "cycle.stream")
        open(cycle_path, "w").write(CYCLE)
        model = load_model(cycle_path)
        db = os.path.join(tmp, "cycle.sqlite")
        partial = run(model, db, max_expansions=1)
        assert partial["status"] == "limited" and partial["frontier"] > 0, partial
        resumed = run(model, db)
        fresh = run(model, os.path.join(tmp, "cycle-fresh.sqlite"))
        assert resumed["status"] == "closed", resumed
        assert _graph(db) == _graph(os.path.join(tmp, "cycle-fresh.sqlite")), (resumed, fresh)
        conn = sqlite3.connect(db)
        choices = conn.execute(
            "SELECT label,dst FROM edges WHERE label LIKE 'choose:%'"
        ).fetchall()
        conn.close()
        by_dst = {}
        for label, dst in choices:
            by_dst.setdefault(dst, set()).add(label)
        assert any({"choose:0", "choose:1"} <= labels for labels in by_dst.values()), by_dst

        end_path = os.path.join(tmp, "scene-end.stream")
        open(end_path, "w").write(SCENE_END)
        model = load_model(end_path)
        end_db = os.path.join(tmp, "scene-end.sqlite")
        ended = run(model, end_db)
        assert ended["status"] == "closed", ended
        conn = sqlite3.connect(end_db)
        terminals = conn.execute("SELECT COUNT(*) FROM nodes WHERE kind='terminal'").fetchone()[0]
        scene2 = conn.execute("SELECT COUNT(*) FROM sites WHERE scene=2").fetchone()[0]
        conn.close()
        assert terminals == 1 and scene2 == 0, (terminals, scene2)

        repeat_path = os.path.join(tmp, "repeat.stream")
        open(repeat_path, "w").write(REPEAT)
        model = load_model(repeat_path)
        repeat_db = os.path.join(tmp, "repeat.sqlite")
        run(model, repeat_db)
        conn = sqlite3.connect(repeat_db)
        seen = conn.execute(
            "SELECT advances FROM edges WHERE label LIKE 'nar:%'"
        ).fetchall()
        conn.close()
        assert sorted(row[0] for row in seen) == [0, 4, 8], seen

        loop_path = os.path.join(tmp, "go-loop.stream")
        open(loop_path, "w").write(GO_LOOP)
        model = load_model(loop_path)
        loop = run(model, os.path.join(tmp, "go-loop.sqlite"))
        assert loop["status"] == "closed" and loop["nodes"] == 2 and loop["edges"] == 2, loop

        long_path = os.path.join(tmp, "long-span.stream")
        open(long_path, "w").write(LONG_SPAN)
        model = load_model(long_path)
        long_db = os.path.join(tmp, "long-span.sqlite")
        partial = run(model, long_db, max_expansions=2)
        assert partial["status"] == "limited" and partial["frontier"] > 0, partial
        resumed = run(model, long_db)
        fresh = run(model, os.path.join(tmp, "long-span-fresh.sqlite"))
        assert resumed["status"] == "closed", resumed
        assert _graph(long_db) == _graph(os.path.join(tmp, "long-span-fresh.sqlite")), (resumed, fresh)

        print(
            "selftest: ok",
            low["nodes"],
            "nodes",
            low["edges"],
            "edges; long span reopened to",
            resumed["nodes"],
            "nodes",
        )


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Local quotient explorer for the generated Lean game model."
    )
    sub = parser.add_subparsers(dest="command", required=True)
    check = sub.add_parser("check", help="bounded CheckSets oracle")
    check.add_argument("--model", required=True)
    check.add_argument("--depth", type=int, default=12)
    explore = sub.add_parser("explore", help="natural closure from the title")
    explore.add_argument("--model", required=True)
    explore.add_argument("--db", required=True)
    sub.add_parser("selftest")
    args = parser.parse_args(argv)

    if args.command == "selftest":
        _selftest()
        return 0
    try:
        model = load_model(args.model)
        depth = args.depth if args.command == "check" else None
        if args.command == "explore":
            db_path = args.db
        else:
            handle = tempfile.NamedTemporaryFile(prefix="q131-check-", suffix=".sqlite", delete=False)
            handle.close()
            db_path = handle.name
        result = run(model, db_path, depth)
    except (OSError, ModelError, ExplorationError) as exc:
        print(f"status error: {exc}", file=sys.stderr)
        return 2
    print(
        f"model sha256:{model.sha256} scenes={len(model.scene_ids)} ops={len(model.p)} "
        f"entries={len(model.entries)}"
    )
    print(
        f"scope mode={args.command} depth={depth if depth is not None else '-'} "
        f"entry={0 if depth is not None else '-'} names=default keys=quotient db={db_path}"
    )
    print(
        f"sites {result['sites']} options {result['options']} titles {result['titles']} "
        f"nodes {result['nodes']} edges {result['edges']} frontier {result['frontier']}"
    )
    print(
        f"status {result['status']} elapsed {result['elapsed']:.2f}s "
        f"peak-rss {result['peak_mb']:.1f}MB"
    )
    if result.get("reason"):
        print(f"reason {result['reason']}")
    if args.command == "check":
        print(
            f"depth {depth} sites-by-depth {result['sites']} "
            f"options-by-depth {result['options']} titles {result['titles']}"
        )
    return 0 if result["status"] in ("bounded", "closed") else (3 if result["status"] == "limited" else 2)


if __name__ == "__main__":
    raise SystemExit(main())
