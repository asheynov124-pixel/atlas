import Foundation

/// The arithmetic behind the calculator cover: immediate-execution with the usual precedence
/// (× and ÷ bind tighter than + and −), chained operations, operator replacement, repeated "=",
/// percent, sign toggle, and a 9-digit entry like a pocket calculator.
///
/// It also notices a possible PIN: digits typed with nothing else (no operator, decimal point, sign or
/// percent) since the last clear or "=", followed by "=". `press(.equals)` returns those digits so the cover
/// can try them as a PIN. The arithmetic result is shown either way, so the screen never hints at anything.
struct CalculatorEngine: Equatable, Sendable {
    enum Operation: String, CaseIterable, Sendable {
        case add, subtract, multiply, divide

        var isMultiplicative: Bool { self == .multiply || self == .divide }

        func apply(_ lhs: Double, _ rhs: Double) -> Double {
            switch self {
            case .add: return lhs + rhs
            case .subtract: return lhs - rhs
            case .multiply: return lhs * rhs
            case .divide: return rhs == 0 ? .nan : lhs / rhs
            }
        }
    }

    enum Key: Hashable, Sendable {
        case digit(Int)
        case decimal
        case operation(Operation)
        case equals
        case clear
        case toggleSign
        case percent
        /// Deletes the last typed digit (swipe on the display).
        case backspace
    }

    private struct Pending: Equatable, Sendable {
        var value: Double
        var op: Operation
    }

    static let maxDigits = 9
    /// Lengths accepted as a PIN candidate.
    static let pinLengths = 4...12

    /// Formatting locale (tests pin it; the app follows the user's region).
    var locale: Locale = .autoupdatingCurrent

    /// Digits being typed ("." internally, optional leading "-"); nil while a computed value is shown.
    private(set) var entry: String? = nil
    /// Value shown when `entry` is nil.
    private(set) var value: Double = 0
    private(set) var isError = false
    /// The operator just pressed, highlighted until the next digit.
    private(set) var highlightedOperation: Operation? = nil

    private var pendingAdd: Pending? = nil
    private var pendingMul: Pending? = nil
    private var repeatOperation: Pending? = nil
    private var lastKeyWasEquals = false
    private var pinDigits = ""
    private var pinBroken = false

    init(locale: Locale = .autoupdatingCurrent) {
        self.locale = locale
    }

    // MARK: Reading

    /// The number the next operation would use.
    var currentValue: Double {
        guard let entry else { return value }
        return Self.parse(entry)
    }

    /// "C" (clear entry) while something is being typed, otherwise "AC".
    var showsClearEntry: Bool { entry != nil && !isError }

    var displayText: String {
        if isError { return "Error" }
        if let entry { return formatEntry(entry) }
        return format(value)
    }

    // MARK: Input

    /// Applies a key. For `.equals`, returns the PIN candidate (if the keystrokes since the last clear were
    /// only 4–12 digits); every other key returns nil.
    @discardableResult
    mutating func press(_ key: Key) -> String? {
        switch key {
        case .digit(let digit):
            typeDigit(digit)
        case .decimal:
            typeDecimal()
        case .operation(let op):
            applyOperation(op)
        case .equals:
            return applyEquals()
        case .clear:
            clear()
        case .toggleSign:
            toggleSign()
        case .percent:
            percent()
        case .backspace:
            backspace()
        }
        return nil
    }

    // MARK: Keys

    private mutating func typeDigit(_ digit: Int) {
        guard (0...9).contains(digit) else { return }
        if isError { resetAll() }
        if lastKeyWasEquals {
            pendingAdd = nil
            pendingMul = nil
            repeatOperation = nil
            lastKeyWasEquals = false
        }
        let text = entry ?? ""
        let negative = text.hasPrefix("-")
        var body = negative ? String(text.dropFirst()) : text
        if body == "0" { body = "" }
        // PIN digits are counted even past the 9-digit display, so longer PINs still work.
        if !pinBroken, pinDigits.count < 16 { pinDigits.append(String(digit)) }
        highlightedOperation = nil
        guard body.filter({ $0.isNumber }).count < Self.maxDigits else { return }
        body.append(String(digit))
        entry = (negative ? "-" : "") + body
    }

