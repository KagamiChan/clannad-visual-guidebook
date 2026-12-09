import Clannad.Syntax
import Std

namespace Compiler
open Clannad
abbrev Result := Except String
abbrev Dict := Std.HashMap String String
structure Line where
  no : Nat
  src : String
  deriving Repr, Inhabited

def commandName (s : String) := String.mk (s.toLower.toList.takeWhile (fun c =>
  !c.isWhitespace && !"(=[.".contains c))

def has (s sub : String) : Bool := (s.splitOn sub).length > 1

def before (s sep : String) : String := (s.splitOn sep).head!
def after (s sep : String) : String := sep.intercalate (s.splitOn sep).tail!
def inside (s : String) := ((after s "(").dropRight 1).trim
def compact (s : String) := String.mk (s.toList.filter (!·.isWhitespace))

/-- Consume line and block comments in one lexical pass. Comment markers inside
a quoted string are source text, not syntax. -/
def uncomment (s : String) (block : Bool) : String × Bool := Id.run do
  let cs := s.toList.toArray
  let mut out : List Char := []
  let mut i := 0
  let mut block := block
  let mut quoted := false
  while i < cs.size do
    let c := cs[i]!
    if block then
      if c == '*' && cs[i+1]? == some '/' then
        block := false
        i := i + 2
      else i := i + 1
    else if quoted then
      out := c :: out
      if c == '\\' && i+1 < cs.size then
        out := cs[i+1]! :: out
        i := i + 2
      else
        if c == '"' then quoted := false
        i := i + 1
    else if c == '"' then
      quoted := true
      out := c :: out
      i := i + 1
    else if c == '/' && cs[i+1]? == some '*' then
      block := true
      i := i + 2
    else if c == '/' && cs[i+1]? == some '/' then break
    else if c == ';' then break
    else
      out := c :: out
      i := i + 1
  return (String.mk out.reverse,block)

def source (file : System.FilePath) : IO (Array Line) := do
  let mut rows := #[]
  let mut block := false
  for (i,s) in ((← IO.FS.readFile file).splitOn "\n").enum do
    let (code,b) := uncomment s block
    block := b
    unless code.trim.isEmpty do rows := rows.push ⟨i+1,code.trim⟩
  return rows

structure Macro where
  name : String
  params : List String
  body : Array String
  deriving Inhabited, Repr

structure Defs where
  aliases : Dict := {}
  macros : Std.HashMap String Macro := {}
  vocabulary : Std.HashSet String := {}
  deriving Inhabited

def pieces (s : String) := (s.split (·.isWhitespace)).filter (!·.isEmpty)

