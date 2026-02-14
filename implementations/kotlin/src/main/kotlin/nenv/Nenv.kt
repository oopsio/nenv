package nenv

import java.io.File

data class Stmt(
    val type: String,
    val name: String? = null,
    val value: String? = null,
    val path: String? = null,
    val names: List<String>? = null,
    val message: String? = null,
    val condition: String? = null,
    val thenBranch: List<Stmt>? = null,
    val elseBranch: List<Stmt>? = null,
)

data class Program(val type: String = "Program", val statements: List<Stmt>, val filename: String)

fun parse(text: String, filename: String = "unknown"): Program {
    val lines = text.split("\n")
    val idx = intArrayOf(0)
    return Program(statements = parseBlock(lines, idx), filename = filename)
}

private fun parseBlock(lines: List<String>, idx: IntArray): List<Stmt> {
    val out = mutableListOf<Stmt>()
    while (idx[0] < lines.size) {
        val line = lines[idx[0]++].trim()
        if (line.isEmpty() || line.startsWith("#") || line.startsWith("//")) continue
        if (line == "@endif" || line == "@else") { idx[0]--; break }
        when {
            line.startsWith("import ") -> out += Stmt("ImportStatement", path = line.removePrefix("import ").trim().trim('"', '\''))
            line == "export" -> out += Stmt("ExportStatement", names = null)
            line.startsWith("export {") -> out += Stmt("ExportStatement", names = line.removePrefix("export").trim().trim('{', '}', ' ').split(',').map { it.trim() }.filter { it.isNotEmpty() })
            line.startsWith("@warn ") -> out += Stmt("WarnDirective", message = line.removePrefix("@warn "))
            line.startsWith("@error ") -> out += Stmt("ErrorDirective", message = line.removePrefix("@error "))
            line.startsWith("@unset ") -> out += Stmt("UnsetDirective", names = line.removePrefix("@unset ").split(',').map { it.trim() }.filter { it.isNotEmpty() })
            line.startsWith("@if ") -> {
                val thenBranch = parseBlock(lines, idx)
                var elseBranch: List<Stmt>? = null
                if (idx[0] < lines.size && lines[idx[0]].trim() == "@else") { idx[0]++; elseBranch = parseBlock(lines, idx) }
                require(idx[0] < lines.size && lines[idx[0]].trim() == "@endif") { "SyntaxError: Expected @endif" }
                idx[0]++
                out += Stmt("IfBlock", condition = line.removePrefix("@if "), thenBranch = thenBranch, elseBranch = elseBranch)
            }
            line.contains("=") -> {
                val i = line.indexOf('=')
                if (i > 0) out += Stmt("Assignment", name = line.substring(0, i).trim(), value = line.substring(i + 1).trim())
            }
            else -> error("SyntaxError: Unexpected token: $line")
        }
    }
    return out
}

private fun resolveImports(p: Program, cwd: String, stack: MutableList<String>, seen: MutableSet<String>): Program {
    val out = mutableListOf<Stmt>()
    for (s in p.statements) {
        if (s.type == "ImportStatement") {
            val full = File(cwd, s.path!!).canonicalPath
            require(!stack.contains(full)) { "Circular import detected: ${(stack + full).joinToString(" -> ")}" }
            if (seen.contains(full)) continue
            seen += full
            stack += full
            val nested = parse(File(full).readText(), full)
            out += resolveImports(nested, File(full).parentFile.path, stack, seen).statements
            stack.removeAt(stack.size - 1)
        } else out += s
    }
    return Program(statements = out, filename = p.filename)
}

