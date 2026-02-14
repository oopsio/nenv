namespace Nenv

open System
open System.IO
open System.Collections.Generic
open System.Text.RegularExpressions

type Stmt =
  | Assignment of string * string
  | Import of string
  | Export of string list option
  | Unset of string list
  | Warn of string
  | Error of string
  | If of string * Stmt list * Stmt list

type Program = { Type: string; Filename: string; Statements: Stmt list }

module Core =
  let private splitComma (s:string) =
    s.Split(',') |> Array.map (fun x -> x.Trim()) |> Array.filter (fun x -> x <> "") |> Array.toList

  let rec private parseBlock (lines:string array) (i:int) : Stmt list * int =
    let rec loop acc idx =
      if idx >= lines.Length then (List.rev acc, idx)
      else
        let line = lines.[idx].Trim()
        if line = "" || line.StartsWith("#") || line.StartsWith("//") then loop acc (idx+1)
        elif line = "@endif" || line = "@else" then (List.rev acc, idx)
        elif line.StartsWith("import ") then loop (Import(line.Substring(7).Trim().Trim([|'"'; '\''|]))::acc) (idx+1)
        elif line = "export" then loop (Export(None)::acc) (idx+1)
        elif line.StartsWith("export {") then
          let names = line.Replace("export", "").Trim().Trim([|'{';'}';' '|]) |> splitComma
          loop (Export(Some names)::acc) (idx+1)
        elif line.StartsWith("@warn ") then loop (Warn(line.Substring(6))::acc) (idx+1)
        elif line.StartsWith("@error ") then loop (Error(line.Substring(7))::acc) (idx+1)
        elif line.StartsWith("@unset ") then loop (Unset(splitComma(line.Substring(7)))::acc) (idx+1)
        elif line.StartsWith("@if ") then
          let thenB, j = parseBlock lines (idx+1)
          let elseB, k =
            if j < lines.Length && lines.[j].Trim() = "@else" then parseBlock lines (j+1)
            else ([], j)
          if k >= lines.Length || lines.[k].Trim() <> "@endif" then failwith "SyntaxError: Expected @endif"
          loop (If(line.Substring(4), thenB, elseB)::acc) (k+1)
        else
          let eq = line.IndexOf('=')
          if eq > 0 then loop (Assignment(line.Substring(0,eq).Trim(), line.Substring(eq+1).Trim())::acc) (idx+1)
          else failwith ("SyntaxError: Unexpected token: " + line)
    loop [] i

  let parse (text:string) (filename:string option) =
    let lines = text.Replace("\r\n", "\n").Split('\n')
    let stmts, _ = parseBlock lines 0
    { Type = "Program"; Filename = defaultArg filename "unknown"; Statements = stmts }

  let rec private resolveImports (prog:Program) (cwd:string) (stack:string list) (seen:HashSet<string>) =
    let out = ResizeArray<Stmt>()
    for s in prog.Statements do
      match s with
      | Import p ->
          let full = Path.GetFullPath(Path.Combine(cwd, p))
          if List.contains full stack then failwith "Circular import detected"
          if not (seen.Contains full) then
            seen.Add full |> ignore
            let nested = parse (File.ReadAllText(full)) (Some full)
            let resolved = resolveImports nested (Path.GetDirectoryName(full)) (full::stack) seen
            resolved.Statements |> List.iter out.Add
      | _ -> out.Add s
    { prog with Statements = List.ofSeq out }

  let evaluate (program:Program) (initial:Dictionary<string,string>) (options:Dictionary<string,obj>) =
    let cwd = if options.ContainsKey("cwd") then options.["cwd"] :?> string else "."
    let resolved = resolveImports program cwd [] (HashSet<string>())
    let vars = initial
    let unsets = HashSet<string>()
    let mutable exports : HashSet<string> option = None
    let resolving = ResizeArray<string>()

    let truthy (v:string) = v <> "false" && v <> "0" && v <> "null" && v <> ""

    let rec resolveVar name =
      if resolving.Contains name then failwith "Circular reference detected"
      if vars.ContainsKey name then
        let v = vars.[name]
        if v.StartsWith "$" then
          resolving.Add name
          let r = expand v
          resolving.RemoveAt(resolving.Count-1)
          r
        else v
      else
        match Environment.GetEnvironmentVariable name with null -> "" | x -> x

    and expand (s:string) =
      Regex.Replace(s, "\\$\\{?(\\w+)\\}?", MatchEvaluator(fun m -> resolveVar m.Groups.[1].Value))

    and splitArgs (s:string) =
      let out = ResizeArray<string>()
      let mutable cur = ""
      let mutable depth = 0
      let mutable quote = '\000'
      for i in 0 .. s.Length-1 do
        let ch = s.[i]
        if (ch = '\'' || ch = '"') && (i = 0 || s.[i-1] <> '\\') then
          quote <- if quote = '\000' then ch elif quote = ch then '\000' else quote
        if quote = '\000' then
          if ch = '(' then depth <- depth + 1
          if ch = ')' then depth <- depth - 1
          if ch = ',' && depth = 0 then
            if cur.Trim() <> "" then out.Add(cur.Trim())
            cur <- ""
          else cur <- cur + string ch
        else cur <- cur + string ch
      if cur.Trim() <> "" then out.Add(cur.Trim())
      List.ofSeq out

    and callFn name args =
      match name with
      | "upper" -> (if List.isEmpty args then "" else List.head args).ToUpperInvariant()
      | "lower" -> (if List.isEmpty args then "" else List.head args).ToLowerInvariant()
      | "trim" -> (if List.isEmpty args then "" else List.head args).Trim()
      | "len" -> string (if List.isEmpty args then 0 else (List.head args).Length)
      | "join" -> String.concat "" args
      | "env" -> match Environment.GetEnvironmentVariable(if List.isEmpty args then "" else List.head args) with null -> "" | x -> x
      | "default" -> if List.length args > 1 && ((List.head args) = "" || (List.head args) = "null") then args.[1] else (if List.isEmpty args then "" else List.head args)
      | "exists" -> string (vars.ContainsKey(if List.isEmpty args then "" else List.head args)).ToLowerInvariant()
      | _ -> failwith ("Unknown function: " + name + "()")

    and expr (raw:string) =
      let v = raw.Trim()
      if v = "true" || v = "false" || v = "null" then v
      elif Regex.IsMatch(v, "^\\$\\{?\\w+}?$") then v.Replace("${","").Replace("$","").Replace("}","") |> resolveVar
      elif (v.StartsWith "\"" && v.EndsWith "\"") || (v.StartsWith "'" && v.EndsWith "'") then expand (v.Substring(1, v.Length-2))
      elif Regex.IsMatch(v, "^[A-Za-z_][A-Za-z0-9_]*$") then if vars.ContainsKey v then vars.[v] else failwith ("ReferenceError: Undefined variable: " + v)
      elif v.Contains("??") then let p=v.Split([|"??"|],2,StringSplitOptions.None) in let l=expr p.[0] in if l=""||l="null" then expr p.[1] else l
      elif v.Contains("||") then let p=v.Split([|"||"|],2,StringSplitOptions.None) in let l=expr p.[0] in if truthy l then l else expr p.[1]
      elif v.Contains("&&") then let p=v.Split([|"&&"|],2,StringSplitOptions.None) in string (truthy (expr p.[0]) && truthy (expr p.[1])).ToLowerInvariant()
      elif Regex.IsMatch(v, "^([A-Za-z_][A-Za-z0-9_]*)\\((.*)\\)$") then
        let m = Regex.Match(v, "^([A-Za-z_][A-Za-z0-9_]*)\\((.*)\\)$")
        callFn m.Groups.[1].Value (splitArgs m.Groups.[2].Value |> List.map expr)
      else expand v

    let rec evalStmt s =
      match s with
      | Assignment(k,v) -> vars.[k] <- expr v
      | Unset names -> for n in names do unsets.Add n |> ignore; if vars.ContainsKey n then vars.Remove n |> ignore
      | Warn m -> eprintfn "[Warning] %s" (expr m)
      | Error m -> failwith ("DirectiveError: " + expr m)
      | Export None -> exports <- None
      | Export (Some names) -> exports <- Some ((defaultArg exports (HashSet<string>()) |> fun h -> for n in names do h.Add n |> ignore; h))
      | If(c,t,e) -> let b = if truthy (expr c) then t else e in b |> List.iter evalStmt
      | Import _ -> ()

    resolved.Statements |> List.iter evalStmt

    let out = Dictionary<string,string>()
    match exports with
    | None -> for KeyValue(k,v) in vars do if not (unsets.Contains k) then out.[k] <- v
    | Some ex -> for k in ex do if vars.ContainsKey k && not (unsets.Contains k) then out.[k] <- vars.[k]
    out

  let load (file:string) (cwd:string) (overrideEnv:bool) (strict:bool) =
    let text = File.ReadAllText(Path.Combine(cwd,file))
    let vars = evaluate (parse text (Some file)) (Dictionary<string,string>()) (Dictionary<string,obj>(dict ["cwd", box cwd; "strict", box strict]))
    if overrideEnv then for KeyValue(k,v) in vars do Environment.SetEnvironmentVariable(k,v)
    vars
