import XCTest
@testable import Sanctum

// MARK: - Calculator

final class CalculatorEngineTests: XCTestCase {
    private func engine() -> CalculatorEngine {
        CalculatorEngine(locale: Locale(identifier: "en_US"))
    }

    /// Presses a sequence written like "12+7=": digits, ".", + - * /, =, C, ~ (±), %, < (backspace).
    /// Returns the PIN candidate from the last "=" (if any).
    @discardableResult
    private func type(_ keys: String, into calc: inout CalculatorEngine) -> String? {
        var candidate: String? = nil
        for character in keys {
            let key: CalculatorEngine.Key
            switch character {
            case "0"..."9": key = .digit(Int(String(character)) ?? 0)
            case ".": key = .decimal
            case "+": key = .operation(.add)
            case "-": key = .operation(.subtract)
            case "*": key = .operation(.multiply)
            case "/": key = .operation(.divide)
            case "=": key = .equals
            case "C": key = .clear
            case "~": key = .toggleSign
            case "%": key = .percent
            case "<": key = .backspace
            default: continue
            }
            let result = calc.press(key)
            if key == .equals { candidate = result }
        }
        return candidate
    }

    private func display(after keys: String) -> String {
        var calc = engine()
        type(keys, into: &calc)
        return calc.displayText
    }

    func testAddition() {
        XCTAssertEqual(display(after: "12+7="), "19")
    }

    func testMultiplicationBindsTighter() {
        XCTAssertEqual(display(after: "2+3*4="), "14")
        XCTAssertEqual(display(after: "10-6/2="), "7")
    }

    func testChainingShowsRunningResult() {
        var calc = engine()
        type("2*3+", into: &calc)
        XCTAssertEqual(calc.displayText, "6")
        type("4=", into: &calc)
        XCTAssertEqual(calc.displayText, "10")
    }

    func testRepeatedEqualsRepeatsLastOperation() {
        var calc = engine()
        type("5+2=", into: &calc)
        XCTAssertEqual(calc.displayText, "7")
        type("=", into: &calc)
        XCTAssertEqual(calc.displayText, "9")
        type("=", into: &calc)
        XCTAssertEqual(calc.displayText, "11")
    }

    func testOperatorReplacement() {
        XCTAssertEqual(display(after: "5+*3="), "15")
    }

    func testHighlightedOperator() {
        var calc = engine()
        type("5+", into: &calc)
        XCTAssertEqual(calc.highlightedOperation, .add)
        type("3", into: &calc)
        XCTAssertNil(calc.highlightedOperation)
    }

    func testPercent() {
        XCTAssertEqual(display(after: "50%"), "0.5")
        XCTAssertEqual(display(after: "200+10%="), "220")
    }

    func testToggleSign() {
        XCTAssertEqual(display(after: "5~"), "-5")
        XCTAssertEqual(display(after: "5~+8="), "3")
    }

    func testDecimals() {
        XCTAssertEqual(display(after: "1.5+1="), "2.5")
        XCTAssertEqual(display(after: "0.1+0.2="), "0.3")
        XCTAssertEqual(display(after: "."), "0.")
    }

    func testDivideByZeroIsErrorAndRecovers() {
        var calc = engine()
        type("1/0=", into: &calc)
        XCTAssertEqual(calc.displayText, "Error")
        type("4+4=", into: &calc)
        XCTAssertEqual(calc.displayText, "8")
    }

    func testClearEntryKeepsPendingOperation() {
        var calc = engine()
        type("5+3", into: &calc)
        XCTAssertTrue(calc.showsClearEntry)
        type("C", into: &calc)
        XCTAssertFalse(calc.showsClearEntry)
        XCTAssertEqual(calc.highlightedOperation, .add)
        type("4=", into: &calc)
        XCTAssertEqual(calc.displayText, "9")
    }

