package nenv

import java.io.File

fun main(args: Array<String>) {
    if (args.isEmpty()) { println("nenv load|parse|eval [file]"); return }
    val file = if (args.size > 1) args[1] else ".env"
    when (args[0]) {
        "load" -> println(load(file, ".", false, false))
        "parse" -> println(parse(File(file).readText(), file))
        "eval" -> println(evaluate(parse(File(file).readText(), file), mutableMapOf(), mapOf("cwd" to ".")))
        else -> println("nenv load|parse|eval [file]")
    }
}
