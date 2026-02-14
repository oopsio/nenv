open System
open System.IO
open System.Collections.Generic
open Nenv

[<EntryPoint>]
let main argv =
  let cmd = if argv.Length > 0 then argv.[0] else ""
  let file = if argv.Length > 1 then argv.[1] else ".env"
  match cmd with
  | "load" -> Core.load file "." false false |> printfn "%A"
  | "parse" -> Core.parse (File.ReadAllText(file)) (Some file) |> printfn "%A"
  | "eval" -> Core.evaluate (Core.parse (File.ReadAllText(file)) (Some file)) (Dictionary<string,string>()) (Dictionary<string,obj>()) |> printfn "%A"
  | _ -> printfn "nenv load|parse|eval [file]"
  0