    func testAllClearResets() {
        var calc = engine()
        type("5+3CC", into: &calc)
        XCTAssertEqual(calc.displayText, "0")
        XCTAssertNil(calc.highlightedOperation)
        type("2=", into: &calc)
        XCTAssertEqual(calc.displayText, "2")
    }

    func testGroupingWhileTyping() {
        XCTAssertEqual(display(after: "1234567"), "1,234,567")
    }

    func testDisplayStopsAtNineDigits() {
        XCTAssertEqual(display(after: "1234567890"), "123,456,789")
    }

    func testLargeResultUsesScientificNotation() {
        XCTAssertTrue(display(after: "999999999*999999999=").contains("e"))
    }

    func testBackspace() {
        XCTAssertEqual(display(after: "123<"), "12")
        XCTAssertEqual(display(after: "1<"), "0")
    }

    // MARK: PIN candidates

    func testDigitsThenEqualsIsPINCandidate() {
        var calc = engine()
        XCTAssertEqual(type("1470=", into: &calc), "1470")
        XCTAssertEqual(calc.displayText, "1,470")
    }

    func testLeadingZerosAreKept() {
        var calc = engine()
        XCTAssertEqual(type("0042=", into: &calc), "0042")
        XCTAssertEqual(calc.displayText, "42")
    }

    func testPINLongerThanDisplayStillCounts() {
        var calc = engine()
        XCTAssertEqual(type("1234567890=", into: &calc), "1234567890")
    }

    func testShortOrLongDigitRunsAreNotCandidates() {
        var calc = engine()
        XCTAssertNil(type("123=", into: &calc))
        var other = engine()
        XCTAssertNil(type("1234567890123=", into: &other))
    }

    func testArithmeticIsNeverACandidate() {
        var calc = engine()
        XCTAssertNil(type("12+34=", into: &calc))
        var decimal = engine()
        XCTAssertNil(type("1.234=", into: &decimal))
        var signed = engine()
        XCTAssertNil(type("1470~=", into: &signed))
        var percent = engine()
        XCTAssertNil(type("1470%=", into: &percent))
    }

    func testCandidateAfterClearOrEquals() {
        var calc = engine()
        XCTAssertEqual(type("99C1470=", into: &calc), "1470")
        var afterSum = engine()
        type("5+5=", into: &afterSum)
        XCTAssertEqual(type("1470=", into: &afterSum), "1470")
    }

    func testBackspaceTrimsCandidate() {
        var calc = engine()
        XCTAssertEqual(type("14709<=", into: &calc), "1470")
    }

    // MARK: Nothing typed is left behind

    /// A PIN typed during a pause is not tried, so it stays on the display: it must be gone when the app is left.
    func testClearingTheCoverLeavesNothingToRead() {
        var model = CalculatorCoverModel(engine: engine())
        for digit in [1, 4, 7, 0, 5, 8] { model.press(.digit(digit)) }
        XCTAssertEqual(model.press(.equals), "147058")
        XCTAssertEqual(model.engine.displayText, "147,058", "the result of = is shown as on any calculator")
        model.clear()
        XCTAssertEqual(model.engine.displayText, "0")
        XCTAssertFalse(model.engine.showsClearEntry)
    }

    /// Digits typed without = can't be finished by whoever opens the app next.
    func testClearingTheCoverForgetsAHalfTypedPIN() {
        var model = CalculatorCoverModel(engine: engine())
        for digit in [1, 4, 7, 0, 5, 8] { model.press(.digit(digit)) }
        model.clear()
        XCTAssertNil(model.press(.equals))
        for digit in [1, 4, 7, 0] { model.press(.digit(digit)) }
        XCTAssertEqual(model.press(.equals), "1470", "typing works as before")
    }

