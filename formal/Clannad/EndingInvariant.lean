import Clannad.EndingFlow

namespace Clannad.Ending

structure Band where
  lo : Nat
  hi : Nat
  signatures : List Store
  deriving Inhabited, Repr

structure Context where
  scene : Nat
  stack : Control
  bands : List Band
  deriving Inhabited, Repr

def Band.inside (b : Band) (pc : Nat) := b.lo ≤ pc && pc < b.hi

def Band.accept (b : Band) (pc : Nat) (sig : Store) :=
  b.inside pc && b.signatures.contains sig

def admits (table : List Context) : AbstractState → Bool
  | ([],_) => true
  | (c::stack,sig) => table.any fun row =>
    row.scene == c.scene && row.stack == stack && row.bands.any (·.accept c.pc sig)

/-- The source projection keeps Kyou's flag independent of the Yukine prologues:
their unconditional jump skips both optional monologues. -/
def seven (sig : Store) := Id.run do
  let f := fun n => sig.read ⟨.f,n⟩
  let observed := [f 314,f 512,f 513,f 307,f 321]
  return [[0,0,0,0,0],[1,0,0,0,0],[0,0,0,1,0],[1,0,0,1,0],[0,0,0,0,1],
    [0,1,0,0,0],[0,1,0,1,0],[0,0,1,0,0],[0,0,1,1,0]].contains observed

def localAccept (table : List Context) (row : Context) (band : Band) (sig : Store) :
    AbstractState → Bool
  | (pos :: stack,next) => (pos.scene == row.scene && stack == row.stack && band.inside pos.pc && next == sig) ||
      admits table (pos :: stack,next)
  | ([],_) => true

private theorem local_sound (hr : row ∈ table) (hb : band ∈ row.bands) (hs : sig ∈ band.signatures)
    (ok : localAccept table row band sig x = true) : admits table x = true := by
  obtain ⟨ctl,st⟩ := x
  cases ctl with
  | nil => rfl
  | cons pos stack =>
    simp only [localAccept,Bool.or_eq_true,Bool.and_eq_true,beq_iff_eq] at ok
    rcases ok with ⟨⟨⟨id,stk⟩,inside⟩,rfl⟩ | yes
    · simp only [admits,List.any_eq_true,Bool.and_eq_true,beq_iff_eq]
      exact ⟨row,hr,⟨id.symm,stk.symm⟩,band,hb,by simp [Band.accept,inside,hs]⟩
    · exact yes

def checkAt (marked : Nat → Bool) (table : List Context) (row : Context)
    (code : Code) (band : Band) (pc : Nat) : Bool :=
  match code.fetch pc with
  | none => true
  | some ins => band.signatures.all fun sig =>
    (successors marked ⟨row.scene,pc⟩ row.stack sig ins.op).any (·.all (localAccept table row band sig))

