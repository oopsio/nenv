package nenv

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

type Stmt struct {
	Type       string
	Name       string
	Value      string
	Path       string
	Names      []string
	Message    string
	Condition  string
	ThenBranch []Stmt
	ElseBranch []Stmt
}

type Program struct {
	Type      string
	Statements []Stmt
	Filename  string
}

var varRe = regexp.MustCompile(`\$\{?(\w+)\}?`)

func Parse(text, filename string) Program {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	i := 0
	stmts := parseBlock(lines, &i)
	return Program{Type: "Program", Statements: stmts, Filename: filename}
}

func parseBlock(lines []string, i *int) []Stmt {
	out := []Stmt{}
	for *i < len(lines) {
		line := strings.TrimSpace(lines[*i])
		*i++
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "//") {
			continue
		}
		if line == "@endif" || line == "@else" {
			*i--
			break
		}
		if strings.HasPrefix(line, "import ") {
			out = append(out, Stmt{Type: "ImportStatement", Path: strings.Trim(strings.TrimSpace(strings.TrimPrefix(line, "import ")), "\"'")})
			continue
		}
		if line == "export" {
			out = append(out, Stmt{Type: "ExportStatement", Names: nil})
			continue
		}
		if strings.HasPrefix(line, "export {") {
			inside := strings.TrimSpace(strings.TrimPrefix(line, "export"))
			inside = strings.Trim(inside, "{} ")
			names := []string{}
			for _, n := range strings.Split(inside, ",") {
				n = strings.TrimSpace(n)
				if n != "" {
					names = append(names, n)
				}
			}
			out = append(out, Stmt{Type: "ExportStatement", Names: names})
			continue
		}
		if strings.HasPrefix(line, "@warn ") {
			out = append(out, Stmt{Type: "WarnDirective", Message: strings.TrimPrefix(line, "@warn ")})
			continue
		}
		if strings.HasPrefix(line, "@error ") {
			out = append(out, Stmt{Type: "ErrorDirective", Message: strings.TrimPrefix(line, "@error ")})
			continue
		}
		if strings.HasPrefix(line, "@unset ") {
			names := []string{}
			for _, n := range strings.Split(strings.TrimPrefix(line, "@unset "), ",") {
				n = strings.TrimSpace(n)
				if n != "" {
					names = append(names, n)
				}
			}
			out = append(out, Stmt{Type: "UnsetDirective", Names: names})
			continue
		}
		if strings.HasPrefix(line, "@if ") {
			cond := strings.TrimPrefix(line, "@if ")
			thenBranch := parseBlock(lines, i)
			elseBranch := []Stmt(nil)
			if *i < len(lines) && strings.TrimSpace(lines[*i]) == "@else" {
				*i++
				elseBranch = parseBlock(lines, i)
			}
			if *i >= len(lines) || strings.TrimSpace(lines[*i]) != "@endif" {
				panic("SyntaxError: Expected @endif")
			}
			*i++
			out = append(out, Stmt{Type: "IfBlock", Condition: cond, ThenBranch: thenBranch, ElseBranch: elseBranch})
			continue
		}
		if idx := strings.Index(line, "="); idx > 0 {
			out = append(out, Stmt{Type: "Assignment", Name: strings.TrimSpace(line[:idx]), Value: strings.TrimSpace(line[idx+1:])})
			continue
		}
		panic("SyntaxError: Unexpected token: " + line)
	}
	return out
}

func resolveImports(p Program, cwd string, stack []string, seen map[string]bool) Program {
	out := []Stmt{}
	for _, s := range p.Statements {
		if s.Type == "ImportStatement" {
			full := filepath.Join(cwd, s.Path)
			for _, x := range stack {
				if x == full {
					panic("Circular import detected")
				}
			}
			if seen[full] {
				continue
			}
			seen[full] = true
			b, err := os.ReadFile(full)
			if err != nil {
				panic(err)
			}
			nested := resolveImports(Parse(string(b), full), filepath.Dir(full), append(stack, full), seen)
			out = append(out, nested.Statements...)
		} else {
			out = append(out, s)
		}
	}
	p.Statements = out
	return p
}