    private mutating func typeDecimal() {
        if isError { resetAll() }
        if lastKeyWasEquals {
            pendingAdd = nil
            pendingMul = nil
            repeatOperation = nil
            lastKeyWasEquals = false
        }
        pinBroken = true
        var text = entry ?? "0"
        guard !text.contains(".") else { return }
        if text == "-" { text = "-0" }
        text.append(".")
        entry = text
        highlightedOperation = nil
    }

    private mutating func applyOperation(_ op: Operation) {
        guard !isError else { return }
        pinBroken = true
        // Pressing another operator straight away replaces the one just pressed.
        if let previous = highlightedOperation, entry == nil, !lastKeyWasEquals {
            if previous.isMultiplicative, let mul = pendingMul {
                pendingMul = nil
                value = mul.value
            } else if !previous.isMultiplicative, let add = pendingAdd {
                pendingAdd = nil
                value = add.value
            }
        }
        var x = currentValue
        entry = nil
        if let mul = pendingMul {
            x = mul.op.apply(mul.value, x)
            pendingMul = nil
        }
        if op.isMultiplicative {
            pendingMul = Pending(value: x, op: op)
        } else {
            if let add = pendingAdd {
                x = add.op.apply(add.value, x)
                pendingAdd = nil
            }
            pendingAdd = Pending(value: x, op: op)
        }
        value = x
        highlightedOperation = op
        lastKeyWasEquals = false
        repeatOperation = nil
        if !x.isFinite { setError() }
    }

    private mutating func applyEquals() -> String? {
        guard !isError else { return nil }
        let candidate: String?
        if !pinBroken, entry != nil, pendingAdd == nil, pendingMul == nil, Self.pinLengths.contains(pinDigits.count) {
            candidate = pinDigits
        } else {
            candidate = nil
        }

        var x = currentValue
        if pendingMul != nil || pendingAdd != nil {
            let operand = x
            var applied: Pending? = nil
            if let mul = pendingMul {
                applied = Pending(value: operand, op: mul.op)
                x = mul.op.apply(mul.value, x)
                pendingMul = nil
            }
            if let add = pendingAdd {
                if applied == nil { applied = Pending(value: operand, op: add.op) }
                x = add.op.apply(add.value, x)
                pendingAdd = nil
            }
            repeatOperation = applied
        } else if lastKeyWasEquals, let repeated = repeatOperation {
            x = repeated.op.apply(x, repeated.value)
        }

        entry = nil
        value = x
        highlightedOperation = nil
        lastKeyWasEquals = true
        pinDigits = ""
        pinBroken = false
        if !x.isFinite { setError() }
        return candidate
    }

    private mutating func clear() {
        if entry != nil, !isError {
            // "C": forget the number being typed, keep the pending operation.
            entry = nil
            value = 0
            pinDigits = ""
            pinBroken = pendingAdd != nil || pendingMul != nil
            // The pending operation lights up again, so the next digit continues it ("5 + 3 C 4 =" is 9).
            if let mul = pendingMul {
                highlightedOperation = mul.op
            } else if let add = pendingAdd {
                highlightedOperation = add.op
            }
        } else {
            resetAll()
        }
    }

    private mutating func toggleSign() {
        guard !isError else { return }
        pinBroken = true
        if var text = entry {
            if text.hasPrefix("-") { text.removeFirst() } else { text = "-" + text }
            entry = text
        } else if highlightedOperation != nil {
            entry = "-0"
            highlightedOperation = nil
        } else {
            value = -value
        }
    }

    private mutating func percent() {
        guard !isError else { return }
        pinBroken = true
        let x = currentValue
        let result: Double
        if let add = pendingAdd, pendingMul == nil {
            result = add.value * x / 100
        } else {
            result = x / 100
        }
        entry = nil
        value = result
        highlightedOperation = nil
        if !result.isFinite { setError() }
    }

    private mutating func backspace() {
        guard !isError, var text = entry else { return }
        let removed = text.removeLast()
        if removed.isNumber, !pinBroken, !pinDigits.isEmpty { pinDigits.removeLast() }
        if text.isEmpty || text == "-" { text = "0" }
        entry = text
    }

