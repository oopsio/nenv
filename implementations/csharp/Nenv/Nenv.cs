using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace Nenv;

public sealed class Stmt {
  public string Type = "";
  public string? Name;
  public string? Value;
  public string? Path;
  public List<string>? Names;
  public string? Message;
  public string? Condition;
  public List<Stmt>? ThenBranch;
  public List<Stmt>? ElseBranch;
}

public sealed class ProgramAst {
  public string Type = "Program";
  public string Filename = "unknown";
  public List<Stmt> Statements = new();
}

public static class NenvLib {
  static readonly Regex VarRe = new("\\$\\{?(\\w+)\\}?", RegexOptions.Compiled);

  public static ProgramAst Parse(string text, string filename = "unknown") {
    var lines = text.Replace("\r\n", "\n").Split('\n');
    var i = 0;
    return new ProgramAst { Filename = filename, Statements = ParseBlock(lines, ref i) };
  }

  static List<Stmt> ParseBlock(string[] lines, ref int i) {
    var outp = new List<Stmt>();
    while (i < lines.Length) {
      var line = lines[i++].Trim();
      if (line.Length == 0 || line.StartsWith("#") || line.StartsWith("//")) continue;
      if (line == "@endif" || line == "@else") { i--; break; }

      if (line.StartsWith("import ")) { outp.Add(new Stmt { Type = "ImportStatement", Path = line[7..].Trim().Trim('"', '\'') }); continue; }
      if (line == "export") { outp.Add(new Stmt { Type = "ExportStatement", Names = null }); continue; }
      if (line.StartsWith("export {")) { outp.Add(new Stmt { Type = "ExportStatement", Names = line.Replace("export", "").Trim().Trim('{', '}', ' ').Split(',').Select(x => x.Trim()).Where(x => x.Length > 0).ToList() }); continue; }
      if (line.StartsWith("@warn ")) { outp.Add(new Stmt { Type = "WarnDirective", Message = line[6..] }); continue; }
      if (line.StartsWith("@error ")) { outp.Add(new Stmt { Type = "ErrorDirective", Message = line[7..] }); continue; }
      if (line.StartsWith("@unset ")) { outp.Add(new Stmt { Type = "UnsetDirective", Names = line[7..].Split(',').Select(x => x.Trim()).Where(x => x.Length > 0).ToList() }); continue; }
      if (line.StartsWith("@if ")) {
        var thenB = ParseBlock(lines, ref i);
        List<Stmt>? elseB = null;
        if (i < lines.Length && lines[i].Trim() == "@else") { i++; elseB = ParseBlock(lines, ref i); }
        if (i >= lines.Length || lines[i].Trim() != "@endif") throw new Exception("SyntaxError: Expected @endif");
        i++;
        outp.Add(new Stmt { Type = "IfBlock", Condition = line[4..], ThenBranch = thenB, ElseBranch = elseB });
        continue;
      }
      var eq = line.IndexOf('=');
      if (eq > 0) { outp.Add(new Stmt { Type = "Assignment", Name = line[..eq].Trim(), Value = line[(eq + 1)..].Trim() }); continue; }
      throw new Exception("SyntaxError: Unexpected token: " + line);
    }
    return outp;
  }

  static ProgramAst ResolveImports(ProgramAst p, string cwd, List<string> stack, HashSet<string> seen) {
    var outp = new ProgramAst { Filename = p.Filename };
    foreach (var s in p.Statements) {
      if (s.Type == "ImportStatement") {
        var full = Path.GetFullPath(Path.Combine(cwd, s.Path!));
        if (stack.Contains(full)) throw new Exception("Circular import detected: " + string.Join(" -> ", stack.Append(full)));
        if (seen.Contains(full)) continue;
        seen.Add(full);
        var nested = Parse(File.ReadAllText(full), full);
        var resolved = ResolveImports(nested, Path.GetDirectoryName(full)!, stack.Append(full).ToList(), seen);
        outp.Statements.AddRange(resolved.Statements);
      } else outp.Statements.Add(s);
    }
    return outp;
  }

