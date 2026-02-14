using System;
using System.Collections.Generic;
using System.IO;
using Nenv;

var cmd = args.Length > 0 ? args[0] : "";
var file = args.Length > 1 ? args[1] : ".env";
switch (cmd) {
  case "load": Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(NenvLib.Load(file, ".", false, false))); break;
  case "parse": Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(NenvLib.Parse(File.ReadAllText(file), file))); break;
  case "eval": Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(NenvLib.Evaluate(NenvLib.Parse(File.ReadAllText(file), file), new Dictionary<string,string>(), new Dictionary<string,object?>{{"cwd","."}}))); break;
  default: Console.WriteLine("nenv load|parse|eval [file]"); break;
}
