use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

#[derive(Clone, Debug)]
pub enum Stmt {
    Assignment(String, String),
    Import(String),
    Export(Option<Vec<String>>),
    Unset(Vec<String>),
    Warn(String),
    Error(String),
    If(String, Vec<Stmt>, Vec<Stmt>),
}

#[derive(Clone, Debug)]
pub struct Program {
    pub filename: String,
    pub statements: Vec<Stmt>,
}

pub fn parse(text: &str, filename: Option<&str>) -> Program {
    let lines: Vec<String> = text.replace("\r\n", "\n").split('\n').map(|s| s.to_string()).collect();
    let mut i = 0usize;
    let stmts = parse_block(&lines, &mut i);
    Program { filename: filename.unwrap_or("unknown").to_string(), statements: stmts }
}

fn parse_block(lines: &[String], i: &mut usize) -> Vec<Stmt> {
    let mut out = vec![];
    while *i < lines.len() {
        let line = lines[*i].trim().to_string();
        *i += 1;
        if line.is_empty() || line.starts_with('#') || line.starts_with("//") { continue; }
        if line == "@endif" || line == "@else" { *i -= 1; break; }

        if let Some(rest) = line.strip_prefix("import ") { out.push(Stmt::Import(rest.trim().trim_matches('"').trim_matches('\'').to_string())); continue; }
        if line == "export" { out.push(Stmt::Export(None)); continue; }
        if let Some(rest) = line.strip_prefix("export {") {
            let names = rest.trim().trim_end_matches('}').split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect();
            out.push(Stmt::Export(Some(names))); continue;
        }
        if let Some(rest) = line.strip_prefix("@warn ") { out.push(Stmt::Warn(rest.to_string())); continue; }
        if let Some(rest) = line.strip_prefix("@error ") { out.push(Stmt::Error(rest.to_string())); continue; }
        if let Some(rest) = line.strip_prefix("@unset ") {
            out.push(Stmt::Unset(rest.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect()));
            continue;
        }
        if let Some(rest) = line.strip_prefix("@if ") {
            let then_b = parse_block(lines, i);
            let mut else_b = vec![];
            if *i < lines.len() && lines[*i].trim() == "@else" {
                *i += 1;
                else_b = parse_block(lines, i);
            }
            if *i >= lines.len() || lines[*i].trim() != "@endif" { panic!("SyntaxError: Expected @endif"); }
            *i += 1;
            out.push(Stmt::If(rest.to_string(), then_b, else_b));
            continue;
        }
        if let Some(eq) = line.find('=') {
            if eq > 0 {
                out.push(Stmt::Assignment(line[..eq].trim().to_string(), line[eq+1..].trim().to_string()));
                continue;
            }
        }
        panic!("SyntaxError: Unexpected token: {}", line);
    }
    out
}

fn resolve_imports(program: Program, cwd: &str, stack: Vec<String>, seen: &mut HashSet<String>) -> Program {
    let mut out = vec![];
    for s in program.statements {
        match s {
            Stmt::Import(path) => {
                let full = Path::new(cwd).join(&path).to_string_lossy().to_string();
                if stack.contains(&full) { panic!("Circular import detected"); }
                if seen.contains(&full) { continue; }
                seen.insert(full.clone());
                let content = fs::read_to_string(&full).unwrap_or_default();
                let nested = parse(&content, Some(&full));
                let dir = Path::new(&full).parent().unwrap_or(Path::new(".")).to_string_lossy().to_string();
                let mut st = stack.clone(); st.push(full);
                let resolved = resolve_imports(nested, &dir, st, seen);
                out.extend(resolved.statements);
            }
            _ => out.push(s),
        }
    }
    Program { filename: program.filename, statements: out }
}

