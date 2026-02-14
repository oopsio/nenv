<?php
namespace Nenv;

class NenvError extends \Exception {}
class SyntaxError extends NenvError {}
class ReferenceError extends NenvError {}
class CircularImportError extends NenvError {}
class CircularReferenceError extends NenvError {}
class EvaluationError extends NenvError {}
class DirectiveError extends NenvError {}

function parse(string $text, string $filename='unknown'): array {
    $lines = preg_split('/\r?\n/', $text);
    $i = 0;
    $statements = parseBlock($lines, $i, $filename);
    return ['type'=>'Program','statements'=>$statements,'filename'=>$filename,'pos'=>['line'=>1,'column'=>1]];
}

function parseBlock(array $lines, int &$i, string $filename): array {
    $out = [];
    while ($i < count($lines)) {
        $raw = $lines[$i];
        $line = trim($raw);
        $i++;
        if ($line === '' || str_starts_with($line, '#') || str_starts_with($line, '//')) continue;
        if ($line === '@endif' || $line === '@else') { $i--; break; }
        if (str_starts_with($line, 'import ')) {
            $out[] = ['type'=>'ImportStatement','path'=>trim(trim(substr($line,7)), '"\'' )];
            continue;
        }
        if ($line === 'export') { $out[]=['type'=>'ExportStatement','names'=>null]; continue; }
        if (str_starts_with($line, 'export {')) {
            $inside = trim($line);
            $inside = trim(substr($inside, 7));
            $inside = trim($inside, '{} ');
            $names = array_values(array_filter(array_map('trim', explode(',', $inside)), fn($x)=>$x!==''));
            $out[]=['type'=>'ExportStatement','names'=>$names];
            continue;
        }
        if (str_starts_with($line, '@warn ')) { $out[]=['type'=>'WarnDirective','message'=>substr($line,6)]; continue; }
        if (str_starts_with($line, '@error ')) { $out[]=['type'=>'ErrorDirective','message'=>substr($line,7)]; continue; }
        if (str_starts_with($line, '@unset ')) {
            $names = array_values(array_filter(array_map('trim', explode(',', substr($line,7))), fn($x)=>$x!==''));
            $out[]=['type'=>'UnsetDirective','names'=>$names];
            continue;
        }
        if (str_starts_with($line, '@if ')) {
            $cond = substr($line,4);
            $thenBranch = parseBlock($lines, $i, $filename);
            $elseBranch = null;
            if ($i < count($lines) && trim($lines[$i]) === '@else') {
                $i++;
                $elseBranch = parseBlock($lines, $i, $filename);
            }
            if ($i >= count($lines) || trim($lines[$i]) !== '@endif') {
                throw new SyntaxError('Expected @endif');
            }
            $i++;
            $out[]=['type'=>'IfBlock','condition'=>$cond,'thenBranch'=>$thenBranch,'elseBranch'=>$elseBranch];
            continue;
        }
        if (preg_match('/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/', $line, $m)) {
            $out[]=['type'=>'Assignment','name'=>$m[1],'value'=>$m[2]];
            continue;
        }
        throw new SyntaxError("Unexpected token: {$line}");
    }
    return $out;
}

function resolveImports(array $program, string $cwd='.', array &$stack=[], array &$seen=[]): array {
    $out = [];
    foreach ($program['statements'] as $stmt) {
        if (($stmt['type'] ?? '') === 'ImportStatement') {
            $full = realpath($cwd . DIRECTORY_SEPARATOR . $stmt['path']) ?: ($cwd . DIRECTORY_SEPARATOR . $stmt['path']);
            if (in_array($full, $stack, true)) throw new CircularImportError('Circular import detected: ' . implode(' -> ', array_merge($stack, [$full])));
            if (isset($seen[$full])) continue;
            $seen[$full] = true;
            $stack[] = $full;
            $nested = parse(file_get_contents($full), $full);
            $resolved = resolveImports($nested, dirname($full), $stack, $seen);
            foreach ($resolved['statements'] as $s) $out[] = $s;
            array_pop($stack);
        } else {
            $out[] = $stmt;
        }
    }
    return ['type'=>'Program','statements'=>$out,'filename'=>$program['filename'],'pos'=>$program['pos']];
}

