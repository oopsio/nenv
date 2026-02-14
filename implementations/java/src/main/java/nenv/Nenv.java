package nenv;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.regex.*;

public final class Nenv {
  public static final class Stmt {
    String type;
    String name;
    String value;
    String path;
    List<String> names;
    String message;
    String condition;
    List<Stmt> thenBranch;
    List<Stmt> elseBranch;
  }

  public static final class Program {
    String type = "Program";
    String filename;
    List<Stmt> statements = new ArrayList<>();
  }

  private static final Pattern VAR = Pattern.compile("\\$\\{?(\\\\w+)\\}?");

  public static Program parse(String text, String filename) {
    String[] lines = text.split("\\r?\\n");
    int[] i = new int[]{0};
    Program p = new Program();
    p.filename = filename;
    p.statements = parseBlock(lines, i);
    return p;
  }

  private static List<Stmt> parseBlock(String[] lines, int[] i) {
    List<Stmt> out = new ArrayList<>();
    while (i[0] < lines.length) {
      String line = lines[i[0]++].trim();
      if (line.isEmpty() || line.startsWith("#") || line.startsWith("//")) continue;
      if (line.equals("@endif") || line.equals("@else")) { i[0]--; break; }

      if (line.startsWith("import ")) {
        Stmt s = new Stmt(); s.type = "ImportStatement"; s.path = line.substring(7).trim().replaceAll("^[\"']|[\"']$", ""); out.add(s); continue;
      }
      if (line.equals("export")) { Stmt s = new Stmt(); s.type = "ExportStatement"; s.names = null; out.add(s); continue; }
      if (line.startsWith("export {")) {
        Stmt s = new Stmt(); s.type = "ExportStatement";
        String inside = line.replaceFirst("^export\\s*\\{", "").replaceFirst("\\}\\s*$", "");
        s.names = Arrays.stream(inside.split(",")).map(String::trim).filter(x -> !x.isEmpty()).toList();
        out.add(s); continue;
      }
      if (line.startsWith("@warn ")) { Stmt s = new Stmt(); s.type = "WarnDirective"; s.message = line.substring(6); out.add(s); continue; }
      if (line.startsWith("@error ")) { Stmt s = new Stmt(); s.type = "ErrorDirective"; s.message = line.substring(7); out.add(s); continue; }
      if (line.startsWith("@unset ")) { Stmt s = new Stmt(); s.type = "UnsetDirective"; s.names = Arrays.stream(line.substring(7).split(",")).map(String::trim).filter(x -> !x.isEmpty()).toList(); out.add(s); continue; }
      if (line.startsWith("@if ")) {
        Stmt s = new Stmt(); s.type = "IfBlock"; s.condition = line.substring(4);
        s.thenBranch = parseBlock(lines, i);
        if (i[0] < lines.length && lines[i[0]].trim().equals("@else")) { i[0]++; s.elseBranch = parseBlock(lines, i); }
        if (i[0] >= lines.length || !lines[i[0]].trim().equals("@endif")) throw new RuntimeException("SyntaxError: Expected @endif");
        i[0]++;
        out.add(s); continue;
      }
      int eq = line.indexOf('=');
      if (eq > 0) { Stmt s = new Stmt(); s.type = "Assignment"; s.name = line.substring(0, eq).trim(); s.value = line.substring(eq + 1).trim(); out.add(s); continue; }
      throw new RuntimeException("SyntaxError: Unexpected token: " + line);
    }
    return out;
  }

  public static Program resolveImports(Program p, String cwd, List<String> stack, Set<String> seen) {
    Program out = new Program(); out.filename = p.filename;
    for (Stmt s : p.statements) {
      if ("ImportStatement".equals(s.type)) {
        String full = Path.of(cwd, s.path).normalize().toString();
        if (stack.contains(full)) throw new RuntimeException("Circular import detected: " + String.join(" -> ", stack) + " -> " + full);
        if (seen.contains(full)) continue;
        seen.add(full);
        try {
          Program nested = parse(Files.readString(Path.of(full)), full);
          Program resolved = resolveImports(nested, Path.of(full).getParent().toString(), append(stack, full), seen);
          out.statements.addAll(resolved.statements);
        } catch (IOException e) {
          throw new RuntimeException(e);
        }
      } else out.statements.add(s);
    }
    return out;
  }

  private static List<String> append(List<String> xs, String x) { List<String> out = new ArrayList<>(xs); out.add(x); return out; }

  public static Map<String, String> evaluate(Program program, Map<String, String> initialVars, Map<String, Object> options) {
    String cwd = (String) options.getOrDefault("cwd", ".");
    Program p = resolveImports(program, cwd, new ArrayList<>(), new HashSet<>());
    Map<String, String> vars = new LinkedHashMap<>(initialVars);
    LinkedHashSet<String> exports = null;
    Set<String> unsets = new HashSet<>();
    List<String> resolving = new ArrayList<>();
    for (Stmt s : p.statements) {
      if ("Assignment".equals(s.type)) vars.put(s.name, evalExpr(s.value, vars, resolving));
      else if ("UnsetDirective".equals(s.type)) for (String n : s.names) { unsets.add(n); vars.remove(n); }
      else if ("WarnDirective".equals(s.type)) System.err.println("[Warning] " + evalExpr(s.message, vars, resolving));
      else if ("ErrorDirective".equals(s.type)) throw new RuntimeException("DirectiveError: " + evalExpr(s.message, vars, resolving));
      else if ("ExportStatement".equals(s.type)) {
        if (s.names == null) exports = null;
        else if (exports == null) exports = new LinkedHashSet<>(s.names);
        else exports.addAll(s.names);
      } else if ("IfBlock".equals(s.type)) {
        boolean cond = truthy(evalExpr(s.condition, vars, resolving));
        List<Stmt> branch = cond ? s.thenBranch : (s.elseBranch == null ? List.of() : s.elseBranch);
        Program sub = new Program(); sub.filename = p.filename; sub.statements = new ArrayList<>(branch);
        vars.putAll(evaluate(sub, vars, options));
      }
    }

    Map<String, String> out = new LinkedHashMap<>();
    if (exports == null) {
      for (var e : vars.entrySet()) if (!unsets.contains(e.getKey())) out.put(e.getKey(), e.getValue());
    } else {
      for (String k : exports) if (!unsets.contains(k) && vars.containsKey(k)) out.put(k, vars.get(k));
    }
    return out;
  }

