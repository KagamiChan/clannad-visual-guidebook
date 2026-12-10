"""Synthesize framed school-to-title certificates from the compiled program.

Run python -B tools/segment_search.py from a checkout with Python 3.10+
and Lake. The search omits backward CFG edges; an exhausted slice is a
search failure. Only Lean certifies a path.
"""
from pathlib import Path
import subprocess
import sys

import quotient_explorer as q
from symbolic_reachability import Graph


def reads(expr):
    return sum(1 << k for k in {k for t, k in expr if t == q.READ})


def search(model, graph, goal, initial):
    """Slice the acyclic forward CFG to the goal before exploring choices."""
    live = [0] * len(graph.nodes)
    representative = [-1] * len(graph.nodes)
    success = -2
    for i in sorted(graph.rank, key=graph.rank.get, reverse=True):
        pc = graph.nodes[i][0]
        if pc < 0:
            continue
        op = model.p[pc]
        if goal(i):
            representative[i] = success
            continue
        edges = graph.adj[i]
        labels = [representative[j] if graph.rank[j] > graph.rank[i] else -1 for j in edges]
        bits = 0
        for j, label in zip(edges, labels):
            if label != -1:
                bits |= live[j]
        if not labels or all(v == -1 for v in labels):
            continue
        label = labels[0]
        if op[0] == q.TEST:
            if labels[0] != labels[1]:
                bits |= reads(op[2])
                label = i
        elif bits & (1 << op[1]):
            bits &= ~(1 << op[1])
            if op[0] == q.SET:
                bits |= reads(op[2])
            label = i
        live[i], representative[i] = bits, label

    failed = set()
    route = []

    def visit(i, regs):
        if representative[i] == -1:
            return False
        pc = graph.nodes[i][0]
        op = model.p[pc]
        if goal(i):
            return True
        key = i, tuple((k, v) for k, v in sorted(regs.items()) if live[i] >> k & 1)
        if key in failed:
            return False
        failed.add(key)
        edges = graph.adj[i]
        if op[0] == q.TEST:
            j = edges[int(not q.ev(op[2], regs))]
            return graph.rank[j] > graph.rank[i] and visit(j, regs)
        j = edges[0]
        if graph.rank[j] <= graph.rank[i]:
            return False
        choice = op[0] in (q.MENU, q.DIALOG)
        if choice:
            values = range(op[2] if op[0] == q.MENU else 2)
        else:
            values = [q.ev(op[2], regs) if op[0] == q.SET else int(op[3])]
        for value in values:
            updated = regs.copy()
            q.write(updated, op[1], value)
            if choice:
                route.append(value)
            if visit(j, updated):
                return True
            if choice:
                route.pop()
        return False

    return route if visit(graph.entries[0], initial) else None


def decisions(model, graph, flag, initial):
    write = (q.SET, flag, ((q.LIT, 1),))
    return search(model, graph, lambda i: model.p[graph.nodes[i][0]] == write, initial)


def lean_slot(model, slot):
    label = model.slot_labels[slot]
    bank = "address" if label[0] == "d" else label[0]
    return f"⟨.{bank},{label[1:]}⟩"


def lean_store(model, items):
    return "[" + ",".join(f"({lean_slot(model, k)},{v})" for k, v in items) + "]"


class Execution:
    def __init__(self, model, rooms, initial):
        self.model = model
        self.rooms = rooms
        self.regs = initial.copy()
        self.required = {}
        self.writes = {}
        self.parts = []
        self.pc = model.scene_start[model.entries[0][0]]
        self.stack = []
        self.enabled = True
        self.last_disable = None
        assert self.eval(model.entries[0][1])

    def eval(self, expr):
        for tag, k in expr:
            if tag == q.READ and self.model.slot_banks[k] == 0 and k not in self.writes:
                self.required[k] = self.regs.get(k, 0)
        return q.ev(expr, self.regs)

    def write(self, k, value):
        self.regs.pop(k, None)
        if value:
            self.regs[k] = value
        if self.model.slot_banks[k] == 0:
            self.writes[k] = None

    def record(self, word):
        scene = self.model.op_scene[self.pc]
        if not self.parts or self.parts[-1][0] != scene:
            self.parts.append((scene, []))
        words = self.parts[-1][1]
        if word == "a1" and words and words[-1].startswith("a"):
            words[-1] = "a" + str(int(words[-1][1:]) + 1)
        else:
            words.append(word)

    def play(self, route, flag=None, stop=None):
        m = self.model
        choices = iter(route)
        attained = False
        for _ in range(100000):
            pc = self.pc
            if pc == stop:
                return
            op = m.p[pc]
            code = op[0]
            if attained and self.enabled and code in (q.NAR, q.MENU):
                self.record("i")
                break
            word = "a1"
            if code in (q.MENU, q.DIALOG):
                value = next(choices, 0)
                word = f"c{value}" if code == q.MENU else ("y" if value else "f")
                self.write(op[1], value)
            elif code == q.SET:
                self.write(op[1], self.eval(op[2]))
                attained |= op[1] == flag and self.regs.get(flag) == 1
            elif code == q.NAME:
                self.write(op[1], int(op[3]))
            elif code == q.SYS:
                self.enabled = op[1]
                if not self.enabled:
                    self.last_disable = pc
            elif code == q.NAR and self.rooms[pc]:
                word = f"n{self.rooms[pc]}"
            self.record(word)
            if code == q.TITLE or (code == q.RET and not self.stack):
                break
            if code == q.RET:
                self.pc = self.stack.pop()
            elif code == q.CALL:
                self.stack.append(pc + 1)
                self.pc = m.fwd[pc][0]
            elif code == q.TEST:
                self.pc = m.fwd[pc][int(not self.eval(op[2]))]
            elif code == q.NAR:
                self.pc += max(1, self.rooms[pc])
            else:
                self.pc = m.fwd[pc][0]
        else:
            raise ValueError("no first return")
        self.pc = None
        self.stack = []
        self.enabled = True
        self.regs = {k: v for k, v in self.regs.items() if m.slot_banks[k] == 0}
        for k, mode, guard in m.promotions:
            if self.eval(guard):
                self.write(k, mode)


