import XCTest
@testable import Sanctum

/// `MediaGridSectioning`: the Photos-style adaptive grouping of the Library grid.
final class LibraryGroupingTests: XCTestCase {
    private var calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    private func date(_ year: Int, _ month: Int, _ day: Int, hour: Int = 12) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour))!
    }

    private func month(_ year: Int, _ month: Int) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: 1))!
    }

    private func day(_ year: Int, _ month: Int, _ day: Int) -> Date {
        calendar.startOfDay(for: date(year, month, day))
    }

    private func repeated(_ date: Date, _ count: Int) -> [Date] {
        Array(repeating: date, count: count)
    }

    private var now: Date { date(2026, 12, 21, hour: 15) }

    func testTodayYesterdayBusyDaysAndMonthRollUps() {
        var dates: [Date] = repeated(date(2026, 12, 21, hour: 9), 2)   // today
        dates.append(date(2026, 12, 20))                                // yesterday
        dates += repeated(date(2026, 12, 15), 7)                        // busy day
        dates.append(date(2026, 12, 10))                                // quiet December days
        dates += repeated(date(2026, 12, 3), 2)
        dates.append(date(2026, 11, 28))                                // quiet November days
        dates += repeated(date(2026, 11, 2), 3)
        dates.append(date(2025, 11, 9))                                 // last year

        let plans = MediaGridSectioning.adaptive(dates, now: now, calendar: calendar)
        XCTAssertEqual(plans, [
            MediaGridSectionPlan(label: .today, range: 0..<2),
            MediaGridSectionPlan(label: .yesterday, range: 2..<3),
            MediaGridSectionPlan(label: .day(day(2026, 12, 15)), range: 3..<10),
            MediaGridSectionPlan(label: .month(month(2026, 12), isContinuation: false), range: 10..<13),
            MediaGridSectionPlan(label: .month(month(2026, 11), isContinuation: false), range: 13..<17),
            MediaGridSectionPlan(label: .month(month(2025, 11), isContinuation: false), range: 17..<18),
        ])
        XCTAssertEqual(Set(plans.map { $0.id }).count, plans.count, "section ids are unique")
    }

    func testTodayAndYesterdayOnlyWhenTheyHaveItems() {
        let dates = [date(2026, 12, 18), date(2026, 12, 17)]
        let plans = MediaGridSectioning.adaptive(dates, now: now, calendar: calendar)
        XCTAssertEqual(plans, [MediaGridSectionPlan(label: .month(month(2026, 12), isContinuation: false), range: 0..<2)])
        XCTAssertTrue(MediaGridSectioning.adaptive([], now: now, calendar: calendar).isEmpty)
    }

    func testABusyDaySplitsItsMonthAndTheLaterRunSaysEarlier() {
        var dates: [Date] = repeated(date(2026, 11, 25), 2)
        dates += repeated(date(2026, 11, 15), 6)
        dates.append(date(2026, 11, 3))
        let plans = MediaGridSectioning.adaptive(dates, now: now, calendar: calendar)
        XCTAssertEqual(plans.map(\.label), [
            .month(month(2026, 11), isContinuation: false),
            .day(day(2026, 11, 15)),
            .month(month(2026, 11), isContinuation: true),
        ])
        XCTAssertEqual(plans.map(\.range), [0..<2, 2..<8, 8..<9])

        let english = Locale(identifier: "en_US")
        XCTAssertEqual(MediaGridSectioning.title(for: plans[0].label, now: now, calendar: calendar, locale: english), "November")
        XCTAssertEqual(MediaGridSectioning.title(for: plans[2].label, now: now, calendar: calendar, locale: english),
                       "Earlier in November")
        XCTAssertEqual(MediaGridSectioning.title(for: .month(month(2025, 11), isContinuation: false),
                                                 now: now, calendar: calendar, locale: english), "November 2025")
        XCTAssertEqual(MediaGridSectioning.title(for: .today), "Today")
        XCTAssertEqual(MediaGridSectioning.title(for: .yesterday), "Yesterday")
    }

    func testThresholdIsConfigurableAndSectionsCoverEveryIndexInOrder() {
        var dates: [Date] = repeated(date(2026, 10, 9), 3)
        dates += repeated(date(2026, 10, 8), 2)
        dates += repeated(date(2026, 9, 30), 4)
        let strict = MediaGridSectioning.adaptive(dates, now: now, calendar: calendar, busyDayThreshold: 3)
        XCTAssertEqual(strict.map(\.label), [
            .day(day(2026, 10, 9)),
            .month(month(2026, 10), isContinuation: false),
            .day(day(2026, 9, 30)),
        ])
        for plans in [strict, MediaGridSectioning.adaptive(dates, now: now, calendar: calendar)] {
            XCTAssertEqual(plans.flatMap { Array($0.range) }, Array(dates.indices), "contiguous, in item order")
        }
    }

    func testByDayKeepsOneSectionPerDay() {
        let dates = [date(2026, 12, 21), date(2026, 12, 21), date(2026, 12, 2), date(2025, 1, 1)]
        let plans = MediaGridSectioning.byDay(dates, calendar: calendar)
        XCTAssertEqual(plans.map(\.range), [0..<2, 2..<3, 3..<4])
        XCTAssertEqual(plans.map(\.label), [.day(day(2026, 12, 21)), .day(day(2026, 12, 2)), .day(day(2025, 1, 1))])
    }
}