    /// Everything back to a fresh calculator: the number shown, any pending sum and the digits kept as a PIN
    /// candidate.
    mutating func reset() { resetAll() }

    private mutating func resetAll() {
        entry = nil
        value = 0
        isError = false
        highlightedOperation = nil
        pendingAdd = nil
        pendingMul = nil
        repeatOperation = nil
        lastKeyWasEquals = false
        pinDigits = ""
        pinBroken = false
    }

    private mutating func setError() {
        isError = true
        entry = nil
        value = 0
        pendingAdd = nil
        pendingMul = nil
        repeatOperation = nil
        highlightedOperation = nil
        pinDigits = ""
        pinBroken = false
    }

    // MARK: Formatting

    private static func parse(_ text: String) -> Double {
        var cleaned = text
        if cleaned.hasSuffix(".") { cleaned.removeLast() }
        if cleaned.isEmpty || cleaned == "-" { return 0 }
        return Double(cleaned) ?? 0
    }

    private var decimalSeparator: String { locale.decimalSeparator ?? "." }
    private var groupingSeparator: String { locale.groupingSeparator ?? "," }

    /// Formats the typed text, keeping trailing zeros and a trailing separator ("1,250.50", "0.").
    func formatEntry(_ text: String) -> String {
        let negative = text.hasPrefix("-")
        let body = negative ? String(text.dropFirst()) : text
        let parts = body.split(separator: ".", omittingEmptySubsequences: false)
        let integerPart = parts.first.map(String.init) ?? ""
        var result = (negative ? "-" : "") + group(integerPart.isEmpty ? "0" : integerPart)
        if parts.count > 1 {
            result += decimalSeparator + String(parts[1])
        }
        return result
    }

    /// Up to 9 significant digits; scientific notation for very large or very small values.
    func format(_ number: Double) -> String {
        guard number.isFinite else { return "Error" }
        if number == 0 { return "0" }
        let magnitude = abs(number)
        let formatter = NumberFormatter()
        formatter.locale = locale
        if magnitude >= 1e9 || magnitude < 1e-8 {
            formatter.numberStyle = .scientific
            formatter.usesSignificantDigits = true
            formatter.maximumSignificantDigits = 6
            formatter.exponentSymbol = "e"
        } else {
            formatter.numberStyle = .decimal
            formatter.usesSignificantDigits = true
            formatter.maximumSignificantDigits = Self.maxDigits
            formatter.usesGroupingSeparator = true
        }
        return formatter.string(from: NSNumber(value: number)) ?? String(number)
    }

    private func group(_ digits: String) -> String {
        guard digits.count > 3 else { return digits }
        var groups: [String] = []
        var remaining = Substring(digits)
        while remaining.count > 3 {
            groups.insert(String(remaining.suffix(3)), at: 0)
            remaining = remaining.dropLast(3)
        }
        groups.insert(String(remaining), at: 0)
        return groups.joined(separator: groupingSeparator)
    }
}

/// The cover's calculator: the arithmetic plus when it goes back to 0 by itself. The number shown may be a PIN, so
/// it never outlives the moment it was typed in: the cover clears it as soon as Sanctum stops being the active app,
/// when a check was cut short, when the screen starts being recorded, and after a while without a key. The idle rule
/// is the same for every number and every result, so clearing says nothing about what was typed.
struct CalculatorCoverModel: Equatable, Sendable {
    /// Seconds without a key before the calculator goes back to 0.
    static let idleSeconds: TimeInterval = 45

    private(set) var engine: CalculatorEngine
    /// Changes with every key, so the idle time starts again.
    private(set) var keyCount = 0

    init(engine: CalculatorEngine = CalculatorEngine()) {
        self.engine = engine
    }

    /// Applies a key; returns the PIN candidate as `CalculatorEngine.press(_:)` does.
    @discardableResult
    mutating func press(_ key: CalculatorEngine.Key) -> String? {
        keyCount &+= 1
        return engine.press(key)
    }

    /// Back to 0, with nothing left to continue from.
    mutating func clear() {
        engine.reset()
    }
}
