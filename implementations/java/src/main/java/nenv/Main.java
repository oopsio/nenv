package nenv;

import java.nio.file.*;
import java.util.*;

public class Main {
  public static void main(String[] args) throws Exception {
    if (args.length < 1) { System.out.println("nenv load|parse|eval [file]"); return; }
    String file = args.length > 1 ? args[1] : ".env";
    switch (args[0]) {
      case "load" -> System.out.println(Nenv.load(file, ".", false, false));
      case "parse" -> System.out.println(Nenv.parse(Files.readString(Path.of(file)), file));
      case "eval" -> {
        var p = Nenv.parse(Files.readString(Path.of(file)), file);
        System.out.println(Nenv.evaluate(p, new LinkedHashMap<>(), Map.of("cwd",".")));
      }
      default -> System.out.println("nenv load|parse|eval [file]");
    }
  }
}
