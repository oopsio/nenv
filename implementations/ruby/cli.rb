#!/usr/bin/env ruby
require 'json'
require_relative 'nenv'
cmd = ARGV[0]
file = ARGV[1] || '.env'
case cmd
when 'load'
  puts JSON.pretty_generate(Nenv.load(file, '.', false, false))
when 'parse'
  puts JSON.pretty_generate(Nenv.parse(File.read(file), file))
when 'eval'
  puts JSON.pretty_generate(Nenv.evaluate(Nenv.parse(File.read(file), file), {}, {cwd: '.'}))
else
  puts "nenv load|parse|eval [file]"
end