pub fn evaluate(program: &Program, mut initial: HashMap<String, String>, options: HashMap<String, String>) -> HashMap<String, String> {
    let cwd = options.get("cwd").cloned().unwrap_or(".".to_string());
    let resolved = resolve_imports(program.clone(), &cwd, vec![], &mut HashSet::new());
    let mut unsets: HashSet<String> = HashSet::new();
    let mut exports: Option<HashSet<String>> = None;
    let mut resolving: Vec<String> = vec![];

    fn truthy(v: &str) -> bool { v != "false" && v != "0" && v != "null" && !v.is_empty() }

    fn split_args(s: &str) -> Vec<String> {
        let mut out = vec![]; let mut cur = String::new(); let mut depth = 0i32; let mut quote: Option<char> = None;
        for (idx, ch) in s.chars().enumerate() {
            if (ch == '\'' || ch == '"') && (idx == 0 || s.chars().nth(idx - 1).unwrap_or('\0') != '\\') {
                quote = if quote.is_none() { Some(ch) } else if quote == Some(ch) { None } else { quote };
            }
            if quote.is_none() {
                if ch == '(' { depth += 1; }
                if ch == ')' { depth -= 1; }
                if ch == ',' && depth == 0 { if !cur.trim().is_empty() { out.push(cur.trim().to_string()); } cur.clear(); continue; }
            }
            cur.push(ch);
        }
        if !cur.trim().is_empty() { out.push(cur.trim().to_string()); }
        out
    }

    fn call_fn(name: &str, args: Vec<String>, vars: &HashMap<String, String>) -> String {
        match name {
            "upper" => args.get(0).cloned().unwrap_or_default().to_uppercase(),
            "lower" => args.get(0).cloned().unwrap_or_default().to_lowercase(),
            "trim" => args.get(0).cloned().unwrap_or_default().trim().to_string(),
            "len" => args.get(0).cloned().unwrap_or_default().len().to_string(),
            "join" => args.join(""),
            "env" => std::env::var(args.get(0).cloned().unwrap_or_default()).unwrap_or_default(),
            "default" => {
                let a0 = args.get(0).cloned().unwrap_or_default();
                if a0.is_empty() || a0 == "null" { args.get(1).cloned().unwrap_or_default() } else { a0 }
            }
            "exists" => vars.contains_key(&args.get(0).cloned().unwrap_or_default()).to_string(),
            _ => panic!("Unknown function: {}()", name),
        }
    }

    fn resolve_var(name: &str, vars: &HashMap<String, String>, resolving: &mut Vec<String>) -> String {
        if resolving.contains(&name.to_string()) { panic!("Circular reference detected"); }
        if let Some(v) = vars.get(name) {
            if v.starts_with('$') {
                resolving.push(name.to_string());
                let r = expand(v, vars, resolving);
                resolving.pop();
                r
            } else { v.clone() }
        } else {
            std::env::var(name).unwrap_or_default()
        }
    }

    fn expand(s: &str, vars: &HashMap<String, String>, resolving: &mut Vec<String>) -> String {
        let mut out = String::new();
        let bytes = s.as_bytes();
        let mut i = 0usize;
        while i < bytes.len() {
            if bytes[i] == b'$' {
                if i + 1 < bytes.len() && bytes[i + 1] == b'{' {
                    let mut j = i + 2;
                    while j < bytes.len() && bytes[j] != b'}' { j += 1; }
                    let name = &s[i + 2..j.min(bytes.len())];
                    out.push_str(&resolve_var(name, vars, resolving));
                    i = if j < bytes.len() { j + 1 } else { j };
                    continue;
                }
                let mut j = i + 1;
                while j < bytes.len() && ((bytes[j] as char).is_alphanumeric() || bytes[j] == b'_') { j += 1; }
                if j > i + 1 {
                    let name = &s[i + 1..j];
                    out.push_str(&resolve_var(name, vars, resolving));
                    i = j;
                    continue;
                }
            }
            out.push(bytes[i] as char);
            i += 1;
        }
        out
    }

    fn expr(raw: &str, vars: &HashMap<String, String>, resolving: &mut Vec<String>) -> String {
        let v = raw.trim();
        if v == "true" || v == "false" || v == "null" { return v.to_string(); }
        if v.starts_with('$') {
            let mut name = v.trim_start_matches('$').trim().to_string();
            if name.starts_with('{') && name.ends_with('}') { name = name[1..name.len()-1].to_string(); }
            return resolve_var(&name, vars, resolving);
        }
        if (v.starts_with('"') && v.ends_with('"')) || (v.starts_with('\'') && v.ends_with('\'')) {
            return expand(&v[1..v.len()-1], vars, resolving);
        }
        if let Some(lp) = v.find('(') {
            if v.ends_with(')') && lp > 0 {
                let name = &v[..lp];
                if name.chars().all(|c| c.is_alphanumeric() || c == '_') {
                    let args = split_args(&v[lp+1..v.len()-1]).into_iter().map(|a| expr(&a, vars, resolving)).collect();
                    return call_fn(name, args, vars);
                }
            }
        }
        if let Some(pos) = v.find("??") {
            let l = expr(&v[..pos], vars, resolving);
            if l.is_empty() || l == "null" { return expr(&v[pos+2..], vars, resolving); }
            return l;
        }
        if let Some(pos) = v.find("||") {
            let l = expr(&v[..pos], vars, resolving);
            if truthy(&l) { return l; }
            return expr(&v[pos+2..], vars, resolving);
        }
        if let Some(pos) = v.find("&&") {
            let l = expr(&v[..pos], vars, resolving);
            let r = expr(&v[pos+2..], vars, resolving);
            return (truthy(&l) && truthy(&r)).to_string();
        }
        if v.chars().all(|c| c.is_alphanumeric() || c == '_') {
            return vars.get(v).cloned().unwrap_or_else(|| panic!("ReferenceError: Undefined variable: {}", v));
        }
        expand(v, vars, resolving)
    }

    fn eval_stmt(s: &Stmt, vars: &mut HashMap<String, String>, exports: &mut Option<HashSet<String>>, unsets: &mut HashSet<String>, resolving: &mut Vec<String>) {
        match s {
            Stmt::Assignment(k, v) => { let e = expr(v, vars, resolving); vars.insert(k.clone(), e); }
            Stmt::Unset(names) => { for n in names { unsets.insert(n.clone()); vars.remove(n); } }
            Stmt::Warn(m) => eprintln!("[Warning] {}", expr(m, vars, resolving)),
            Stmt::Error(m) => panic!("DirectiveError: {}", expr(m, vars, resolving)),
            Stmt::Export(None) => { *exports = None; }
            Stmt::Export(Some(names)) => {
                if exports.is_none() { *exports = Some(names.iter().cloned().collect()); }
                else { for n in names { exports.as_mut().unwrap().insert(n.clone()); } }
            }
            Stmt::If(c, t, e) => {
                let branch = if truthy(&expr(c, vars, resolving)) { t } else { e };
                for x in branch { eval_stmt(x, vars, exports, unsets, resolving); }
            }
            Stmt::Import(_) => {}
        }
    }

    for s in &resolved.statements {
        eval_stmt(s, &mut initial, &mut exports, &mut unsets, &mut resolving);
    }

    let mut out = HashMap::new();
    if let Some(ex) = exports {
        for k in ex { if let Some(v) = initial.get(&k) { if !unsets.contains(&k) { out.insert(k.clone(), v.clone()); } } }
    } else {
        for (k, v) in &initial { if !unsets.contains(k) { out.insert(k.clone(), v.clone()); } }
    }
    out
}

pub fn load(file: &str, cwd: &str, override_env: bool, strict: bool) -> HashMap<String, String> {
    let path = format!("{}/{}", cwd, file);
    let text = fs::read_to_string(path).unwrap_or_default();
    let env = evaluate(&parse(&text, Some(file)), HashMap::new(), HashMap::from([("cwd".to_string(), cwd.to_string()), ("strict".to_string(), strict.to_string())]));
    if override_env { for (k, v) in &env { std::env::set_var(k, v); } }
    env
}
