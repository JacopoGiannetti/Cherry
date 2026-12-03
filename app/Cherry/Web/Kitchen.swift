import Foundation

// web/src/lib/kitchen.ts: corsie, porzioni, ricette → lista, link, tempi.

enum Kitchen {
    struct Section { let label: String; let emoji: String; let order: Int }

    static let sections: [String: Section] = [
        "produce": .init(label: "Produce", emoji: "🥬", order: 0),
        "meat_seafood": .init(label: "Meat & seafood", emoji: "🥩", order: 1),
        "proteins": .init(label: "Proteins", emoji: "🍗", order: 1),
        "dairy_eggs": .init(label: "Dairy & eggs", emoji: "🧀", order: 2),
        "dairy_alternatives": .init(label: "Dairy & eggs", emoji: "🧀", order: 2),
        "bakery": .init(label: "Bakery", emoji: "🥖", order: 3),
        "grains_pasta": .init(label: "Pasta, rice & grains", emoji: "🍝", order: 4),
        "canned_jarred": .init(label: "Cans & jars", emoji: "🥫", order: 5),
        "spices_condiments": .init(label: "Spices & condiments", emoji: "🧂", order: 6),
        "nuts_seeds": .init(label: "Nuts & seeds", emoji: "🥜", order: 7),
        "frozen": .init(label: "Frozen", emoji: "🧊", order: 8),
        "snacks_drinks": .init(label: "Snacks & drinks", emoji: "🥤", order: 9),
        "other": .init(label: "Everything else", emoji: "🛒", order: 10),
    ]
    static func section(_ key: String?) -> Section { sections[key ?? "other"] ?? sections["other"]! }
    static func itemEmoji(_ emoji: String?, _ section: String?) -> String { emoji ?? Self.section(section).emoji }

    // MARK: Porzioni: "1 1/2 cups" × 2 = "3 cups"

    private static let unicodeFractions: [Character: Double] = ["½": 0.5, "⅓": 1.0 / 3, "⅔": 2.0 / 3, "¼": 0.25, "¾": 0.75, "⅛": 0.125]

    private static func parseLeading(_ q: String) -> (value: Double, rest: String)? {
        var s = ""
        for c in q.trimmingCharacters(in: .whitespaces) { if let f = unicodeFractions[c] { s += " \(f)" } else { s.append(c) } }
        s = s.trimmingCharacters(in: .whitespaces)
        guard let re = try? NSRegularExpression(pattern: #"^(\d+(?:\.\d+)?)(?:\s+(\d+)/(\d+)|\s+(0?\.\d+))?|^(\d+)/(\d+)"#),
              let m = re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) else { return nil }
        func g(_ i: Int) -> String? { Range(m.range(at: i), in: s).map { String(s[$0]) } }
        var value: Double
        if let a = g(5), let b = g(6) { value = Double(a)! / Double(b)! } else {
            value = Double(g(1) ?? "0") ?? 0
            if let a = g(2), let b = g(3), let x = Double(a), let y = Double(b), y != 0 { value += x / y }
            if let d = g(4) { value += Double(d) ?? 0 }
        }
        let end = Range(m.range, in: s)!.upperBound
        return (value, String(s[end...]))
    }

    private static func pretty(_ n: Double) -> String {
        let whole = floor(n + 1e-9)
        let frac = n - whole
        let fracs: [(Double, String)] = [(0.125, "⅛"), (0.25, "¼"), (1.0 / 3, "⅓"), (0.5, "½"), (2.0 / 3, "⅔"), (0.75, "¾")]
        if frac < 0.06 { return whole > 0 ? String(Int(whole)) : (n > 0 ? "⅛" : "0") }
        if frac > 0.94 { return String(Int(whole) + 1) }
        let sym = fracs.min { abs($0.0 - frac) < abs($1.0 - frac) }!.1
        return whole > 0 ? "\(Int(whole))\(sym)" : sym
    }

