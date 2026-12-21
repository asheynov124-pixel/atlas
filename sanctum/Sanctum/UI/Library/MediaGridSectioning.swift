import Foundation

/// What one section of an adaptively grouped grid stands for.
enum MediaGridSectionLabel: Equatable, Sendable {
    case today
    case yesterday
    /// A busy calendar day (its start of day) that keeps a section of its own.
    case day(Date)
    /// Quiet days of one month rolled up together (the month's first instant). `isContinuation` marks a later
    /// run of a month that a busy day already split, titled "Earlier in November".
    case month(Date, isContinuation: Bool)
}

/// One planned section: its label and the contiguous run of grid indices it holds.
struct MediaGridSectionPlan: Equatable, Sendable {
    let label: MediaGridSectionLabel
    let range: Range<Int>

    /// Stable within one grouping: the label plus where the run starts.
    var id: String {
        switch label {
        case .today: return "today-\(range.lowerBound)"
        case .yesterday: return "yesterday-\(range.lowerBound)"
        case .day(let day): return "day-\(Int(day.timeIntervalSince1970))-\(range.lowerBound)"
        case .month(let month, let isContinuation):
            return "month-\(Int(month.timeIntervalSince1970))-\(isContinuation ? 1 : 0)-\(range.lowerBound)"
        }
    }
}

/// Photos-style grouping, kept pure so it can be unit-tested:
/// - Today and Yesterday get their own sections, but only when they have items.
/// - Any other day with at least `busyDayThreshold` items keeps a section of its own.
/// - Quieter days roll up into their month ("November", or "November 2025" outside the current year),
///   so a run of days with one or two photos each reads as one dense grid instead of many sparse rows.
///
/// Sections are always contiguous runs of the input order (newest first in the vault), so grid indices,
/// drag-to-select ranges and viewer order stay exactly as before.
enum MediaGridSectioning {
    static let busyDayThreshold = 6

    static func adaptive(_ dates: [Date],
                         now: Date = Date(),
                         calendar: Calendar = .current,
                         busyDayThreshold: Int = MediaGridSectioning.busyDayThreshold) -> [MediaGridSectionPlan] {
        let today = calendar.startOfDay(for: now)
        let yesterday = calendar.date(byAdding: .day, value: -1, to: today)

        var plans: [MediaGridSectionPlan] = []
        var monthsSeen = Set<Date>()

        for run in dayRuns(dates, calendar: calendar) {
            if run.day == today {
                plans.append(MediaGridSectionPlan(label: .today, range: run.range))
            } else if run.day == yesterday {
                plans.append(MediaGridSectionPlan(label: .yesterday, range: run.range))
            } else if run.range.count >= busyDayThreshold {
                plans.append(MediaGridSectionPlan(label: .day(run.day), range: run.range))
            } else {
                let month = calendar.dateInterval(of: .month, for: run.day)?.start ?? run.day
                if let last = plans.last, case .month(let lastMonth, let isContinuation) = last.label,
                   lastMonth == month, last.range.upperBound == run.range.lowerBound {
                    plans[plans.count - 1] = MediaGridSectionPlan(label: .month(month, isContinuation: isContinuation),
                                                                  range: last.range.lowerBound..<run.range.upperBound)
                } else {
                    let isContinuation = !monthsSeen.insert(month).inserted
                    plans.append(MediaGridSectionPlan(label: .month(month, isContinuation: isContinuation),
                                                      range: run.range))
                }
            }
        }
        return plans
    }

    /// One section per contiguous run of the same calendar day (the classic grouping).
    static func byDay(_ dates: [Date], calendar: Calendar = .current) -> [MediaGridSectionPlan] {
        dayRuns(dates, calendar: calendar).map { MediaGridSectionPlan(label: .day($0.day), range: $0.range) }
    }

    /// "Today", "Yesterday", "Tuesday" / "14 March" for a busy day, "November" / "November 2025" for a month.
    static func title(for label: MediaGridSectionLabel,
                      now: Date = Date(),
                      calendar: Calendar = .current,
                      locale: Locale = .current) -> String {
        switch label {
        case .today: return "Today"
        case .yesterday: return "Yesterday"
        case .day(let day): return Format.dayHeader(day)
        case .month(let month, let isContinuation):
            let sameYear = calendar.component(.year, from: month) == calendar.component(.year, from: now)
            let formatter = DateFormatter()
            formatter.calendar = calendar
            formatter.timeZone = calendar.timeZone
            formatter.locale = locale
            formatter.setLocalizedDateFormatFromTemplate(sameYear ? "MMMM" : "MMMMyyyy")
            let name = formatter.string(from: month)
            return isContinuation ? "Earlier in \(name)" : name
        }
    }

    private static func dayRuns(_ dates: [Date], calendar: Calendar) -> [(day: Date, range: Range<Int>)] {
        var runs: [(day: Date, range: Range<Int>)] = []
        var start = 0
        var currentDay: Date?
        for (index, date) in dates.enumerated() {
            let day = calendar.startOfDay(for: date)
            if day != currentDay {
                if let currentDay { runs.append((currentDay, start..<index)) }
                currentDay = day
                start = index
            }
        }
        if let currentDay { runs.append((currentDay, start..<dates.count)) }
        return runs
    }
}
