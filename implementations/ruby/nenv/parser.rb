require_relative 'lexer'
module Nenv
  class Parser
    def initialize(src, filename='unknown')
      @tokens = Lexer.new(src, filename).tokenize
      @i = 0
      @filename = filename
    end
    def parse
      out=[]; skip_nl
      until eof?
        s = stmt
        out << s if s
        skip_nl
      end
      {'type'=>'Program','statements'=>out,'pos'=>{'line'=>1,'column'=>1},'filename'=>@filename}
    end
    def stmt
      t = cur
      return nil if !t || %w[EOF NEWLINE].include?(t['type'])
      return directive if t['type'] == 'AT'
      return import_stmt if t['type'] == 'KEYWORD' && t['value'] == 'import'
      return export_stmt if t['type'] == 'KEYWORD' && t['value'] == 'export'
      return unset_stmt if t['type'] == 'KEYWORD' && t['value'] == 'unset'
      return assignment if t['type'] == 'IDENTIFIER'
      raise error("Unexpected token: #{t['value']}")
    end
    def directive
      p=pos; eat('AT'); d=cur; raise error('Expected directive keyword after @') if !d || d['type']!='KEYWORD'; n=d['value']; adv
      return if_block(p) if n=='if'
      return {'type'=>'UnsetDirective','names'=>ident_list,'pos'=>p,'filename'=>@filename} if n=='unset'
      return {'type'=>'ErrorDirective','message'=>expr,'pos'=>p,'filename'=>@filename} if n=='error'
      return {'type'=>'WarnDirective','message'=>expr,'pos'=>p,'filename'=>@filename} if n=='warn'
      raise error("Unknown directive: @#{n}")
    end
    def if_block(p)
      cond=expr; skip_nl; t=[]
      while !eof? && !%w[endif else].include?(cur['value'])
        s=stmt; t << s if s; skip_nl
      end
      e=nil
      if cur && cur['value']=='else'
        adv; skip_nl; e=[]
        while !eof? && cur['value']!='endif'
          s=stmt; e << s if s; skip_nl
        end
      end
      raise error('Expected @endif') if !cur || cur['value']!='endif'
      adv
      {'type'=>'IfBlock','condition'=>cond,'thenBranch'=>t,'elseBranch'=>e,'pos'=>p,'filename'=>@filename}
    end
    def import_stmt
      p=pos; eat('KEYWORD','import'); s=cur; raise error('Expected string path after import') if !s || s['type']!='STRING'; adv
      {'type'=>'ImportStatement','path'=>s['value'],'pos'=>p,'filename'=>@filename}
    end
    def export_stmt
      p=pos; eat('KEYWORD','export')
      if cur && cur['type']=='LBRACE'
        adv; n=ident_list; eat('RBRACE'); return {'type'=>'ExportStatement','names'=>n,'pos'=>p,'filename'=>@filename}
      end
      raise error('Use format: export { NAME }  or export NAME = VALUE is not supported yet') if cur && cur['type']=='IDENTIFIER'
      {'type'=>'ExportStatement','names'=>nil,'pos'=>p,'filename'=>@filename}
    end
    def unset_stmt; p=pos; eat('KEYWORD','unset'); {'type'=>'UnsetDirective','names'=>ident_list,'pos'=>p,'filename'=>@filename}; end
    def assignment; p=pos; n=cur['value']; eat('IDENTIFIER'); eat('ASSIGN'); {'type'=>'Assignment','name'=>n,'value'=>expr,'pos'=>p,'filename'=>@filename}; end
    def expr; primary; end
    def primary
      t=cur; raise error('Unexpected end of input') if !t
      p={'line'=>t['line'],'column'=>t['column']}
      if t['type']=='STRING'; adv; return {'type'=>'StringLiteral','value'=>t['value'],'pos'=>p,'filename'=>@filename}; end
      if t['type']=='NUMBER'; adv; return {'type'=>'NumberLiteral','value'=>t['value'].to_f,'pos'=>p,'filename'=>@filename}; end
      if t['type']=='KEYWORD' && %w[true false].include?(t['value']); adv; return {'type'=>'BooleanLiteral','value'=>t['value']=='true','pos'=>p,'filename'=>@filename}; end
      if t['type']=='KEYWORD' && t['value']=='null'; adv; return {'type'=>'NullLiteral','pos'=>p,'filename'=>@filename}; end
      if t['type']=='IDENTIFIER'; adv; return {'type'=>'Identifier','name'=>t['value'],'pos'=>p,'filename'=>@filename}; end
      if t['type']=='DOLLAR'; adv; n=cur['value']; eat('IDENTIFIER'); return {'type'=>'VariableRef','name'=>n,'pos'=>p,'filename'=>@filename}; end
      raise error("Unexpected token: #{t['value']}")
    end
    def ident_list
      out=[]
      while cur && cur['type']=='IDENTIFIER'
        out << cur['value']; adv
        adv if cur && cur['type']=='COMMA'
      end
      out
    end
    def skip_nl; adv while cur && cur['type']=='NEWLINE'; end
    def cur; @tokens[@i]; end
    def adv; @i += 1 if @i < @tokens.length; end
    def eat(t,v=nil); c=cur; raise error("Expected #{t}, got #{c && c['type']}") if !c || c['type'] != t; raise error("Expected #{v}, got #{c['value']}") if v && c['value'] != v; adv; c; end
    def eof?; !cur || cur['type']=='EOF'; end
    def pos; c=cur; {'line'=>c ? c['line'] : 0,'column'=>c ? c['column'] : 0}; end
    def error(msg); SyntaxError.new("Syntax Error: #{msg}", pos['line'], pos['column'], @filename); end
  end
  def self.parse(text, filename='unknown'); Parser.new(text, filename).parse; end
end
