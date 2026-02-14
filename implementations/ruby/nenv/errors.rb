module Nenv
  class NenvError < StandardError
    def initialize(message, line=0, column=0, filename='unknown')
      super("[#{filename}:#{line}:#{column}] #{message}")
    end
  end
  class SyntaxError < NenvError; end
  class ReferenceError < NenvError; end
  class CircularImportError < NenvError; end
  class CircularReferenceError < NenvError; end
  class EvaluationError < NenvError; end
  class DirectiveError < NenvError; end
end
