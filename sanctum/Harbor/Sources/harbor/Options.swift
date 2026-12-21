import Foundation

/// `--flag`, `--key value` and `--key=value` arguments.
struct Options {
    var flags: Set<String> = []
    var values: [String: String] = [:]

    struct UsageError: Error, CustomStringConvertible {
        var description: String
    }

    init(_ arguments: [String], flags allowedFlags: Set<String> = [], values allowedValues: Set<String> = []) throws {
        var index = 0
        while index < arguments.count {
            let argument = arguments[index]
            index += 1
            guard argument.hasPrefix("--"), argument.count > 2 else {
                throw UsageError(description: "Unexpected argument \"\(argument)\".")
            }
            var name = String(argument.dropFirst(2))
            var inlineValue: String?
            if let equals = name.firstIndex(of: "=") {
                inlineValue = String(name[name.index(after: equals)...])
                name = String(name[..<equals])
            }
            if allowedFlags.contains(name) {
                guard inlineValue == nil else { throw UsageError(description: "--\(name) doesn't take a value.") }
                flags.insert(name)
            } else if allowedValues.contains(name) {
                if let inlineValue {
                    values[name] = inlineValue
                } else {
                    guard index < arguments.count else { throw UsageError(description: "--\(name) needs a value.") }
                    values[name] = arguments[index]
                    index += 1
                }
            } else {
                throw UsageError(description: "Unknown option --\(name).")
            }
        }
    }

    func has(_ flag: String) -> Bool { flags.contains(flag) }
    subscript(_ name: String) -> String? { values[name] }
}

/// Runs async work from synchronous CLI code (never called on the main queue's own async work).
final class ResultBox<T>: @unchecked Sendable {
    var value: T?
}

func runBlocking<T>(_ body: @escaping @Sendable () async -> T) -> T {
    let box = ResultBox<T>()
    let done = DispatchSemaphore(value: 0)
    Task.detached {
        box.value = await body()
        done.signal()
    }
    done.wait()
    return box.value!
}

func printError(_ message: String) {
    FileHandle.standardError.write(Data("harbor: \(message)\n".utf8))
}

func fail(_ message: String) -> Never {
    printError(message)
    exit(1)
}