  private static String evalExpr(String expr, Map<String, String> vars, List<String> resolving) {
    String v = expr.trim();
    if (v.equals("true") || v.equals("false") || v.equals("null")) return v;
    if (v.matches("^[A-Za-z_][A-Za-z0-9_]*$")) {
      if (!vars.containsKey(v)) throw new RuntimeException("ReferenceError: Undefined variable: " + v);
      return vars.get(v);
    }
    if (v.matches("^\\$\\{?\\w+\\}?$")) {
      String k = v.replaceAll("^\\$\\{?", "").replaceAll("}$", "");
      return resolveVar(k, vars, resolving);
    }
    if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'"))) return expand(v.substring(1, v.length()-1), vars, resolving);
    Matcher fm = Pattern.compile("^([A-Za-z_][A-Za-z0-9_]*)\\((.*)\\)$").matcher(v);
    if (fm.find()) return callFn(fm.group(1), splitArgs(fm.group(2)).stream().map(x -> evalExpr(x, vars, resolving)).toList(), vars);
    if (v.contains("??")) { String[] p = v.split("\\?\\?",2); String l = evalExpr(p[0],vars,resolving); return (l.isEmpty()||l.equals("null")) ? evalExpr(p[1],vars,resolving) : l; }
    if (v.contains("||")) { String[] p = v.split("\\|\\|",2); String l = evalExpr(p[0],vars,resolving); return truthy(l) ? l : evalExpr(p[1],vars,resolving); }
    if (v.contains("&&")) { String[] p = v.split("&&",2); return Boolean.toString(truthy(evalExpr(p[0],vars,resolving)) && truthy(evalExpr(p[1],vars,resolving))); }
    return expand(v, vars, resolving);
  }

  private static List<String> splitArgs(String s) {
    List<String> out = new ArrayList<>(); StringBuilder cur = new StringBuilder(); int d = 0; char q = 0;
    for (int i = 0; i < s.length(); i++) {
      char ch = s.charAt(i);
      if ((ch == '\'' || ch == '"') && (i == 0 || s.charAt(i - 1) != '\\')) q = q == 0 ? ch : (q == ch ? (char)0 : q);
      if (q == 0) {
        if (ch == '(') d++; if (ch == ')') d--;
        if (ch == ',' && d == 0) { if (!cur.toString().trim().isEmpty()) out.add(cur.toString().trim()); cur.setLength(0); continue; }
      }
      cur.append(ch);
    }
    if (!cur.toString().trim().isEmpty()) out.add(cur.toString().trim());
    return out;
  }

  private static String callFn(String name, List<String> a, Map<String,String> vars) {
    return switch (name) {
      case "upper" -> (a.size() > 0 ? a.get(0) : "").toUpperCase();
      case "lower" -> (a.size() > 0 ? a.get(0) : "").toLowerCase();
      case "trim" -> (a.size() > 0 ? a.get(0) : "").trim();
      case "len" -> Integer.toString((a.size() > 0 ? a.get(0) : "").length());
      case "join" -> String.join("", a);
      case "env" -> System.getenv(a.size() > 0 ? a.get(0) : "") == null ? "" : System.getenv(a.get(0));
      case "default" -> (a.size() > 1 && (a.get(0).isEmpty() || a.get(0).equals("null"))) ? a.get(1) : (a.size() > 0 ? a.get(0) : "");
      case "exists" -> Boolean.toString(a.size() > 0 && vars.containsKey(a.get(0)));
      default -> throw new RuntimeException("Unknown function: " + name + "()");
    };
  }

  private static String expand(String s, Map<String,String> vars, List<String> resolving) {
    Matcher m = VAR.matcher(s);
    StringBuffer out = new StringBuffer();
    while (m.find()) m.appendReplacement(out, Matcher.quoteReplacement(resolveVar(m.group(1), vars, resolving)));
    m.appendTail(out);
    return out.toString();
  }

  private static String resolveVar(String k, Map<String,String> vars, List<String> resolving) {
    if (resolving.contains(k)) throw new RuntimeException("Circular reference detected: " + String.join(" -> ", resolving) + " -> " + k);
    if (!vars.containsKey(k)) return Optional.ofNullable(System.getenv(k)).orElse("");
    String v = vars.get(k);
    if (v != null && v.startsWith("$")) {
      resolving.add(k);
      String r = expand(v, vars, resolving);
      resolving.remove(resolving.size()-1);
      return r;
    }
    return v == null ? "" : v;
  }

  private static boolean truthy(String v) { return !(v.equals("false") || v.equals("0") || v.equals("null") || v.isEmpty()); }

  public static Map<String,String> load(String file, String cwd, boolean override, boolean strict) {
    try {
      Map<String,String> out = evaluate(parse(Files.readString(Path.of(cwd, file)), file), new LinkedHashMap<>(), Map.of("cwd", cwd, "strict", strict));
      if (override) out.forEach((k, v) -> System.setProperty(k, v));
      return out;
    } catch (IOException e) { throw new RuntimeException(e); }
  }
}