func Evaluate(program Program, initialVars map[string]string, options map[string]any) map[string]string {
	cwd := "."
	if x, ok := options["cwd"]; ok {
		cwd = x.(string)
	}
	p := resolveImports(program, cwd, []string{}, map[string]bool{})
	ctx := map[string]any{"vars": map[string]string{}, "exports": ([]string)(nil), "unsets": map[string]bool{}, "resolving": []string{}}
	for k, v := range initialVars {
		ctx["vars"].(map[string]string)[k] = v
	}
	for _, s := range p.Statements {
		evalStmt(s, ctx)
	}
	out := map[string]string{}
	vars := ctx["vars"].(map[string]string)
	unsets := ctx["unsets"].(map[string]bool)
	exp := ctx["exports"].([]string)
	if exp == nil {
		for k, v := range vars {
			if !unsets[k] {
				out[k] = v
			}
		}
	} else {
		for _, k := range exp {
			if v, ok := vars[k]; ok && !unsets[k] {
				out[k] = v
			}
		}
	}
	return out
}

func evalStmt(s Stmt, ctx map[string]any) {
	vars := ctx["vars"].(map[string]string)
	switch s.Type {
	case "Assignment":
		vars[s.Name] = evalExpr(s.Value, ctx)
	case "ExportStatement":
		if s.Names == nil {
			ctx["exports"] = ([]string)(nil)
		} else {
			ex := ctx["exports"].([]string)
			if ex == nil {
				ctx["exports"] = append([]string{}, s.Names...)
			} else {
				ctx["exports"] = append(ex, s.Names...)
			}
		}
	case "UnsetDirective":
		for _, n := range s.Names {
			ctx["unsets"].(map[string]bool)[n] = true
			delete(vars, n)
		}
	case "WarnDirective":
		fmt.Fprintln(os.Stderr, "[Warning]", evalExpr(s.Message, ctx))
	case "ErrorDirective":
		panic(evalExpr(s.Message, ctx))
	case "IfBlock":
		branch := s.ElseBranch
		if isTruthy(evalExpr(s.Condition, ctx)) {
			branch = s.ThenBranch
		}
		for _, x := range branch {
			evalStmt(x, ctx)
		}
	}
}

func evalExpr(expr string, ctx map[string]any) string {
	v := strings.TrimSpace(expr)
	vars := ctx["vars"].(map[string]string)
	if v == "null" || v == "true" || v == "false" {
		return v
	}
	if strings.HasPrefix(v, "$") && len(v) > 1 {
		k := strings.Trim(strings.TrimPrefix(strings.TrimPrefix(v, "${"), "$"), "}")
		return resolveVar(k, ctx)
	}
	if m := regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$`).FindStringSubmatch(v); len(m) > 0 {
		args := splitArgs(m[2])
		vals := []string{}
		for _, a := range args {
			vals = append(vals, evalExpr(a, ctx))
		}
		return callFn(m[1], vals, vars)
	}
	if strings.HasPrefix(v, "\"") && strings.HasSuffix(v, "\"") || strings.HasPrefix(v, "'") && strings.HasSuffix(v, "'") {
		return expandVars(v[1:len(v)-1], ctx)
	}
	if _, ok := vars[v]; ok && regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`).MatchString(v) {
		return vars[v]
	}
	if strings.Contains(v, "??") {
		parts := strings.SplitN(v, "??", 2)
		l := evalExpr(parts[0], ctx)
		if l == "" || l == "null" {
			return evalExpr(parts[1], ctx)
		}
		return l
	}
	if strings.Contains(v, "||") {
		parts := strings.SplitN(v, "||", 2)
		l := evalExpr(parts[0], ctx)
		if isTruthy(l) {
			return l
		}
		return evalExpr(parts[1], ctx)
	}
	if strings.Contains(v, "&&") {
		parts := strings.SplitN(v, "&&", 2)
		if isTruthy(evalExpr(parts[0], ctx)) && isTruthy(evalExpr(parts[1], ctx)) {
			return "true"
		}
		return "false"
	}
	return expandVars(v, ctx)
}