def checkRow (p : Program) (marked : Nat → Bool) (table : List Context) (row : Context) : Bool :=
  (p.sceneList.find? (·.id == row.scene)).any fun sc => row.bands.all fun band =>
    (row.scene != 444 || band.signatures.all seven) &&
    (List.range' band.lo (band.hi-band.lo)).all (checkAt marked table row sc.stream band)

def harmless (marked : Nat → Bool) : Op → Bool
  | .set r _ | .menu r _ | .nameCheck r .. | .dialog r | .skillInput r => !relevant r
  | .jump id _ | .call id _ => !marked id
  | _ => true

def clean (p : Program) (marked : Nat → Bool) := p.sceneList.all fun sc =>
  marked sc.id || sc.stream.checkExplicit (fun i => harmless marked i.op)

private theorem harmless_successors (quiet : marked c.scene = false) (h : harmless marked op = true) :
    ∃ out, successors marked c stack sig op = some out ∧ ∀ x ∈ out, x = (stack,sig) := by
  cases op <;> simp_all [harmless, successors, keep]
  split <;> simp

private theorem preserved {p : Program} (purity : clean p marked = true)
    (closed : ∀ row ∈ table, checkRow p marked table row = true)
    (old : admits table (keep marked c (frames marked s.stack),signature s.regs) = true)
    (ins : p.fetch c = some i) (ok : execute p s c i.op a = some t) (active : t.cursor = some d) :
    admits table (keep marked d (frames marked t.stack),signature t.regs) = true := by
  unfold Program.fetch at ins
  cases findScene : p.sceneList.find? (·.id == c.scene) with
  | none => simp [findScene] at ins
  | some sc =>
    have sid : sc.id = c.scene := eq_of_beq (List.find?_some (p := fun x : Scene => x.id == c.scene) findScene)
    have instr : sc.stream.fetch c.pc = some i := by simpa [findScene] using ins
    cases watched : marked c.scene with
    | false =>
      have checked := List.all_eq_true.mp purity sc (List.mem_of_find?_eq_some findScene)
      simp only [sid,watched,Bool.false_or] at checked
      obtain ⟨out,computed,neutral⟩ := harmless_successors (stack := frames marked s.stack)
        (sig := signature s.regs) watched (Code.checkExplicit_sound checked (fun _ _ => rfl) instr)
      rw [neutral _ (successors_sound ok active computed)]
      simpa [keep,watched] using old
    | true =>
      simp only [keep,watched,if_true,admits,List.any_eq_true,Bool.and_eq_true,beq_iff_eq] at old
      obtain ⟨row,mem,⟨id,stk⟩,band,bmem,hit⟩ := old
      have checked := closed row mem
      simp only [checkRow,id,findScene,Option.any_some,List.all_eq_true,Bool.and_eq_true] at checked
      obtain ⟨_,pcs⟩ := checked band bmem
      simp only [Band.accept,Band.inside,Bool.and_eq_true,decide_eq_true_eq,List.contains_iff_mem] at hit
      have inRange : c.pc ∈ List.range' band.lo (band.hi-band.lo) := by
        apply List.mem_range'.mpr
        exact ⟨c.pc-band.lo,by omega,by simp; omega⟩
      have test := pcs c.pc inRange
      simp only [checkAt,instr,List.all_eq_true] at test
      have run := test (signature s.regs) hit.2
      simp only [id,stk] at run
      cases result : successors marked ⟨c.scene,c.pc⟩ (frames marked s.stack) (signature s.regs) i.op with
      | none => simp [result] at run
      | some out =>
        simp only [result,Option.any_some,List.all_eq_true] at run
        apply local_sound mem bmem hit.2
        simpa only [id,stk] using run _ (successors_sound ok active result)

def holds (table : List Context) (marked : Nat → Bool) (s : State) : Prop :=
  ∀ c ∈ s.cursor, admits table (keep marked c (frames marked s.stack),signature s.regs) = true

private theorem entry_signature (regs : Store) : signature (regs.filter (·.1.bank == .g)) = [] := by
  simp only [signature,List.filter_filter,List.filter_eq_nil_iff]
  intro ⟨r,v⟩ _
  cases r with | mk bank i => cases bank <;> simp [relevant]

theorem stays {p : Program} (purity : clean p marked = true)
    (closed : ∀ row ∈ table, checkRow p marked table row = true)
    (starts : ∀ e ∈ p.entries, admits table (keep marked ⟨e.scene,0⟩ [],[]) = true)
    (h : holds table marked s) (step : Step p s t) : holds table marked t := by
  obtain ⟨a,ok⟩ := step
  intro d active
  cases cur : s.cursor with
  | none =>
    simp only [transition,cur,enterTitle] at ok
    cases a <;> try contradiction
    rename_i j
    cases en : p.entries[j]? with
    | none => simp [en] at ok
    | some e =>
      simp [en, guard] at ok
      split at ok <;> try contradiction
      cases ok
      cases active
      simpa [frames,entry_signature] using starts e (Array.mem_of_getElem? en)
  | some c =>
    cases ins : p.fetch c with
    | none => simp [transition,cur,ins] at ok
    | some i =>
      exact preserved purity closed (h c cur) ins (by simpa [transition,cur,ins] using ok) active

theorem reachable_holds {p : Program} (purity : clean p marked = true)
    (closed : ∀ row ∈ table, checkRow p marked table row = true)
    (starts : ∀ e ∈ p.entries, admits table (keep marked ⟨e.scene,0⟩ [],[]) = true)
    (reach : Reachable p s t) (h : holds table marked s) : holds table marked t := by
  induction reach with
  | refl => exact h
  | cons step _ ih => exact ih (stays purity closed starts h step)

theorem ending_seven {p : Program} (purity : clean p marked = true)
    (closed : ∀ row ∈ table, checkRow p marked table row = true)
    (starts : ∀ e ∈ p.entries, admits table (keep marked ⟨e.scene,0⟩ [],[]) = true)
    (mark : marked 444 = true) (reach : Reachable p { names } t)
    (atEnd : t.cursor = some ⟨444,pc⟩) : seven (signature t.regs) = true := by
  have h := reachable_holds purity closed starts reach (by intro c hc; contradiction) _ atEnd
  simp only [keep,mark,if_true,admits,List.any_eq_true,Bool.and_eq_true,beq_iff_eq] at h
  obtain ⟨row,mem,⟨id,_⟩,band,bmem,hit⟩ := h
  have ch := closed row mem
  cases found : p.sceneList.find? (·.id == row.scene) <;> simp [checkRow, found] at ch
  have part := (ch band bmem).1
  simp [id] at part
  have memSig : signature t.regs ∈ band.signatures := by simpa [Band.accept, Bool.and_eq_true] using (Bool.and_eq_true_iff.mp hit).2
  exact part _ memSig

end Clannad.Ending