def synthesize(model, rooms):
    graph = Graph(model, None)
    entry_guard = model.entries[1][1]
    mode, _, guard = next(rule for rule in model.promotions
                          if q.ev(entry_guard, {rule[0]: rule[1]}))
    flags = sorted({slot for tag, slot in guard if tag == q.READ and slot != mode})
    current = {}
    while not q.ev(entry_guard, current):
        for flag in flags:
            if current.get(flag) == 1:
                continue
            route = decisions(model, graph, flag, current)
            if route is not None:
                run = Execution(model, rooms, current)
                run.play(route, flag)
                assert run.regs.get(flag) == 1
                current = run.regs
                yield model.slot_labels[flag], run, route, flag
                break
        else:
            raise ValueError("no path to the remaining promotion writes")


def scene_parts(trace, views, lines, enter):
    parts = [".enter 0"] if enter else []
    for scene, words in trace:
        if scene not in views:
            lines.append(f"private def view{scene} : SceneView program := SceneView.ofFind {scene} scene{scene} rfl")
            views.add(scene)
        batch = " ".join(words)
        parts.append(f'.scene view{scene} (batch! "{batch}")')
    return parts


def generate(path, target):
    m = q.load_model(path)
    rooms = [int(t[2]) if t[1] == "nar" else 0 for row in path.read_text().splitlines()
             if (t := row.split()) and t[0].isdigit()]
    lines = ["-- Generated by tools/segment_search.py from ExportModel.lean narration-room.",
             "import Clannad.Segment", "import Clannad.BatchSyntax", "import Clannad.Generated.Program",
             "namespace Clannad.Generated.Unlock", "open Segment", "set_option maxRecDepth 100000",
             "set_option maxHeartbeats 0", "set_option Elab.async false"]
    views = set()
    segments = []
    fresh = {}
    marked = set()
    for name, run, route, flag in synthesize(m, rooms):
        for k, v in run.required.items():
            if k not in marked:
                fresh[k] = v
        marked.update(run.writes)
        # Recompute the reference using only the declared input cells.
        required = list(run.required.items())
        simulated = Execution(m, rooms, {k: v for k, v in reversed(required) if v})
        simulated.play(route, flag)
        assert simulated.parts == run.parts
        parts = scene_parts(simulated.parts, views, lines, enter=True)
        regs = lean_store(m, reversed(simulated.regs.items()))
        writes = ",".join(lean_slot(m, k) for k in reversed(simulated.writes))
        lines += [f"private def {name}Input : Store := {lean_store(m, required)}",
                  f"private def {name}Parts : List (Part program) := [" + ",\n  ".join(parts) + "]",
                  f"private def {name}Exit : Snapshot := ⟨{{regs := {regs}}},[{writes}]⟩",
                  f"def {name} : Certified program := ⟨{name}Input,{name}Exit,fun _ a =>",
                  f"  checked (parts := {name}Parts) a (by decide +kernel)⟩"]
        segments.append(name)
        print(name, len(required), len(simulated.parts), flush=True)
    lines += [f"def inputs : Store := {lean_store(m, fresh.items())}",
              "def segments : List (Certified program) := [" + ",".join(segments) + "]",
              "end Clannad.Generated.Unlock"]
    target.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def export_model(formal):
    subprocess.run(["lake", "build", "Clannad.Presentation", "Clannad.Replay"], cwd=formal, check=True)
    stream = formal / ".lake/segment-model.stream"
    with stream.open("wb") as output:
        subprocess.run(["lake", "env", "lean", "--run", "ExportModel.lean", "narration-room"],
                       cwd=formal, stdout=output, check=True)
    return stream


if __name__ == "__main__":
    sys.setrecursionlimit(30000)
    formal = Path(__file__).resolve().parents[1] / "formal"
    generate(export_model(formal), formal / "Clannad/Generated/Unlock.lean")