func splitArgs(s string) []string {
	out := []string{}
	cur := ""
	depth := 0
	quote := byte(0)
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if (ch == '\'' || ch == '"') && (i == 0 || s[i-1] != '\\') {
			if quote == 0 {
				quote = ch
			} else if quote == ch {
				quote = 0
			}
		}
		if quote == 0 {
			if ch == '(' {
				depth++
			}
			if ch == ')' {
				depth--
			}
			if ch == ',' && depth == 0 {
				if strings.TrimSpace(cur) != "" {
					out = append(out, strings.TrimSpace(cur))
				}
				cur = ""
				continue
			}
		}
		cur += string(ch)
	}
	if strings.TrimSpace(cur) != "" {
		out = append(out, strings.TrimSpace(cur))
	}
	return out
}

func callFn(name string, args []string, vars map[string]string) string {
	switch name {
	case "upper":
		if len(args) == 0 { return "" }
		return strings.ToUpper(args[0])
	case "lower":
		if len(args) == 0 { return "" }
		return strings.ToLower(args[0])
	case "trim":
		if len(args) == 0 { return "" }
		return strings.TrimSpace(args[0])
	case "len":
		if len(args) == 0 { return "0" }
		return strconv.Itoa(len(args[0]))
	case "join":
		return strings.Join(args, "")
	case "env":
		if len(args) == 0 { return "" }
		return os.Getenv(args[0])
	case "default":
		if len(args) < 2 { return "" }
		if args[0] == "" || args[0] == "null" { return args[1] }
		return args[0]
	case "exists":
		if len(args) == 0 { return "false" }
		if _, ok := vars[args[0]]; ok { return "true" }
		return "false"
	default:
		panic("Unknown function: " + name + "()")
	}
}

func expandVars(s string, ctx map[string]any) string {
	return varRe.ReplaceAllStringFunc(s, func(m string) string {
		k := strings.Trim(strings.TrimPrefix(strings.TrimPrefix(m, "${"), "$"), "}")
		return resolveVar(k, ctx)
	})
}

func resolveVar(name string, ctx map[string]any) string {
	vars := ctx["vars"].(map[string]string)
	res := ctx["resolving"].([]string)
	for _, x := range res {
		if x == name {
			panic("Circular reference detected")
		}
	}
	v, ok := vars[name]
	if !ok {
		return os.Getenv(name)
	}
	if strings.HasPrefix(v, "$") {
		ctx["resolving"] = append(res, name)
		r := expandVars(v, ctx)
		ctx["resolving"] = res
		return r
	}
	return v
}

func isTruthy(v string) bool { return v != "false" && v != "0" && v != "" && v != "null" }

func Load(file, cwd string, override, strict bool) map[string]string {
	b, err := os.ReadFile(filepath.Join(cwd, file))
	if err != nil {
		panic(err)
	}
	out := Evaluate(Parse(string(b), file), map[string]string{}, map[string]any{"cwd": cwd, "strict": strict})
	if override {
		for k, v := range out {
			os.Setenv(k, v)
		}
	}
	return out
}

func MainCLI() {
	in := os.Args
	if len(in) < 2 {
		fmt.Println("nenv load|parse|eval [file]")
		return
	}
	file := ".env"
	if len(in) > 2 {
		file = in[2]
	}
	switch in[1] {
	case "load":
		x, _ := json.MarshalIndent(Load(file, ".", false, false), "", "  ")
		fmt.Println(string(x))
	case "parse":
		b, _ := os.ReadFile(file)
		x, _ := json.MarshalIndent(Parse(string(b), file), "", "  ")
		fmt.Println(string(x))
	case "eval":
		b, _ := os.ReadFile(file)
		x, _ := json.MarshalIndent(Evaluate(Parse(string(b), file), map[string]string{}, map[string]any{"cwd": "."}), "", "  ")
		fmt.Println(string(x))
	default:
		fmt.Println("nenv load|parse|eval [file]")
	}
}
