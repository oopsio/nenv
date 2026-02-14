module Nenv
  KEYWORDS = %w[import export true false null if else endif unset error warn].freeze
  class Lexer
    def initialize(src, filename='unknown')
      @src = src
      @filename = filename
      @i = 0
      @line = 1
      @col = 1
      @tokens = []
    end
    def tokenize
      while @i < @src.length
        skip_ws
        break if @i >= @src.length
        ch = @src[@i]
        if ch == "\n"
          tok('NEWLINE', "\n"); adv; @line += 1; @col = 1; next
        end
        if ch == '#' || (ch == '/' && peek == '/')
          skip_line_comment; next
        end
        if ch == '/' && peek == '*'
          skip_block_comment; next
        end
        if ['"', "'", '`'].include?(ch)
          read_string(ch); next
        end
        if ch =~ /[0-9]/
          read_number; next
        end
        if ch =~ /[A-Za-z_$]/
          read_ident; next
        end
        two = ch + (peek || '')
        if {'=='=>'EQ','!='=>'NE','<='=>'LE','>='=>'GE','&&'=>'AND','||'=>'OR','??'=>'QUESTION_QUESTION'}.key?(two)
          tok({'=='=>'EQ','!='=>'NE','<='=>'LE','>='=>'GE','&&'=>'AND','||'=>'OR','??'=>'QUESTION_QUESTION'}[two], two); adv; adv; next
        end
        one = {'='=>'ASSIGN','!'=>'NOT','<'=>'LT','>'=>'GT','+'=>'PLUS','-'=>'MINUS','*'=>'STAR','/'=>'SLASH','%'=>'PERCENT','('=>'LPAREN',')'=>'RPAREN','{'=>'LBRACE','}'=>'RBRACE','['=>'LBRACKET',']'=>'RBRACKET',','=>'COMMA','$'=>'DOLLAR',':'=>'COLON',';'=>'SEMICOLON','@'=>'AT'}
        if one[ch]
          tok(one[ch], ch); adv; next
        end
        raise Nenv::SyntaxError.new("Syntax Error: Unexpected character: #{ch}", @line, @col, @filename)
      end
      tok('EOF','')
      @tokens
    end
    def read_string(q)
      sl = @line; sc = @col; adv; out = ''
      while @i < @src.length && @src[@i] != q
        c = @src[@i]
        if c == "\\"
          adv
          e = @src[@i]
          out << ({'n'=>"\n",'t'=>"\t",'r'=>"\r",'\\'=>'\\', q=>q}[e] || e)
        else
          out << c
        end
        adv
      end
      raise Nenv::SyntaxError.new('Syntax Error: Unterminated string literal', sl, sc, @filename) if @i >= @src.length
      adv
      @tokens << {'type'=>'STRING','value'=>out,'line'=>sl,'column'=>sc}
    end
    def read_number
      sl=@line; sc=@col; out=''
      while @i < @src.length && @src[@i] =~ /[0-9.]/
        out << @src[@i]; adv
      end
      @tokens << {'type'=>'NUMBER','value'=>out,'line'=>sl,'column'=>sc}
    end
    def read_ident
      sl=@line; sc=@col; out=''
      while @i < @src.length && @src[@i] =~ /[A-Za-z0-9_$]/
        out << @src[@i]; adv
      end
      @tokens << {'type'=> (KEYWORDS.include?(out) ? 'KEYWORD' : 'IDENTIFIER'),'value'=>out,'line'=>sl,'column'=>sc}
    end
    def skip_line_comment; adv while @i < @src.length && @src[@i] != "\n"; end
    def skip_block_comment
      adv; adv
      while @i < @src.length - 1
        if @src[@i] == '*' && @src[@i+1] == '/'
          adv; adv; return
        end
        adv
      end
    end
    def skip_ws; adv while @i < @src.length && [" ","\t","\r"].include?(@src[@i]); end
    def tok(t,v); @tokens << {'type'=>t,'value'=>v,'line'=>@line,'column'=>@col}; end
    def peek; @src[@i+1]; end
    def adv; @i += 1; @col += 1; end
  end
end
