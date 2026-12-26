import Foundation

/// The words Finance Sandbox uses, in one place. Screens use these instead of writing their own,
/// so the same situation reads the same everywhere. Trades are always "simulated orders"; nothing
/// says or implies that real money or real securities are involved.
public enum ContentStandards {
    public enum Empty {
        public static let portfolio = "Your portfolio is waiting for its first investment."
        public static let watchlist = "Add assets to follow their performance."
        public static let searchResults = "No investments match your search. Try a ticker such as the first letters of a fund’s name."
        public static let activity = "No transactions yet. Record one to see it here."
        public static let orders = "No orders yet. Your simulated orders will appear here."
        public static let goals = "No savings goals yet."
        public static let chart = "Not enough history to draw a chart yet. Values appear after the next simulated close."
    }

    public enum Validation {
        public static let invalidQuantity = "Enter a valid quantity to continue."
        public static let invalidAmount = "Enter a valid amount to continue, such as 250 or 99.50."
        public static let insufficientFunds = "You don’t have enough available buying power for this transaction."
        public static let invalidLimit = "Enter a limit price greater than $0."
    }

    public enum Success {
        public static let order = "Your simulated order is complete."
        public static let orderOpen = "Your simulated order is placed and waiting to fill."
        public static let transfer = "Your simulated transfer is complete."
        public static let watchlistAdded = "Added to your watchlist."
        public static let watchlistRemoved = "Removed from your watchlist."
    }

    public enum Loading {
        public static let portfolio = "Updating your portfolio…"
        public static let saves = "Opening your saves…"
        public static let order = "Placing your simulated order…"
    }

    public enum Failure {
        public static let orderTitle = "Your order wasn’t placed"
        public static let inputKept = "Your entries are kept, so you can fix them and try again."
        public static let notSaved = "Your last change was not saved."
    }

    public enum Simulation {
        public static let badge = "Simulated"
        public static let disclaimer = "Finance Sandbox is an educational simulation. Accounts, balances, instruments and prices are fictional; no real money moves and no real securities are bought or sold. Nothing here is financial advice."
        public static let syntheticPrices = "Every fund and company here is fictional, and every price is generated for teaching. Nothing here is real market data, a forecast or investment advice."
        public static let simulatedMarket = "Simulated market"
        public static let realExchange = "U.S. exchanges (real time)"
        /// Shown under a negative net worth. The starting scenario owes more on its student loan and
        /// card than it holds, so a new player starts below zero; this says that it is expected.
        public static let negativeNetWorth = "Below zero because the fictional starting scenario includes a student loan and a card balance. That’s expected at the start: paying down debt and saving move it up."
    }

    public enum Actions {
        public static let trade = "Trade"
        public static let buy = "Buy"
        public static let sell = "Sell"
        public static let transfer = "Transfer"
        public static let review = "Review order"
        public static let placeOrder = "Place simulated order"
        public static let swipeToPlace = "Swipe up to place order"
        public static let viewPortfolio = "View portfolio"
        public static let done = "Done"
        public static let addToWatchlist = "Add to watchlist"
        public static let removeFromWatchlist = "Remove from watchlist"
    }
}