  public static Dictionary<string, string> Evaluate(ProgramAst program, Dictionary<string, string>? initialVars = null, Dictionary<string, object?>? options = null) {
    var cwd = options != null && options.TryGetValue("cwd", out var c) ? c?.ToString() ?? "." : ".";
    var p = ResolveImports(program, cwd, new List<string>(), new HashSet<string>());
    var vars = initialVars ?? new Dictionary<string, string>();
    var unsets = new HashSet<string>();
    HashSet<string>? exports = null;
    var resolving = new List<string>();

    string ResolveVar(string name) {
      if (resolving.Contains(name)) throw new Exception("Circular reference detected: " + string.Join(" -> ", resolving.Append(name)));
      if (!vars.TryGetValue(name, out var v)) return Environment.GetEnvironmentVariable(name) ?? "";
      if (v.StartsWith("$")) { resolving.Add(name); var r = Expand(v); resolving.RemoveAt(resolving.Count - 1); return r; }
      return v;
    }

    string Expand(string s) => VarRe.Replace(s, m => ResolveVar(m.Groups[1].Value));

    bool Truthy(string v) => v != "false" && v != "0" && v != "null" && v.Length > 0;

    List<string> SplitArgs(string s) {
      var outp = new List<string>();
      var cur = "";
      var depth = 0;
      char quote = '\0';
      for (var i = 0; i < s.Length; i++) {
        var ch = s[i];
        if ((ch == '\'' || ch == '"') && (i == 0 || s[i - 1] != '\\')) quote = quote == '\0' ? ch : (quote == ch ? '\0' : quote);
        if (quote == '\0') {
          if (ch == '(') depth++;
          if (ch == ')') depth--;
          if (ch == ',' && depth == 0) { if (cur.Trim().Length > 0) outp.Add(cur.Trim()); cur = ""; continue; }
        }
        cur += ch;
      }
      if (cur.Trim().Length > 0) outp.Add(cur.Trim());
      return outp;
    }

    string CallFn(string name, List<string> args) => name switch {
      "upper" => (args.Count > 0 ? args[0] : "").ToUpperInvariant(),
      "lower" => (args.Count > 0 ? args[0] : "").ToLowerInvariant(),
      "trim" => (args.Count > 0 ? args[0] : "").Trim(),
      "len" => (args.Count > 0 ? args[0] : "").Length.ToString(),
      "join" => string.Concat(args),
      "env" => Environment.GetEnvironmentVariable(args.Count > 0 ? args[0] : "") ?? "",
      "default" => args.Count > 1 && (args[0] == "" || args[0] == "null") ? args[1] : (args.Count > 0 ? args[0] : ""),
      "exists" => (args.Count > 0 && vars.ContainsKey(args[0])).ToString().ToLowerInvariant(),
      _ => throw new Exception("Unknown function: " + name + "()")
    };

    string Expr(string raw) {
      var v = raw.Trim();
      if (v is "true" or "false" or "null") return v;
      if (Regex.IsMatch(v, "^\\$\\{?\\w+}?$")) return ResolveVar(v.Replace("${", "").Replace("$", "").Replace("}", ""));
      if ((v.StartsWith('"') && v.EndsWith('"')) || (v.StartsWith('\'') && v.EndsWith('\''))) return Expand(v[1..^1]);
      var fm = Regex.Match(v, "^([A-Za-z_][A-Za-z0-9_]*)\\((.*)\\)$");
      if (fm.Success) return CallFn(fm.Groups[1].Value, SplitArgs(fm.Groups[2].Value).Select(Expr).ToList());
      if (v.Contains("??")) { var p2 = v.Split("??", 2); var lv = Expr(p2[0]); return (lv == "" || lv == "null") ? Expr(p2[1]) : lv; }
      if (v.Contains("||")) { var p2 = v.Split("||", 2); var lv = Expr(p2[0]); return Truthy(lv) ? lv : Expr(p2[1]); }
      if (v.Contains("&&")) { var p2 = v.Split("&&", 2); return (Truthy(Expr(p2[0])) && Truthy(Expr(p2[1]))).ToString().ToLowerInvariant(); }
      if (Regex.IsMatch(v, "^[A-Za-z_][A-Za-z0-9_]*$")) return vars.TryGetValue(v, out var rv) ? rv : throw new Exception("ReferenceError: Undefined variable: " + v);
      return Expand(v);
    }

    void EvalStmt(Stmt s) {
      switch (s.Type) {
        case "Assignment": vars[s.Name!] = Expr(s.Value!); break;
        case "UnsetDirective": foreach (var n in s.Names!) { unsets.Add(n); vars.Remove(n); } break;
        case "WarnDirective": Console.Error.WriteLine("[Warning] " + Expr(s.Message!)); break;
        case "ErrorDirective": throw new Exception("DirectiveError: " + Expr(s.Message!));
        case "ExportStatement": exports = s.Names == null ? null : (exports == null ? s.Names.ToHashSet() : exports.Union(s.Names).ToHashSet()); break;
        case "IfBlock": foreach (var x in (Truthy(Expr(s.Condition!)) ? s.ThenBranch! : (s.ElseBranch ?? new List<Stmt>()))) EvalStmt(x); break;
      }
    }

    foreach (var s in p.Statements) EvalStmt(s);

    var outp = new Dictionary<string, string>();
    if (exports == null) foreach (var kv in vars) if (!unsets.Contains(kv.Key)) outp[kv.Key] = kv.Value;
    else foreach (var k in exports) if (vars.ContainsKey(k) && !unsets.Contains(k)) outp[k] = vars[k];
    return outp;
  }

  public static Dictionary<string, string> Load(string file = ".env", string cwd = ".", bool @override = true, bool strict = false) {
    var outp = Evaluate(Parse(File.ReadAllText(Path.Combine(cwd, file)), file), new Dictionary<string, string>(), new Dictionary<string, object?> { ["cwd"] = cwd, ["strict"] = strict });
    if (@override) foreach (var kv in outp) Environment.SetEnvironmentVariable(kv.Key, kv.Value);
    return outp;
  }
}
