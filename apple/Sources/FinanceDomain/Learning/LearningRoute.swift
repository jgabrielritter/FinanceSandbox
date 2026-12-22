import Foundation

/// The web app's route strings (in the catalogue, practice links and recommendations), read as
/// native destinations. One place to map them, so content can stay shared with the web app.
public enum LearningRoute: Hashable, Sendable {
    case learn
    case lesson(String)
    case challenge(String)
    case progress
    case banking(accountId: String?)
    case budget
    case investing
    case dashboard

    /// Exercise ids by challenge path, as in `src/features/challenges/exerciseRoutes.ts`.
    public static let challengePaths: [String: String] = [
        "first-paycheck": FirstPaycheck.exerciseId, "card-paydown": CardPaydown.exerciseId, "portfolio": PortfolioChallenge.exerciseId,
    ]

    public static func parse(_ to: String) -> LearningRoute? {
        let parts = to.split(separator: "?", maxSplits: 1)
        let path = parts.first.map(String.init) ?? ""
        let query = parts.count > 1 ? String(parts[1]) : ""
        let segments = path.split(separator: "/").map(String.init)
        switch segments.first {
        case nil: return .dashboard
        case "learn":
            if segments.count == 3, segments[1] == "lesson" { return .lesson(segments[2]) }
            return segments.count == 1 ? .learn : nil
        case "challenges":
            if segments.count == 2, let id = challengePaths[segments[1]] { return .challenge(id) }
            return nil
        case "progress": return .progress
        case "simulations":
            switch segments.dropFirst().first {
            case "banking":
                let account = query.split(separator: "&").first { $0.hasPrefix("account=") }.map { String($0.dropFirst("account=".count)) }
                return .banking(accountId: account?.removingPercentEncoding ?? account)
            case "budget": return .budget
            case "investing": return .investing
            default: return nil
            }
        default: return nil
        }
    }

    /// Blurb shown on a module's challenge card.
    public static func challengeBlurb(_ exerciseId: String) -> String? {
        switch exerciseId {
        case FirstPaycheck.exerciseId: "apply these lessons to a full simulated month."
        case CardPaydown.exerciseId: "plan three months of payments on a card balance."
        case PortfolioChallenge.exerciseId: "invest $25,000 for a stated risk profile and ride out a market drop."
        default: nil
        }
    }

    public static func challengeTitle(_ exerciseId: String) -> String? {
        switch exerciseId {
        case FirstPaycheck.exerciseId: FirstPaycheck.title
        case CardPaydown.exerciseId: CardPaydown.title
        case PortfolioChallenge.exerciseId: PortfolioChallenge.title
        default: nil
        }
    }
}
