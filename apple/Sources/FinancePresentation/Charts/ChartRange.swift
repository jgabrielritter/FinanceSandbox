import Foundation
import FinanceDomain

/// Chart timeframes. A range is offered only when the data really covers it.
public enum ChartRange: String, CaseIterable, Identifiable, Codable, Sendable {
    case oneDay = "1D"
    case oneWeek = "1W"
    case oneMonth = "1M"
    case threeMonths = "3M"
    case oneYear = "1Y"
    case all = "ALL"

    public var id: String { rawValue }
    public var label: String { rawValue }

    public var spokenLabel: String {
        switch self {
        case .oneDay: return "1 day"
        case .oneWeek: return "1 week"
        case .oneMonth: return "1 month"
        case .threeMonths: return "3 months"
        case .oneYear: return "1 year"
        case .all: return "all time"
        }
    }

    /// "Past week" style caption next to a change figure.
    public var caption: String {
        switch self {
        case .oneDay: return "Today"
        case .oneWeek: return "Past week"
        case .oneMonth: return "Past month"
        case .threeMonths: return "Past 3 months"
        case .oneYear: return "Past year"
        case .all: return "All time"
        }
    }

    /// Calendar days covered; nil for all available history.
    public var days: Int? {
        switch self {
        case .oneDay: return 1
        case .oneWeek: return 7
        case .oneMonth: return 30
        case .threeMonths: return 91
        case .oneYear: return 365
        case .all: return nil
        }
    }

    /// Ranges a daily-close series can show. 1D needs prices within the day, which the simulation
    /// does not generate (one synthetic close per weekday), so it is never offered.
    public static func available(dates: [SimDate], today: SimDate) -> [ChartRange] {
        guard let first = dates.min(), dates.count >= 2 else { return [] }
        return allCases.filter { range in
            switch range {
            case .oneDay: return false
            case .all: return true
            default:
                let start = today.adding(days: -(range.days ?? 0))
                // The data must reach back to the start of the range, and the range must hold two points.
                return first <= start && dates.filter { $0 >= start && $0 <= today }.count >= 2
            }
        }
    }

    /// The preferred range if it is available, else the nearest longer one, else ALL.
    public static func resolve(_ preferred: ChartRange, available: [ChartRange]) -> ChartRange? {
        if available.contains(preferred) { return preferred }
        let order = allCases
        let index = order.firstIndex(of: preferred) ?? 0
        return order[index...].first { available.contains($0) } ?? available.last
    }

    public static let unavailableExplanation = "1D isn’t available: the simulator generates one closing price per weekday, not prices during the day."
}