function evaluate(array $program, array $initialVars=[], array $options=[]): array {
    $cwd = $options['cwd'] ?? '.';
    $resolved = resolveImports($program, $cwd);
    $ctx = ['vars'=>$initialVars, 'exports'=>null, 'unsets'=>[], 'resolving'=>[]];
    foreach ($resolved['statements'] as $s) evalStmt($s, $ctx);
    $out = [];
    if ($ctx['exports'] === null) {
        foreach ($ctx['vars'] as $k=>$v) if (!isset($ctx['unsets'][$k]) && $v !== null) $out[$k] = $v;
    } else {
        foreach ($ctx['exports'] as $k) if (!isset($ctx['unsets'][$k]) && array_key_exists($k, $ctx['vars']) && $ctx['vars'][$k] !== null) $out[$k] = $ctx['vars'][$k];
    }
    return $out;
}

function evalStmt(array $s, array &$ctx): void {
    $t = $s['type'];
    if ($t === 'Assignment') {
        $ctx['vars'][$s['name']] = evalExpr($s['value'], $ctx);
        return;
    }
    if ($t === 'ExportStatement') {
        if ($s['names'] === null) $ctx['exports'] = null;
        else if ($ctx['exports'] === null) $ctx['exports'] = $s['names'];
        else $ctx['exports'] = array_values(array_unique(array_merge($ctx['exports'], $s['names'])));
        return;
    }
    if ($t === 'UnsetDirective') {
        foreach ($s['names'] as $n) { $ctx['unsets'][$n]=true; unset($ctx['vars'][$n]); }
        return;
    }
    if ($t === 'WarnDirective') { fwrite(STDERR, '[Warning] ' . evalExpr($s['message'], $ctx) . PHP_EOL); return; }
    if ($t === 'ErrorDirective') throw new DirectiveError(evalExpr($s['message'], $ctx));
    if ($t === 'IfBlock') {
        $branch = isTruthy(evalExpr($s['condition'], $ctx)) ? $s['thenBranch'] : ($s['elseBranch'] ?? []);
        foreach ($branch as $x) evalStmt($x, $ctx);
        return;
    }
}

function evalExpr(string $expr, array &$ctx): string {
    $v = trim($expr);
    if ($v === 'null') return 'null';
    if ($v === 'true' || $v === 'false') return $v;
    if (preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $v)) {
        if (!array_key_exists($v, $ctx['vars'])) throw new ReferenceError("Undefined variable: {$v}");
        return (string)$ctx['vars'][$v];
    }
    if (preg_match('/^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/', $v, $m)) {
        $fn = $m[1];
        $args = splitArgs($m[2]);
        $values = array_map(fn($a)=>evalExpr($a, $ctx), $args);
        return callFn($fn, $values, $ctx);
    }
    if ((str_starts_with($v, '"') && str_ends_with($v, '"')) || (str_starts_with($v, "'") && str_ends_with($v, "'"))) {
        $inner = substr($v, 1, -1);
        return expandVars($inner, $ctx);
    }
    if (preg_match('/^\$\{?(\w+)\}?$/', $v, $m)) return resolveVar($m[1], $ctx);
    if (strpos($v, '??') !== false) { [$l,$r] = explode('??', $v, 2); $lv = evalExpr($l, $ctx); return ($lv===''||$lv==='null') ? evalExpr($r,$ctx) : $lv; }
    if (strpos($v, '||') !== false) { [$l,$r] = explode('||', $v, 2); $lv = evalExpr($l, $ctx); return isTruthy($lv) ? $lv : evalExpr($r,$ctx); }
    if (strpos($v, '&&') !== false) { [$l,$r] = explode('&&', $v, 2); return isTruthy(evalExpr($l,$ctx)) && isTruthy(evalExpr($r,$ctx)) ? 'true':'false'; }
    foreach (['==','!=','<=','>=','<','>'] as $op) {
        $pos = strpos($v, $op);
        if ($pos !== false) {
            $l = evalExpr(substr($v,0,$pos),$ctx); $r = evalExpr(substr($v,$pos+strlen($op)),$ctx);
            $ok = match($op){ '==' => $l===$r, '!=' => $l!==$r, '<' => (float)$l < (float)$r, '>' => (float)$l > (float)$r, '<=' => (float)$l <= (float)$r, '>=' => (float)$l >= (float)$r };
            return $ok ? 'true':'false';
        }
    }
    foreach (['+','-','*','/','%'] as $op) {
        $pos = strpos($v, $op);
        if ($pos !== false) {
            $l = (float)evalExpr(substr($v,0,$pos),$ctx); $r = (float)evalExpr(substr($v,$pos+1),$ctx);
            if ($op==='/' && $r==0.0) throw new EvaluationError('Division by zero');
            $n = match($op){ '+'=>$l+$r, '-'=>$l-$r, '*'=>$l*$r, '/'=>$l/$r, '%'=>fmod($l,$r) };
            return (string)$n;
        }
    }
    return expandVars($v, $ctx);
}

