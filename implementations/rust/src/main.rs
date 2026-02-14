use std::fs;
use nenv::{load, parse, evaluate};
use std::collections::HashMap;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 2 { println!("nenv load|parse|eval [file]"); return; }
    let file = if args.len() > 2 { &args[2] } else { ".env" };
    match args[1].as_str() {
        "load" => println!("{:?}", load(file, ".", false, false)),
        "parse" => println!("{:?}", parse(&fs::read_to_string(file).unwrap_or_default(), Some(file))),
        "eval" => {
            let p = parse(&fs::read_to_string(file).unwrap_or_default(), Some(file));
            println!("{:?}", evaluate(&p, HashMap::new(), false));
        }
        _ => println!("nenv load|parse|eval [file]"),
    }
}
