module Nenv
  class NenvError < StandardError; end
  class SyntaxError < NenvError; end
  class ReferenceError < NenvError; end
  class CircularImportError < NenvError; end
  class CircularReferenceError < NenvError; end
  class EvaluationError < NenvError; end
  class DirectiveError < NenvError; end

  module_function

  def parse(text, filename='unknown')
    lines = text.split(/\r?\n/)
    i = 0
    { 'type' => 'Program', 'filename' => filename, 'pos' => { 'line' => 1, 'column' => 1 }, 'statements' => parse_block(lines, i) }
  end

  def parse_block(lines, i)
    out = []
    while i < lines.length
      line = lines[i].strip
      i += 1
      next if line.empty? || line.start_with?('#') || line.start_with?('//')

      if line == '@endif' || line == '@else'
        i -= 1
        break
      end

      if line.start_with?('import ')
        out << { 'type' => 'ImportStatement', 'path' => line.sub(/^import\s+/, '').strip.gsub(/\A["']|["']\z/, '') }
        next
      end

      if line == 'export'
        out << { 'type' => 'ExportStatement', 'names' => nil }
        next
      end

      if line.start_with?('export {')
        names = line.sub(/^export\s*\{/, '').sub(/\}\s*$/, '').split(',').map(&:strip).reject(&:empty?)
        out << { 'type' => 'ExportStatement', 'names' => names }
        next
      end

      if line.start_with?('@warn ')
        out << { 'type' => 'WarnDirective', 'message' => line.sub(/^@warn\s+/, '') }
        next
      end

      if line.start_with?('@error ')
        out << { 'type' => 'ErrorDirective', 'message' => line.sub(/^@error\s+/, '') }
        next
      end

      if line.start_with?('@unset ')
        out << { 'type' => 'UnsetDirective', 'names' => line.sub(/^@unset\s+/, '').split(',').map(&:strip).reject(&:empty?) }
        next
      end

      if line.start_with?('@if ')
        cond = line.sub(/^@if\s+/, '')
        then_branch, i = parse_block(lines, i)
        else_branch = nil
        if i < lines.length && lines[i].strip == '@else'
          i += 1
          else_branch, i = parse_block(lines, i)
        end
        raise SyntaxError, 'Expected @endif' if i >= lines.length || lines[i].strip != '@endif'
        i += 1
        out << { 'type' => 'IfBlock', 'condition' => cond, 'thenBranch' => then_branch, 'elseBranch' => else_branch }
        next
      end

      m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
      if m
        out << { 'type' => 'Assignment', 'name' => m[1], 'value' => m[2] }
        next
      end

      raise SyntaxError, "Unexpected token: #{line}"
    end
    [out, i]
  end

  def resolve_imports(program, cwd='.', stack=[], seen={})
    out = []
    program['statements'].each do |stmt|
      if stmt['type'] == 'ImportStatement'
        full = File.expand_path(stmt['path'], cwd)
        raise CircularImportError, "Circular import detected: #{(stack + [full]).join(' -> ')}" if stack.include?(full)
        next if seen[full]

        seen[full] = true
        nested = parse(File.read(full), full)
        resolved = resolve_imports(nested, File.dirname(full), stack + [full], seen)
        out.concat(resolved['statements'])
      else
        out << stmt
      end
    end
    { 'type' => 'Program', 'filename' => program['filename'], 'pos' => program['pos'], 'statements' => out }
  end

  def evaluate(program, initial_vars={}, options={})
    resolved = resolve_imports(program, options[:cwd] || '.')
    ctx = { vars: initial_vars.dup, exports: nil, unsets: {}, resolving: [] }
    resolved['statements'].each { |s| eval_stmt(s, ctx) }

    out = {}
    if ctx[:exports].nil?
      ctx[:vars].each { |k, v| out[k] = v if !ctx[:unsets][k] && !v.nil? }
    else
      ctx[:exports].each { |k| out[k] = ctx[:vars][k] if ctx[:vars].key?(k) && !ctx[:unsets][k] && !ctx[:vars][k].nil? }
    end
    out
  end

  def eval_stmt(s, ctx)
    case s['type']
    when 'Assignment'
      ctx[:vars][s['name']] = eval_expr(s['value'], ctx)
    when 'ExportStatement'
      if s['names'].nil?
        ctx[:exports] = nil
      elsif ctx[:exports].nil?
        ctx[:exports] = s['names'].dup
      else
        ctx[:exports] |= s['names']
      end
    when 'UnsetDirective'
      s['names'].each { |n| ctx[:unsets][n] = true; ctx[:vars].delete(n) }
    when 'WarnDirective'
      warn("[Warning] #{eval_expr(s['message'], ctx)}")
    when 'ErrorDirective'
      raise DirectiveError, eval_expr(s['message'], ctx)
    when 'IfBlock'
      branch = truthy(eval_expr(s['condition'], ctx)) ? s['thenBranch'] : (s['elseBranch'] || [])
      branch.each { |x| eval_stmt(x, ctx) }
    end
  end

  def eval_expr(expr, ctx)
    v = expr.strip
    return v if %w[true false null].include?(v)

    if v =~ /^\$\{?(\w+)\}?$/
      return resolve_var($1, ctx)
    end

    if v =~ /^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/
      fn = $1
      args = split_args($2).map { |a| eval_expr(a, ctx) }
      return call_fn(fn, args, ctx)
    end

    if (v.start_with?('"') && v.end_with?('"')) || (v.start_with?("'") && v.end_with?("'"))
      return expand_vars(v[1..-2], ctx)
    end

    if v =~ /^[A-Za-z_][A-Za-z0-9_]*$/
      raise ReferenceError, "Undefined variable: #{v}" unless ctx[:vars].key?(v)
      return ctx[:vars][v]
    end

    if v.include?('??')
      l, r = v.split('??', 2)
      lv = eval_expr(l, ctx)
      return (lv == '' || lv == 'null') ? eval_expr(r, ctx) : lv
    end

    if v.include?('||')
      l, r = v.split('||', 2)
      lv = eval_expr(l, ctx)
      return truthy(lv) ? lv : eval_expr(r, ctx)
    end

    if v.include?('&&')
      l, r = v.split('&&', 2)
      return (truthy(eval_expr(l, ctx)) && truthy(eval_expr(r, ctx))).to_s
    end

    %w[== != <= >= < >].each do |op|
      next unless v.include?(op)
      l, r = v.split(op, 2).map { |x| eval_expr(x, ctx) }
      return case op
             when '==' then (l == r).to_s
             when '!=' then (l != r).to_s
             when '<' then (l.to_f < r.to_f).to_s
             when '>' then (l.to_f > r.to_f).to_s
             when '<=' then (l.to_f <= r.to_f).to_s
             when '>=' then (l.to_f >= r.to_f).to_s
             end
    end

    %w[+ - * / %].each do |op|
      next unless v.include?(op)
      l, r = v.split(op, 2).map { |x| eval_expr(x, ctx).to_f }
      raise EvaluationError, 'Division by zero' if op == '/' && r == 0.0
      return case op
             when '+' then (l + r).to_s
             when '-' then (l - r).to_s
             when '*' then (l * r).to_s
             when '/' then (l / r).to_s
             when '%' then (l % r).to_s
             end
    end

    expand_vars(v, ctx)
  end

  def split_args(s)
    out = []
    cur = +''
    depth = 0
    quote = nil
    s.each_char.with_index do |ch, idx|
      if (ch == '"' || ch == "'") && (idx == 0 || s[idx - 1] != '\\')
        quote = quote == ch ? nil : (quote || ch)
      end
      if quote.nil?
        depth += 1 if ch == '('
        depth -= 1 if ch == ')'
        if ch == ',' && depth.zero?
          out << cur.strip unless cur.strip.empty?
          cur.clear
          next
        end
      end
      cur << ch
    end
    out << cur.strip unless cur.strip.empty?
    out
  end

  def call_fn(name, args, ctx)
    case name
    when 'upper' then (args[0] || '').upcase
    when 'lower' then (args[0] || '').downcase
    when 'trim' then (args[0] || '').strip
    when 'len' then (args[0] || '').length.to_s
    when 'join' then args.join('')
    when 'env' then ENV[args[0] || ''] || ''
    when 'default'
      a = args[0] || ''
      (a == '' || a == 'null') ? (args[1] || '') : a
    when 'exists' then ctx[:vars].key?(args[0] || '').to_s
    else
      raise EvaluationError, "Unknown function: #{name}()"
    end
  end

  def expand_vars(s, ctx)
    s.gsub(/\$\{?(\w+)\}?/) { resolve_var(Regexp.last_match(1), ctx) }
  end

  def resolve_var(name, ctx)
    raise CircularReferenceError, "Circular reference detected: #{(ctx[:resolving] + [name]).join(' -> ')}" if ctx[:resolving].include?(name)
    return ENV[name] || '' unless ctx[:vars].key?(name)

    v = ctx[:vars][name].to_s
    if v.start_with?('$')
      ctx[:resolving] << name
      r = expand_vars(v, ctx)
      ctx[:resolving].pop
      return r
    end
    v
  end

  def truthy(v)
    !%w[false 0 null].include?(v) && !v.to_s.empty?
  end

  def load(file='.env', cwd='.', override=true, strict=false)
    out = evaluate(parse(File.read(File.expand_path(file, cwd)), file), {}, { cwd: cwd, strict: strict })
    out.each { |k, v| ENV[k] = v } if override
    out
  end
end