function splitArgs(string $s): array {
    $out=[]; $cur=''; $depth=0; $quote='';
    for ($i=0; $i<strlen($s); $i++) {
        $ch = $s[$i];
        if (($ch==='"' || $ch==="'") && ($i===0 || $s[$i-1] !== '\\')) {
            if ($quote==='') $quote=$ch; else if ($quote===$ch) $quote='';
        }
        if ($quote==='') {
            if ($ch==='(') $depth++;
            if ($ch===')') $depth--;
            if ($ch===',' && $depth===0) { $out[] = trim($cur); $cur=''; continue; }
        }
        $cur .= $ch;
    }
    if (trim($cur)!=='') $out[] = trim($cur);
    return $out;
}

function callFn(string $name, array $args, array &$ctx): string {
    return match($name) {
        'upper' => strtoupper($args[0] ?? ''),
        'lower' => strtolower($args[0] ?? ''),
        'trim' => trim($args[0] ?? ''),
        'len' => (string)strlen($args[0] ?? ''),
        'join' => implode('', $args),
        'env' => getenv($args[0] ?? '') ?: '',
        'default' => (($args[0] ?? '') === '' || ($args[0] ?? '') === 'null') ? ($args[1] ?? '') : ($args[0] ?? ''),
        'exists' => array_key_exists($args[0] ?? '', $ctx['vars']) ? 'true' : 'false',
        default => throw new EvaluationError("Unknown function: {$name}()"),
    };
}

function expandVars(string $s, array &$ctx): string {
    return preg_replace_callback('/\$\{?(\w+)\}?/', fn($m)=>resolveVar($m[1], $ctx), $s);
}

function resolveVar(string $name, array &$ctx): string {
    if (in_array($name, $ctx['resolving'], true)) throw new CircularReferenceError('Circular reference detected: ' . implode(' -> ', array_merge($ctx['resolving'], [$name])));
    if (!array_key_exists($name, $ctx['vars'])) return getenv($name) ?: '';
    $v = (string)$ctx['vars'][$name];
    if (str_starts_with($v, '$')) {
        $ctx['resolving'][] = $name;
        $r = expandVars($v, $ctx);
        array_pop($ctx['resolving']);
        return $r;
    }
    return $v;
}

function isTruthy(string $v): bool { return !in_array($v, ['false','0','','null'], true); }

function load(string $file='.env', string $cwd='.', bool $override=true, bool $strict=false): array {
    $path = $cwd . DIRECTORY_SEPARATOR . $file;
    $prog = parse(file_get_contents($path), $file);
    $out = evaluate($prog, [], ['cwd'=>$cwd, 'strict'=>$strict]);
    if ($override) foreach ($out as $k=>$v) putenv("{$k}={$v}");
    return $out;
}