def definitions (lines : Array Line) : Defs := Id.run do
  let mut defs : Defs := {}
  let mut current := ""
  for l in lines do
    let toks := pieces l.src
    if l.src.startsWith "#" then
      current := ""
      if ["#define","#macro"].contains toks.head!.toLower && toks.length ≥ 2 then
        let sig := toks[1]!
        current := (before sig "(").toLower
        let body := " ".intercalate (toks.drop 2)
        let m := Macro.mk current (if sig.contains '(' then (inside sig).splitOn "," else [])
          (if body.isEmpty then #[] else #[body])
        defs := { defs with aliases := defs.aliases.insert sig.toLower body, macros := defs.macros.insert current m }
    else if let some m := defs.macros[current]? then
      defs := { defs with macros := defs.macros.insert current {m with body := m.body.push l.src} }
  return defs

def reg? (s : String) : Option Slot := do
  let s := s.toLower
  let bank ← match before s "[" with
    | "f" => some Reg.f | "g" => some Reg.g | "a" => some Reg.a | _ => none
  guard (s.endsWith "]")
  let idx ← ((after s "[").dropRight 1).toNat?
  return ⟨bank,idx⟩

def resolved (d : Defs) (s : String) := (d.aliases[s.toLower]?).getD s

def slot (d : Defs) (s : String) : Result Slot :=
  (reg? (resolved d s)).elim (.error ("unresolved register " ++ s)) .ok

def binOps : List (String × Bin) :=
  [("||",.or),("&&",.and),("==",.eq),("!=",.ne),("<=",.le),(">=",.ge),
   ("<",.lt),(">",.gt),("+",.add),("-",.sub),("*",.mul)]

/-- Tokenize only ASCII operators. Full-width parentheses and punctuation belong to flag names. -/
def tokens (s : String) : List String := Id.run do
  let mut out := #[]
  let mut word := ""
  for c in (compact s).toList do
    if "()|&=!<>+-*".contains c then
      unless word.isEmpty do out := out.push word; word := ""
      let tok := String.singleton c
      if let some prev := out.back? then
        if binOps.any (·.1 == prev ++ tok) then
          out := out.pop.push (prev ++ tok)
          continue
      out := out.push tok
    else word := word.push c
  unless word.isEmpty do out := out.push word
  return out.toList

partial def parseExpr (d : Defs) (ts : List String) : Result Expr := do
  if let [s] := ts then
    let v := resolved d s
    if let some n := v.toInt? then return .lit n
    if ["@on","@off"].contains s.toLower then return .lit (if s.toLower == "@on" then 1 else 0)
    return .read (← slot d s)
  let mut depth : Int := 0
  let mut split : Option (Nat × Nat × Bin) := none
  for (i,t) in ts.enum do
    if t == "(" then depth := depth+1
    if t == ")" then depth := depth-1
    if depth == 0 && i > 0 && !(t == "-" && (binOps.lookup (ts[i-1]!)).isSome) then
      if let some op := binOps.lookup t then
        let prec := match op with
          | .or => 0 | .and => 1 | .add | .sub => 3 | .mul => 4 | _ => 2
        if prec ≤ (split.map (·.2.1)).getD 5 then split := some (i,prec,op)
  if let some (i,_,op) := split then
    return .bin op (← parseExpr d (ts.take i)) (← parseExpr d (ts.drop (i+1)))
  if ts.head? == some "(" && ts.getLast? == some ")" then return ← parseExpr d (ts.dropLast.drop 1)
  if ts.head? == some "-" then return .bin .sub (.lit 0) (← parseExpr d ts.tail!)
  throw ("unsupported expression " ++ " ".intercalate ts)

def expr (d : Defs) (s : String) := parseExpr d (tokens s)

/-- Commas nested in @mes_str and other macro arguments are not separators. -/
def arguments (s : String) : List String := Id.run do
  let mut out := #[]
  let mut arg := ""
  let mut depth := 0
  for c in (inside s).toList do
    if c == ',' && depth == 0 then
      out := out.push arg.trim
      arg := ""
    else
      arg := arg.push c
      if c == '(' then depth := depth + 1
      if c == ')' then depth := depth - 1
  return (out.push arg.trim).toList

/-- A formal may be a prefix of another source name, so only replace it as a
whole token. In particular `@DNAME_CHRA` is a distinct `S[1001]` alias, not the
formal `@DNAME` followed by text. -/
private def identifierChar (c : Char) : Bool :=
  c.isAlpha || c.isDigit || c == '_' || c == '＿'

private def replaceFormal (s formal actual : String) : String := Id.run do
  if formal.isEmpty then return s
  let cs := s.toList.toArray
  let fs := formal.toList.toArray
  let mut out : List Char := []
  let mut i := 0
  while i < cs.size do
    let hit := i + fs.size ≤ cs.size &&
      (List.range fs.size).all (fun j => cs[i+j]! == fs[j]!) &&
      (i == 0 || !identifierChar cs[i-1]!) &&
      (i + fs.size == cs.size || !identifierChar cs[i+fs.size]!)
    if hit then
      out := actual.toList.reverse ++ out
      i := i + fs.size
    else
      out := cs[i]! :: out
      i := i + 1
  return String.mk out.reverse

def substitute (params args : List String) (s : String) : String :=
  (params.zip args).foldl (fun text (p,a) => replaceFormal text p a) s

end Compiler
