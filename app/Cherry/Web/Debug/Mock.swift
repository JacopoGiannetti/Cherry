import Foundation

#if DEBUG
// Solo in sviluppo (argomento di avvio -cherryMock): l'app con ricette di esempio, senza account,
// per provare le schermate sul simulatore. Come /app/?mock del sito. Nell'app pubblicata non esiste.
enum Mock {
    static var on: Bool { ProcessInfo.processInfo.arguments.contains("-cherryMock") || ProcessInfo.processInfo.environment["CHERRY_MOCK"] == "1" }

    static func recipes() -> [WRecipe] {
        guard let url = Bundle.main.url(forResource: "mock-recipe", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let d = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [] }
        let plate = { (n: String) in "https://hellocherry.app/assets/food/\(n).jpg" }
        var base = WRecipe(id: "demo", d)
        base.imageUrl = "https://hellocherry.app/assets/food/serve.jpg"
        base.favorite = true
        func copy(_ id: String, _ t: String, _ c: String, _ m: Int, _ img: String) -> WRecipe {
            var r = base; r.id = id; r.title = t; r.cuisine = c; r.cookMinutes = m; r.imageUrl = plate(img); r.favorite = false; return r
        }
        var ig = copy("m6", "Teriyaki Salmon Bowl", "Japanese", 15, "v-teriyaki")
        ig.embed = .instagram("Ddr2zmbSeGj"); ig.platform = "instagram"; ig.sourceUrl = "https://www.instagram.com/reel/Ddr2zmbSeGj/"
        ig.segments = nil
        ig.stepFrames = (0..<ig.steps.count).map { i in
            WStepFrames(step: i, frames: [WFrame(url: plate(["v-teriyaki", "v-ramen", "v-curry"][i % 3]), caption: "Step \(i + 1)"),
                                          WFrame(url: plate(["v-beans", "v-tacos"][i % 2]), caption: "Then this")])
        }
        var importing = WRecipe(id: "m5", title: "Reading the video…"); importing.status = "importing"; importing.importStage = "watching"
        return [base, copy("m2", "Crispy Mushroom Tacos", "Mexican", 25, "v-tacos"), copy("m3", "Miso Ramen", "Japanese", 40, "v-ramen"),
                copy("m4", "Margherita Pizza", "Italian", 30, "v-pizza"), ig, importing]
    }

    static func categories() -> [WCategory] {
        [WCategory(id: "c1", ["name": "Weeknights", "emoji": "🌙", "recipeIds": ["m2", "m4"], "createdAt": 1]),
         WCategory(id: "c2", ["name": "Date night", "emoji": "🕯️", "recipeIds": ["demo"], "createdAt": 2])]
    }

    static func trips() -> [WTrip] {
        let now = Date().timeIntervalSince1970 * 1000
        func item(_ n: String, _ s: String, _ e: String, _ q: String = "") -> [String: Any] {
            ["id": UUID().uuidString, "name": n, "quantity": q, "section": s, "emoji": e, "checked": true, "recipeIds": [String](), "manual": true]
        }
        return [WTrip(id: "t1", ["at": now - 3 * 864e5, "recipeIds": ["m2"], "items": [item("Milk", "dairy_eggs", "🥛"), item("Bananas", "produce", "🍌", "6"), item("Coffee", "snacks_drinks", "☕")]]),
                WTrip(id: "t2", ["at": now - 10 * 864e5, "recipeIds": [String](), "items": [item("Milk", "dairy_eggs", "🥛"), item("Eggs", "dairy_eggs", "🥚", "12")]])]
    }
}
#endif