    /// The idle time starts again with every key, whatever the key is.
    func testEveryKeyRestartsTheIdleTime() {
        var model = CalculatorCoverModel(engine: engine())
        var seen = Set([model.keyCount])
        for key in [CalculatorEngine.Key.digit(1), .operation(.add), .decimal, .equals, .clear, .backspace] {
            model.press(key)
            XCTAssertTrue(seen.insert(model.keyCount).inserted)
        }
        XCTAssertTrue((30...60).contains(CalculatorCoverModel.idleSeconds))
    }

    func testOtherKeysNeverReturnACandidate() {
        var calc = engine()
        XCTAssertNil(calc.press(.digit(1)))
        XCTAssertNil(calc.press(.clear))
        XCTAssertNil(calc.press(.operation(.add)))
    }
}

// MARK: - Panic motion

final class PanicMotionDetectorTests: XCTestCase {
    private func feed(_ detector: inout PanicMotionDetector, z: Double, at t: Double,
                      accel: Double = 0, faceDown: Bool = true, shake: Bool = false) -> PanicTrigger? {
        detector.process(gravityZ: z, acceleration: accel, timestamp: t, faceDownEnabled: faceDown, shakeEnabled: shake)
    }

    func testFaceDownFiresAfterHold() {
        var detector = PanicMotionDetector()
        detector.reset()
        XCTAssertNil(feed(&detector, z: -1, at: 0))          // face up: arms
        XCTAssertNil(feed(&detector, z: 0.95, at: 1.0))
        XCTAssertNil(feed(&detector, z: 0.95, at: 1.3))
        XCTAssertEqual(feed(&detector, z: 0.95, at: 1.61), .faceDown)
        XCTAssertNil(feed(&detector, z: 0.95, at: 2.5))      // fires once
    }

    func testFaceDownRearmsAfterTurningUp() {
        var detector = PanicMotionDetector()
        _ = feed(&detector, z: -1, at: 0)
        _ = feed(&detector, z: 0.95, at: 1.0)
        XCTAssertEqual(feed(&detector, z: 0.95, at: 1.7), .faceDown)
        XCTAssertNil(feed(&detector, z: 0.7, at: 2.0))       // not far enough up to re-arm
        XCTAssertNil(feed(&detector, z: 0.95, at: 2.1))
        XCTAssertNil(feed(&detector, z: 0.95, at: 3.0))
        XCTAssertNil(feed(&detector, z: 0.2, at: 3.2))       // re-armed
        XCTAssertNil(feed(&detector, z: 0.95, at: 4.0))
        XCTAssertEqual(feed(&detector, z: 0.95, at: 4.65), .faceDown)
    }

    func testAlreadyFaceDownNeverFires() {
        var detector = PanicMotionDetector()
        detector.reset()
        for step in 0..<60 {
            XCTAssertNil(feed(&detector, z: 0.98, at: Double(step) * 0.05))
        }
    }

    func testBriefFlipDoesNotFire() {
        var detector = PanicMotionDetector()
        _ = feed(&detector, z: -1, at: 0)
        XCTAssertNil(feed(&detector, z: 0.95, at: 1.0))
        XCTAssertNil(feed(&detector, z: 0.95, at: 1.4))
        XCTAssertNil(feed(&detector, z: -0.5, at: 1.5))
        XCTAssertNil(feed(&detector, z: 0.95, at: 1.6))
        XCTAssertNil(feed(&detector, z: 0.95, at: 2.1))
    }

    func testFaceDownDisabled() {
        var detector = PanicMotionDetector()
        _ = feed(&detector, z: -1, at: 0, faceDown: false)
        XCTAssertNil(feed(&detector, z: 0.95, at: 1.0, faceDown: false))
        XCTAssertNil(feed(&detector, z: 0.95, at: 2.0, faceDown: false))
    }

    func testShakeNeedsThreeQuickPeaks() {
        var detector = PanicMotionDetector()
        XCTAssertNil(feed(&detector, z: 0, at: 0.0, accel: 3, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 0.1, accel: 0.2, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 0.2, accel: 3, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 0.3, accel: 0.2, faceDown: false, shake: true))
        XCTAssertEqual(feed(&detector, z: 0, at: 0.4, accel: 3, faceDown: false, shake: true), .shake)
    }