fun evaluate(program: Program, initialVars: MutableMap<String, String> = mutableMapOf(), options: Map<String, Any?> = emptyMap()): MutableMap<String, String> {
    val cwd = options["cwd"] as? String ?: "."
    val resolved = resolveImports(program, cwd, mutableListOf(), mutableSetOf())
    val vars = initialVars
    val unsets = mutableSetOf<String>()
    var exports: MutableSet<String>? = null
    val resolving = mutableListOf<String>()

    fun expr(raw: String): String {
        val v = raw.trim()
        if (v == "true" || v == "false" || v == "null") return v
        if (v.matches(Regex("^\\$\\{?\\w+}?$"))) {
            val key = v.removePrefix("$").removePrefix("{").removeSuffix("}")
            return resolveVar(key)
        }
        if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'"))) return expand(v.substring(1, v.length - 1))
        val fn = Regex("^([A-Za-z_][A-Za-z0-9_]*)\\((.*)\\)$").matchEntire(v)
        if (fn != null) {
            val name = fn.groupValues[1]
            val args = splitArgs(fn.groupValues[2]).map { expr(it) }
            return callFn(name, args)
        }
        if (v.contains("??")) { val (l, r) = v.split("??", limit = 2); val lv = expr(l); return if (lv == "" || lv == "null") expr(r) else lv }
        if (v.contains("||")) { val (l, r) = v.split("||", limit = 2); val lv = expr(l); return if (truthy(lv)) lv else expr(r) }
        if (v.contains("&&")) { val (l, r) = v.split("&&", limit = 2); return (truthy(expr(l)) && truthy(expr(r))).toString() }
        if (v.matches(Regex("^[A-Za-z_][A-Za-z0-9_]*$"))) return vars[v] ?: error("ReferenceError: Undefined variable: $v")
        return expand(v)
    }

    fun stmt(s: Stmt) {
        when (s.type) {
            "Assignment" -> vars[s.name!!] = expr(s.value!!)
            "UnsetDirective" -> s.names!!.forEach { unsets += it; vars.remove(it) }
            "WarnDirective" -> System.err.println("[Warning] " + expr(s.message!!))
            "ErrorDirective" -> error("DirectiveError: " + expr(s.message!!))
            "ExportStatement" -> exports = if (s.names == null) null else ((exports ?: mutableSetOf()) + s.names).toMutableSet()
            "IfBlock" -> (if (truthy(expr(s.condition!!))) s.thenBranch else s.elseBranch.orEmpty()).forEach(::stmt)
        }
    }

    fun done(): MutableMap<String, String> {
        val out = mutableMapOf<String, String>()
        val keys = exports ?: vars.keys
        keys.forEach { k -> if (!unsets.contains(k) && vars.containsKey(k)) out[k] = vars[k]!! }
        return out
    }

    fun _run() { resolved.statements.forEach(::stmt) }

    fun splitArgsInternal(s: String): List<String> {
        val out = mutableListOf<String>()
        val cur = StringBuilder()
        var depth = 0
        var quote: Char? = null
        s.forEachIndexed { idx, ch ->
            if ((ch == '"' || ch == '\'') && (idx == 0 || s[idx - 1] != '\\')) quote = if (quote == null) ch else if (quote == ch) null else quote
            if (quote == null) {
                if (ch == '(') depth++
                if (ch == ')') depth--
                if (ch == ',' && depth == 0) { if (cur.toString().trim().isNotEmpty()) out += cur.toString().trim(); cur.clear(); return@forEachIndexed }
            }
            cur.append(ch)
        }
        if (cur.toString().trim().isNotEmpty()) out += cur.toString().trim()
        return out
    }

    fun splitArgs(s: String) = splitArgsInternal(s)

    fun callFn(name: String, args: List<String>) = when (name) {
        "upper" -> args.getOrElse(0) { "" }.uppercase()
        "lower" -> args.getOrElse(0) { "" }.lowercase()
        "trim" -> args.getOrElse(0) { "" }.trim()
        "len" -> args.getOrElse(0) { "" }.length.toString()
        "join" -> args.joinToString("")
        "env" -> System.getenv(args.getOrElse(0) { "" }) ?: ""
        "default" -> if (args.getOrElse(0) { "" }.let { it.isEmpty() || it == "null" }) args.getOrElse(1) { "" } else args[0]
        "exists" -> vars.containsKey(args.getOrElse(0) { "" }).toString()
        else -> error("Unknown function: $name()")
    }

    fun expand(s: String) = Regex("\\$\\{?(\\w+)}?").replace(s) { resolveVar(it.groupValues[1]) }

    fun resolveVar(name: String): String {
        require(!resolving.contains(name)) { "Circular reference detected: ${(resolving + name).joinToString(" -> ")}" }
        val v = vars[name] ?: return (System.getenv(name) ?: "")
        if (v.startsWith("$")) { resolving += name; val r = expand(v); resolving.removeAt(resolving.size - 1); return r }
        return v
    }

    fun truthy(v: String) = v != "false" && v != "0" && v != "null" && v.isNotEmpty()

    _run()
    return done()
}

fun load(file: String = ".env", cwd: String = ".", override: Boolean = true, strict: Boolean = false): MutableMap<String, String> {
    val out = evaluate(parse(File(cwd, file).readText(), file), mutableMapOf(), mapOf("cwd" to cwd, "strict" to strict))
    if (override) out.forEach { (k, v) -> System.setProperty(k, v) }
    return out
}