    static func scale(_ quantity: String?, _ factor: Double) -> String {
        guard let quantity, !quantity.isEmpty, factor != 1 else { return quantity ?? "" }
        if let re = try? NSRegularExpression(pattern: #"^([\d./\s½⅓⅔¼¾⅛]+?)\s*[-–]\s*([\d./½⅓⅔¼¾⅛]+)(.*)$"#),
           let m = re.firstMatch(in: quantity.trimmingCharacters(in: .whitespaces), range: NSRange(quantity.trimmingCharacters(in: .whitespaces).startIndex..., in: quantity.trimmingCharacters(in: .whitespaces))) {
            let t = quantity.trimmingCharacters(in: .whitespaces)
            func g(_ i: Int) -> String { Range(m.range(at: i), in: t).map { String(t[$0]) } ?? "" }
            if let lo = parseLeading(g(1)), let hi = parseLeading(g(2)) {
                return "\(pretty(lo.value * factor))–\(pretty(hi.value * factor))\(g(3))"
            }
        }
        guard let p = parseLeading(quantity) else { return quantity }
        let sep = p.rest.hasPrefix(" ") || p.rest.isEmpty ? "" : " "
        return "\(pretty(p.value * factor))\(sep)\(p.rest)".trimmingCharacters(in: .whitespaces)
    }

    // MARK: Ricette → lista

    static func merge(_ list: WGroceryList?, _ recipes: [WRecipe]) -> WGroceryList {
        var items = list?.items ?? []
        var recipeIds = list?.recipeIds ?? []
        var byName: [String: Int] = [:]
        for (i, it) in items.enumerated() { byName[it.name.lowercased().trimmingCharacters(in: .whitespaces)] = i }
        for r in recipes where !recipeIds.contains(r.id) {
            recipeIds.append(r.id)
            for g in r.ingredients {
                let key = g.name.lowercased().trimmingCharacters(in: .whitespaces)
                guard !key.isEmpty else { continue }
                if let i = byName[key] {
                    if let q = g.quantity, !q.isEmpty, !items[i].quantity.contains(q) {
                        items[i].quantity = items[i].quantity.isEmpty ? q : "\(items[i].quantity) + \(q)"
                    }
                    if !items[i].recipeIds.contains(r.id) { items[i].recipeIds.append(r.id) }
                    items[i].checked = false
                } else {
                    items.append(WGroceryItem(name: g.name, quantity: g.quantity ?? "", section: g.storeSection ?? "other", emoji: g.emoji, recipeIds: [r.id]))
                    byName[key] = items.count - 1
                }
            }
        }
        var out = WGroceryList(items: items, recipeIds: recipeIds)
        out.ownerUid = list?.ownerUid; out.ownerName = list?.ownerName; out.recipes = list?.recipes
        return out
    }

    static func remove(_ list: WGroceryList, recipe id: String) -> WGroceryList {
        var out = list
        out.items = list.items.map { var i = $0; i.recipeIds.removeAll { $0 == id }; return i }.filter { $0.manual || !$0.recipeIds.isEmpty }
        out.recipeIds = list.recipeIds.filter { $0 != id }
        return out
    }

    // MARK: Link

    private static let social = #"https?://[^\s]*(tiktok\.com|instagram\.com|instagr\.am)/[^\s]+"#
    static func isSocialLink(_ text: String) -> Bool { text.range(of: social, options: [.regularExpression, .caseInsensitive]) != nil }
    static func extractLink(_ text: String) -> String? {
        text.range(of: social, options: [.regularExpression, .caseInsensitive]).map { String(text[$0]) }
    }

    static func fmtTime(_ sec: Double) -> String {
        let s = max(0, Int(sec.rounded()))
        return "\(s / 60):\(String(format: "%02d", s % 60))"
    }

    static func minutes(_ n: Int?) -> String? {
        guard let n, n > 0 else { return nil }
        if n < 60 { return "\(n) min" }
        let h = n / 60, m = n % 60
        return m > 0 ? "\(h) h \(m) min" : "\(h) h"
    }

    // MARK: Articoli scritti a mano: emoji e corsia dal nome

    private static let guess: [(String, String, String)] = [
        ("milk|latte", "🥛", "dairy_eggs"), ("egg|uova", "🥚", "dairy_eggs"), ("cheese|parmesan|mozzarella|feta|formaggio", "🧀", "dairy_eggs"),
        ("butter|burro", "🧈", "dairy_eggs"), ("yog(h)?urt", "🥛", "dairy_eggs"), ("cream|panna", "🥛", "dairy_eggs"),
        ("bread|pane|bun|bagel|baguette|dough|impasto|pizza base|pastry|focaccia", "🍞", "bakery"), ("tortilla|wrap", "🌮", "bakery"),
        ("banana", "🍌", "produce"), ("apple|mela", "🍎", "produce"), ("lemon|lime|limone", "🍋", "produce"), ("orange|arancia", "🍊", "produce"),
        ("berr|fragol", "🍓", "produce"), ("grape|uva", "🍇", "produce"), ("avocado", "🥑", "produce"), ("tomato|pomodor", "🍅", "produce"),
        ("onion|cipoll|shallot", "🧅", "produce"), ("garlic|aglio", "🧄", "produce"), ("potato|patat", "🥔", "produce"), ("carrot|carot", "🥕", "produce"),
        ("pepper|peperon", "🫑", "produce"), ("salad|lettuce|spinach|kale|insalat|basil|parsley|cilantro|herb", "🥬", "produce"),
        ("mushroom|fungh", "🍄", "produce"), ("cucumber|cetriol|zucchin", "🥒", "produce"), ("broccoli", "🥦", "produce"), ("corn|mais", "🌽", "produce"),
        ("chicken|pollo", "🍗", "meat_seafood"), ("beef|steak|manzo|mince|ground", "🥩", "meat_seafood"), ("bacon|ham|prosciutto|sausage|salsicc", "🥓", "meat_seafood"),
        ("salmon|tuna|fish|pesce|shrimp|prawn|gamber", "🐟", "meat_seafood"),
        ("pasta|spaghetti|penne|noodle", "🍝", "grains_pasta"), ("rice|riso", "🍚", "grains_pasta"), ("flour|farina|oat", "🌾", "grains_pasta"),
        ("coffee|caff", "☕", "snacks_drinks"), (#"tea\b|tè"#, "🍵", "snacks_drinks"), ("water|acqua", "💧", "snacks_drinks"), ("juice|succo", "🧃", "snacks_drinks"),
        ("wine|vino", "🍷", "snacks_drinks"), ("beer|birra", "🍺", "snacks_drinks"), ("chocolate|cioccolat", "🍫", "snacks_drinks"), ("chips|crisps|snack|cookie|biscott", "🍪", "snacks_drinks"),
        ("oil|olio", "🫒", "spices_condiments"), ("salt|sale|pepper|spice|sauce|salsa|ketchup|mayo|mustard|vinegar|aceto|honey|miele|sugar|zucchero", "🧂", "spices_condiments"),
        ("frozen|ice cream|gelato|surgel", "🧊", "frozen"), ("can|beans|fagiol|chickpea|ceci|tomato sauce|passata", "🥫", "canned_jarred"),
        ("nut|almond|mandorl|peanut|walnut|seed", "🥜", "nuts_seeds"),
        ("soap|detergent|paper|tissue|sponge|toilet|shampoo|toothpaste|sapone|carta", "🧻", "other"),
    ]

    static func guessItem(_ name: String) -> (emoji: String?, section: String) {
        for (re, emoji, sec) in guess where name.range(of: re, options: [.regularExpression, .caseInsensitive]) != nil { return (emoji, sec) }
        return (nil, "other")
    }

    /// Ciò che compri spesso: contato sulle spese passate, escluso quanto è già da comprare.
    static func recurring(_ trips: [WTrip]?, _ list: WGroceryList?, max: Int = 12) -> [WGroceryItem] {
        let open = Set((list?.items ?? []).filter { !$0.checked }.map { $0.name.lowercased().trimmingCharacters(in: .whitespaces) })
        var seen: [String: (item: WGroceryItem, count: Int, last: Double)] = [:]
        var order: [String] = []
        for t in trips ?? [] {
            for i in t.items {
                let key = i.name.lowercased().trimmingCharacters(in: .whitespaces)
                if key.isEmpty || open.contains(key) { continue }
                if seen[key] != nil { seen[key]!.count += 1 } else { seen[key] = (i, 1, t.at); order.append(key) }
            }
        }
        return order.compactMap { seen[$0] }.sorted { $0.count != $1.count ? $0.count > $1.count : $0.last > $1.last }.prefix(max).map(\.item)
    }
}