    func testSlowPeaksAreNotAShake() {
        var detector = PanicMotionDetector()
        XCTAssertNil(feed(&detector, z: 0, at: 0.0, accel: 3, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 0.25, accel: 0.2, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 0.5, accel: 3, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 0.75, accel: 0.2, faceDown: false, shake: true))
        XCTAssertNil(feed(&detector, z: 0, at: 1.0, accel: 3, faceDown: false, shake: true))
    }

    func testOneLongPeakCountsOnce() {
        var detector = PanicMotionDetector()
        for step in 0..<10 {
            XCTAssertNil(feed(&detector, z: 0, at: Double(step) * 0.03, accel: 3, faceDown: false, shake: true))
        }
    }

    func testShakeDisabled() {
        var detector = PanicMotionDetector()
        for (index, accel) in [3.0, 0.2, 3.0, 0.2, 3.0].enumerated() {
            XCTAssertNil(feed(&detector, z: 0, at: Double(index) * 0.1, accel: accel, faceDown: false, shake: false))
        }
    }

    func testPanicActionDefaultsToLock() {
        let defaults = UserDefaults.standard
        let saved = defaults.object(forKey: PanicSettings.actionKey)
        defer {
            if let saved { defaults.set(saved, forKey: PanicSettings.actionKey) } else {
                defaults.removeObject(forKey: PanicSettings.actionKey)
            }
        }
        defaults.removeObject(forKey: PanicSettings.actionKey)
        XCTAssertEqual(PanicSettings.action, .lock)
        defaults.set("decoy", forKey: PanicSettings.actionKey)
        XCTAssertEqual(PanicSettings.action, .decoy)
        defaults.set("nonsense", forKey: PanicSettings.actionKey)
        XCTAssertEqual(PanicSettings.action, .lock)
    }
}

// MARK: - Icons and Bring to life

final class DisguiseCatalogTests: XCTestCase {
    func testIconNameMapping() {
        XCTAssertNil(AlternateAppIcon.classic.iconName)
        XCTAssertEqual(AlternateAppIcon.matching(iconName: nil), .classic)
        XCTAssertEqual(AlternateAppIcon.matching(iconName: "Notes"), .notes)
        XCTAssertEqual(AlternateAppIcon.matching(iconName: "Calculator"), .calculator)
        XCTAssertEqual(AlternateAppIcon.matching(iconName: "Compass"), .compass)
        XCTAssertEqual(AlternateAppIcon.matching(iconName: "Unknown"), .classic)
    }

    func testAlternateIconNamesAreUnique() {
        let names = AlternateAppIcon.allCases.compactMap(\.iconName)
        XCTAssertEqual(names.count, 3)
        XCTAssertEqual(Set(names).count, names.count)
        for icon in AlternateAppIcon.allCases {
            XCTAssertTrue(icon.previewAssetName.hasPrefix("IconPreview"))
        }
    }

    func testPresetsHaveUsableDurationsAndPrompts() {
        XCTAssertEqual(BringToLifePreset.allCases.count, 6)
        for preset in BringToLifePreset.allCases {
            XCTAssertTrue((5...8).contains(preset.durationSeconds), preset.rawValue)
            XCTAssertTrue(preset.prompt.contains("exact photo"), preset.rawValue)
            XCTAssertFalse(preset.title.isEmpty)
        }
        XCTAssertEqual(Set(BringToLifePreset.allCases.map(\.title)).count, 6)
    }

    func testNearestAspect() {
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: 1), .square)
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: 3.0 / 4.0), .portrait)
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: 4032.0 / 3024.0), .landscape)
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: 16.0 / 9.0), .wide)
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: 9.0 / 16.0), .tall)
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: 0), .square)
        XCTAssertEqual(BringToLifeModel.nearestAspect(to: .nan), .square)
    }
}
