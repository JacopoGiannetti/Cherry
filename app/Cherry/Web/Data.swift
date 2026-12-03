import Foundation
import SwiftUI
import FirebaseAuth
import FirebaseFirestore
import FirebaseStorage
import StoreKit
import SuperwallKit

// I dati della web app (web/src/lib/types.ts e store.ts), con gli stessi percorsi Firestore:
// la stessa persona vede le stesse ricette, la stessa lista e le stesse categorie sul sito e qui.

// MARK: - Modelli

struct WIngredient: Equatable, Hashable {
    var name: String
    var quantity: String?
    var storeSection: String?
    var emoji: String?

    init(name: String, quantity: String? = nil, storeSection: String? = nil, emoji: String? = nil) {
        self.name = name; self.quantity = quantity; self.storeSection = storeSection; self.emoji = emoji
    }
    init(_ d: [String: Any]) {
        name = d["name"] as? String ?? ""
        quantity = d["quantity"] as? String
        storeSection = d["storeSection"] as? String
        emoji = d["emoji"] as? String
    }
    var dict: [String: Any] {
        var d: [String: Any] = ["name": name]
        if let quantity, !quantity.isEmpty { d["quantity"] = quantity }
        if let storeSection { d["storeSection"] = storeSection }
        if let emoji { d["emoji"] = emoji }
        return d
    }
}

struct WSegment: Equatable, Hashable {
    var start: Double, end: Double
    var title: String?
    var steps: [Int], ingredients: [Int]
    init(_ d: [String: Any]) {
        start = num(d["start"]) ?? 0
        end = num(d["end"]) ?? 0
        title = d["title"] as? String
        steps = (d["steps"] as? [Any])?.compactMap { num($0).map(Int.init) } ?? []
        ingredients = (d["ingredients"] as? [Any])?.compactMap { num($0).map(Int.init) } ?? []
    }
    var dict: [String: Any] {
        var d: [String: Any] = ["start": start, "end": end, "steps": steps, "ingredients": ingredients]
        if let title { d["title"] = title }
        return d
    }
}

enum WEmbed: Equatable, Hashable {
    case tiktok(String), instagram(String), file(String)
    init?(_ d: [String: Any]?) {
        guard let d, let type = d["type"] as? String else { return nil }
        switch type {
        case "tiktok": guard let id = d["postId"] as? String else { return nil }; self = .tiktok(id)
        case "instagram": guard let s = d["shortcode"] as? String else { return nil }; self = .instagram(s)
        case "file": guard let u = d["url"] as? String else { return nil }; self = .file(u)
        default: return nil
        }
    }
    /// Come embedFromUrl del web: le ricette senza embed lo ricavano dal link.
    static func from(url: String?) -> WEmbed? {
        guard let url else { return nil }
        if let m = url.firstMatch(#"instagram\.com/(?:reel|reels|p|tv)/([A-Za-z0-9_-]+)"#) { return .instagram(m) }
        if let m = url.firstMatch(#"tiktok\.com/.*?/(?:video|photo)/(\d{8,})"#) ?? url.firstMatch(#"[?&]item_id=(\d{8,})"#) { return .tiktok(m) }
        return nil
    }
}

struct WFrame: Equatable, Hashable { var url: String; var caption: String }
struct WStepFrames: Equatable, Hashable { var step: Int; var frames: [WFrame] }

struct WCreator: Equatable, Hashable {
    var platform: String, handle: String, name: String?, profileUrl: String, avatar: String?
    init?(_ d: [String: Any]?) {
        guard let d, let handle = d["handle"] as? String else { return nil }
        platform = d["platform"] as? String ?? ""
        self.handle = handle
        name = d["name"] as? String
        profileUrl = d["profileUrl"] as? String ?? ""
        avatar = d["avatar"] as? String
    }
}

struct WRecipe: Identifiable, Equatable, Hashable {
    var id: String
    var title: String
    var status: String = "ready" // importing | ready | failed
    var importStage: String?
    var error: String?
    var sourceUrl: String?
    var platform: String?
    var embed: WEmbed?
    var cuisine: String?
    var servings: Int?
    var cookMinutes: Int?
    var ingredients: [WIngredient] = []
    var steps: [String] = []
    var segments: [WSegment]?
    var stepFrames: [WStepFrames]?
    var stepFramesStatus: String?
    var stepFramesSince: Double?
    var imageUrl: String?
    var creator: WCreator?
    var createdAt: Date?
    var favorite = false
    var origin: String?
    var preset = false

    var importing: Bool { status == "importing" }
    var failed: Bool { status == "failed" }
    var hasFrames: Bool { !(stepFrames ?? []).isEmpty }

    init(id: String, title: String = "") { self.id = id; self.title = title }

    init(id: String, _ d: [String: Any]) {
        self.id = id
        title = d["title"] as? String ?? ""
        status = d["status"] as? String ?? "ready"
        importStage = d["importStage"] as? String
        error = d["error"] as? String
        sourceUrl = d["sourceUrl"] as? String
        platform = d["platform"] as? String
        embed = WEmbed(d["embed"] as? [String: Any]) ?? WEmbed.from(url: sourceUrl)
        if platform == nil, let s = sourceUrl {
            platform = s.range(of: "tiktok", options: .caseInsensitive) != nil ? "tiktok"
                : s.range(of: #"instagram|instagr\.am"#, options: [.regularExpression, .caseInsensitive]) != nil ? "instagram" : nil
        }
        cuisine = d["cuisine"] as? String
        servings = num(d["servings"]).map(Int.init)
        cookMinutes = num(d["cookMinutes"]).map(Int.init)
        ingredients = (d["ingredients"] as? [[String: Any]])?.map(WIngredient.init) ?? []
        steps = (d["steps"] as? [Any])?.compactMap { $0 as? String } ?? []
        segments = (d["segments"] as? [[String: Any]])?.map(WSegment.init)
        stepFrames = (d["stepFrames"] as? [[String: Any]])?.map { s in
            WStepFrames(step: num(s["step"]).map(Int.init) ?? 0,
                        frames: (s["frames"] as? [[String: Any]])?.compactMap { f in
                            (f["url"] as? String).map { WFrame(url: $0, caption: f["caption"] as? String ?? "") }
                        } ?? [])
        }
        stepFramesStatus = d["stepFramesStatus"] as? String
        stepFramesSince = num(d["stepFramesSince"])
        imageUrl = d["imageUrl"] as? String
        creator = WCreator(d["creator"] as? [String: Any])
        createdAt = (d["createdAt"] as? Timestamp)?.dateValue()
        favorite = d["favorite"] as? Bool ?? false
        origin = d["origin"] as? String
        preset = d["preset"] as? Bool ?? false
    }
}

struct WGroceryItem: Identifiable, Equatable, Hashable {
    var id: String
    var name: String
    var quantity: String
    var section: String
    var emoji: String?
    var checked: Bool
    var recipeIds: [String]
    var manual: Bool = false

    init(id: String = UUID().uuidString.lowercased(), name: String, quantity: String = "", section: String = "other",
         emoji: String? = nil, checked: Bool = false, recipeIds: [String] = [], manual: Bool = false) {
        self.id = id; self.name = name; self.quantity = quantity; self.section = section
        self.emoji = emoji; self.checked = checked; self.recipeIds = recipeIds; self.manual = manual
    }
    init(_ d: [String: Any]) {
        id = d["id"] as? String ?? UUID().uuidString.lowercased()
        name = d["name"] as? String ?? ""
        quantity = d["quantity"] as? String ?? ""
        section = d["section"] as? String ?? "other"
        emoji = d["emoji"] as? String
        checked = d["checked"] as? Bool ?? false
        recipeIds = d["recipeIds"] as? [String] ?? []
        manual = d["manual"] as? Bool ?? false
    }
    var dict: [String: Any] {
        var d: [String: Any] = ["id": id, "name": name, "quantity": quantity, "section": section, "checked": checked, "recipeIds": recipeIds]
        if let emoji { d["emoji"] = emoji }
        if manual { d["manual"] = true }
        return d
    }
}

struct WSharedRecipe: Equatable, Hashable { var id: String, title: String, imageUrl: String? }

struct WGroceryList: Equatable {
    var items: [WGroceryItem] = []
    var recipeIds: [String] = []
    var ownerUid: String?
    var ownerName: String?
    var recipes: [WSharedRecipe]?

    init(items: [WGroceryItem] = [], recipeIds: [String] = []) { self.items = items; self.recipeIds = recipeIds }
    init(_ d: [String: Any]) {
        items = (d["items"] as? [[String: Any]])?.map(WGroceryItem.init) ?? []
        recipeIds = d["recipeIds"] as? [String] ?? []
        ownerUid = d["ownerUid"] as? String
        ownerName = d["ownerName"] as? String
        recipes = (d["recipes"] as? [[String: Any]])?.compactMap { r in
            (r["id"] as? String).map { WSharedRecipe(id: $0, title: r["title"] as? String ?? "", imageUrl: r["imageUrl"] as? String) }
        }
    }
}

struct WTrip: Identifiable, Equatable {
    var id: String
    var at: Double
    var items: [WGroceryItem]
    var recipeIds: [String]
    init(id: String, _ d: [String: Any]) {
        self.id = id
        at = num(d["at"]) ?? 0
        items = (d["items"] as? [[String: Any]])?.map(WGroceryItem.init) ?? []
        recipeIds = d["recipeIds"] as? [String] ?? []
    }
}

struct WCategory: Identifiable, Equatable {
    var id: String
    var name: String
    var emoji: String?
    var recipeIds: [String]
    var createdAt: Double?
    init(id: String, _ d: [String: Any]) {
        self.id = id
        name = d["name"] as? String ?? ""
        emoji = d["emoji"] as? String
        recipeIds = d["recipeIds"] as? [String] ?? []
        createdAt = num(d["createdAt"])
    }
}

struct RecipePrefs: Equatable { var language: String; var units: String }

let LANGUAGES: [(String, String, String)] = [
    ("en", "English", "🇺🇸"), ("it", "Italiano", "🇮🇹"), ("es", "Español", "🇪🇸"),
    ("fr", "Français", "🇫🇷"), ("de", "Deutsch", "🇩🇪"), ("pt", "Português", "🇧🇷"),
]

private func num(_ v: Any?) -> Double? {
    switch v {
    case let d as Double: d
    case let i as Int: Double(i)
    case let n as NSNumber: n.doubleValue
    case let s as String: Double(s)
    default: nil
    }
}

extension String {
    func firstMatch(_ pattern: String) -> String? {
        guard let re = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive),
              let m = re.firstMatch(in: self, range: NSRange(startIndex..., in: self)), m.numberOfRanges > 1,
              let r = Range(m.range(at: 1), in: self) else { return nil }
        return String(self[r])
    }
}

// MARK: - Il negozio dei dati (store.ts)

/// Una sola sottoscrizione per dato, viva finché l'utente resta lo stesso:
/// tornando a una schermata le ricette sono già lì.
@MainActor
final class WebStore: ObservableObject {
    static let shared = WebStore()

    @Published private(set) var uid: String?
    @Published private(set) var user: User?
    @Published private(set) var doc: [String: Any]?
    @Published private(set) var docReady = false
    @Published private(set) var recipes: [WRecipe]?
    @Published private(set) var categories: [WCategory]?
    @Published private(set) var trips: [WTrip]?
    /// undefined (nil + !shareKnown) finché non si sa; poi l'id o nil.
    @Published private(set) var shareId: String?
    @Published private(set) var shareKnown = false
    @Published private(set) var list: WGroceryList?
    @Published private(set) var listReady = false

    private var listeners: [ListenerRegistration] = []
    private var listListener: ListenerRegistration?
    private var authHandle: IDTokenDidChangeListenerHandle?

    var db: Firestore { Firestore.firestore(database: AppConfig.firestoreDatabaseID) }

    /// Web: stripe attivo, in prova o in ritardo; oppure l'abbonamento dell'App Store (webhook Superwall).
    /// Le stesse regole del server (backend/lib/entitlement.js): Stripe attivo o in prova, abbonamento
    /// App Store (scritto dal webhook di Superwall), accesso a vita del sito.
    var webEntitled: Bool {
        guard let d = doc else { return false }
        let stripe = d["stripe"] as? [String: Any]
        if let s = stripe?["status"] as? String {
            // A fine prova con la carta rifiutata ("past_due" senza un pagamento vero) niente accesso.
            let trialUnpaid = s == "past_due" && stripe?["trialEnd"] != nil && stripe?["paidAt"] == nil
            if ["active", "trialing", "past_due"].contains(s), !trialUnpaid { return true }
        }
        if (d["subscription"] as? [String: Any])?["status"] as? String == "active" { return true }
        return (d["lifetime"] as? [String: Any])?["active"] as? Bool == true
    }

    var prefs: RecipePrefs {
        let p = doc?["recipePrefs"] as? [String: Any]
        let language = p?["language"] as? String ?? "en"
        return RecipePrefs(language: language, units: p?["units"] as? String ?? (language == "en" ? "us" : "metric"))
    }

    var stripe: [String: Any]? { doc?["stripe"] as? [String: Any] }

    private(set) var isMock = false

    func start() {
        if isMock { return }
        #if DEBUG
        if Mock.on {
            isMock = true
            uid = "mock"; docReady = true; listReady = true; shareKnown = true
            doc = ["stripe": ["status": "active", "interval": "year", "customerId": "cus_mock", "currentPeriodEnd": Date().timeIntervalSince1970 * 1000 + 200 * 864e5]]
            recipes = Mock.recipes(); categories = Mock.categories(); trips = Mock.trips(); list = WGroceryList()
            return
        }
        #endif
        guard authHandle == nil, FirebaseBootstrap.isConfigured else { return }
        // Il token cambia anche quando l'utente anonimo diventa un account vero (link): lì lo stato no.
        authHandle = Auth.auth().addIDTokenDidChangeListener { [weak self] _, user in
            Task { @MainActor in self?.adopt(user) }
        }
    }

    private func adopt(_ user: User?) {
        self.user = user
        // Come il sito senza login prima di pagare: anche l'ospite (anonimo) ha il suo ricettario e il suo
        // abbonamento; quando salva il login l'uid resta lo stesso, quindi non cambia niente.
        let next = user?.uid
        guard next != uid else { if next == nil { docReady = true }; return }
        stop()
        uid = next
        guard let uid = next else { docReady = true; return }
        let me = db.collection("users").document(uid)
        // Gli acquisti dell'App Store seguono questo uid (ospite compreso, come i pagamenti Stripe del sito).
        if !Secrets.superwallAPIKey.isEmpty { Superwall.shared.identify(userId: uid) }
        Analytics.identify(uid)
        var claimed = false
        listeners.append(me.addSnapshotListener { [weak self] snap, _ in
            guard let self else { return }
            self.doc = snap?.data(); self.docReady = true
            if !claimed, snap?.metadata.isFromCache == false, !self.webEntitled {
                claimed = true
                Task { await self.claimAppStore() }
            }
        })
        listeners.append(me.collection("savedRecipes").order(by: "createdAt", descending: true).addSnapshotListener { [weak self] snap, _ in
            self?.recipes = snap?.documents.map { WRecipe(id: $0.documentID, $0.data()) }.filter { !$0.preset } ?? []
        })
        listeners.append(me.collection("collections").order(by: "createdAt").addSnapshotListener { [weak self] snap, _ in
            self?.categories = snap?.documents.map { WCategory(id: $0.documentID, $0.data()) } ?? []
        })
        listeners.append(me.collection("trips").order(by: "at", descending: true).limit(to: 30).addSnapshotListener { [weak self] snap, _ in
            self?.trips = snap?.documents.map { WTrip(id: $0.documentID, $0.data()) } ?? []
        })
        listeners.append(me.collection("lists").document("share").addSnapshotListener { [weak self] snap, _ in
            guard let self else { return }
            let id = snap?.data()?["id"] as? String
            let changed = !self.shareKnown || id != self.shareId
            self.shareId = id; self.shareKnown = true
            if changed { self.listenList() }
        })
    }

    private func listenList() {
        listListener?.remove()
        guard let uid else { return }
        let ref = shareId.map { db.collection("sharedLists").document($0) } ?? db.collection("users").document(uid).collection("lists").document("current")
        listListener = ref.addSnapshotListener { [weak self] snap, _ in
            guard let self else { return }
            self.list = snap.flatMap { $0.exists ? WGroceryList($0.data() ?? [:]) : nil }
            self.listReady = true
        }
    }

    private func stop() {
        listeners.forEach { $0.remove() }; listeners = []
        listListener?.remove(); listListener = nil
        doc = nil; docReady = false; recipes = nil; categories = nil; trips = nil
        shareId = nil; shareKnown = false; list = nil; listReady = false
    }

    func recipe(_ id: String) -> WRecipe? { recipes?.first { $0.id == id } }

    /// Abbonato sull'App Store ma l'account non lo sa (comprato prima di entrare, sull'anonimo):
    /// la transazione firmata da Apple va al server, che sposta l'abbonamento qui. Vale anche sul sito.
    func claimAppStore() async {
        for await result in Transaction.currentEntitlements {
            guard case .verified(let t) = result, t.revocationDate == nil, (t.expirationDate ?? .distantFuture) > Date() else { continue }
            _ = try? await WebAPI.call("/appstore/claim", ["jws": result.jwsRepresentation])
            return
        }
    }

    // MARK: Ricette

    private func recipeRef(_ id: String) -> DocumentReference? {
        guard let uid else { return nil }
        return db.collection("users").document(uid).collection("savedRecipes").document(id)
    }

    func deleteRecipe(_ id: String) async throws { try await recipeRef(id)?.delete() }

    func setFavorite(_ id: String, _ on: Bool) {
        if let i = recipes?.firstIndex(where: { $0.id == id }) { recipes?[i].favorite = on }
        if isMock { return }
        recipeRef(id)?.updateData(["favorite": on])
    }

    static func newRecipeId() -> String { "m" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(20) }

    /// Salva una ricetta scritta (o corretta) a mano. Solo i campi passati cambiano.
    func saveRecipe(_ id: String, _ data: [String: Any], isNew: Bool) async throws {
        var d = data
        if isNew { d["status"] = "ready"; d["origin"] = "manual"; d["createdAt"] = FieldValue.serverTimestamp() }
        d["updatedAt"] = FieldValue.serverTimestamp()
        try await recipeRef(id)?.setData(d, merge: true)
    }

    // MARK: Lista della spesa

    /// L'unico modo di cambiare la lista: riceve la versione più recente e ne restituisce una nuova.
    /// Cambia subito sullo schermo, poi salva: al supermercato la spunta non deve aspettare la rete.
    func editList(_ fn: @escaping (WGroceryList) -> WGroceryList) async throws {
        guard let uid else { return }
        let next = fn(list ?? WGroceryList())
        list = next
        if isMock { return }
        if let shareId {
            let ref = db.collection("sharedLists").document(shareId)
            let recipes = snapRecipes(next.recipeIds)
            _ = try await db.runTransaction { tx, errPtr in
                do {
                    let snap = try tx.getDocument(ref)
                    guard snap.exists else {
                        errPtr?.pointee = NSError(domain: "cherry", code: 1, userInfo: [NSLocalizedDescriptionKey: "This list is no longer shared."])
                        return nil
                    }
                    let fresh = fn(WGroceryList(snap.data() ?? [:]))
                    var patch: [String: Any] = ["items": fresh.items.map(\.dict), "recipeIds": fresh.recipeIds, "updatedAt": FieldValue.serverTimestamp()]
                    if let recipes { patch["recipes"] = recipes.map { ["id": $0.id, "title": $0.title, "imageUrl": ($0.imageUrl as Any?) ?? NSNull()] as [String: Any] } }
                    tx.setData(patch, forDocument: ref, merge: true)
                } catch let e as NSError { errPtr?.pointee = e }
                return nil
            }
        } else {
            try await db.collection("users").document(uid).collection("lists").document("current")
                .setData(["items": next.items.map(\.dict), "recipeIds": next.recipeIds, "updatedAt": FieldValue.serverTimestamp()])
        }
    }

    private func snapRecipes(_ ids: [String]) -> [WSharedRecipe]? {
        guard let all = recipes else { return nil }
        return ids.compactMap { id in all.first { $0.id == id } }.map { WSharedRecipe(id: $0.id, title: $0.title, imageUrl: $0.imageUrl) }
    }

    private static let idChars = Array("abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789")

    /// Mette la lista online: da qui in poi la modificano tutti quelli che hanno il link.
    func shareList(ownerName: String) async throws -> String {
        if let shareId { return shareId }
        guard let uid else { throw URLError(.userAuthenticationRequired) }
        let id = String((0..<16).map { _ in Self.idChars.randomElement()! })
        let me = db.collection("users").document(uid)
        let own = WGroceryList(try await me.collection("lists").document("current").getDocument().data() ?? [:])
        try await db.collection("sharedLists").document(id).setData([
            "items": own.items.map(\.dict), "recipeIds": own.recipeIds,
            "recipes": (snapRecipes(own.recipeIds) ?? []).map { ["id": $0.id, "title": $0.title, "imageUrl": ($0.imageUrl as Any?) ?? NSNull()] as [String: Any] },
            "ownerUid": uid, "ownerName": ownerName, "createdAt": FieldValue.serverTimestamp(), "updatedAt": FieldValue.serverTimestamp(),
        ])
        try await me.collection("lists").document("share").setData(["id": id])
        return id
    }

    /// Riporta la lista in privato: il link smette di funzionare, la lista resta com'è.
    func stopSharing() async throws {
        guard let uid, let id = shareId else { return }
        let l = WGroceryList(try await db.collection("sharedLists").document(id).getDocument().data() ?? [:])
        let me = db.collection("users").document(uid)
        try await me.collection("lists").document("current").setData(["items": l.items.map(\.dict), "recipeIds": l.recipeIds, "updatedAt": FieldValue.serverTimestamp()])
        try await me.collection("lists").document("share").delete()
        try await db.collection("sharedLists").document(id).delete()
    }

    static func shareURL(_ id: String) -> URL { URL(string: "https://hellocherry.app/l/\(id)")! }

    // MARK: Spese passate

    func saveTrip(items: [WGroceryItem], recipeIds: [String]) async throws {
        guard let uid, !isMock else { return }
        try await db.collection("users").document(uid).collection("trips").addDocument(data: [
            "at": Date().timeIntervalSince1970 * 1000, "items": items.map(\.dict), "recipeIds": recipeIds,
        ])
    }

    func deleteTrip(_ id: String) async throws {
        guard let uid else { return }
        try await db.collection("users").document(uid).collection("trips").document(id).delete()
    }

    // MARK: Lingua e misure

    func setRecipePrefs(language: String? = nil, units: String? = nil) async throws {
        guard let uid else { return }
        let cur = prefs
        try await db.collection("users").document(uid).setData(["recipePrefs": ["language": language ?? cur.language, "units": units ?? cur.units]], merge: true)
    }

    // MARK: Categorie

    @discardableResult
    func saveCategory(id: String? = nil, name: String, emoji: String) async throws -> String {
        guard let uid else { throw URLError(.userAuthenticationRequired) }
        let cid = id ?? "c" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16)
        var patch: [String: Any] = ["name": String(name.trimmingCharacters(in: .whitespaces).prefix(40)), "emoji": emoji, "updatedAt": FieldValue.serverTimestamp()]
        if id == nil { patch["createdAt"] = Date().timeIntervalSince1970 * 1000; patch["recipeIds"] = [String]() }
        try await db.collection("users").document(uid).collection("collections").document(cid).setData(patch, merge: true)
        return cid
    }

    func deleteCategory(_ id: String) async throws {
        guard let uid else { return }
        try await db.collection("users").document(uid).collection("collections").document(id).delete()
    }

    func setInCategory(_ categoryId: String, recipeId: String, on: Bool) {
        guard let uid else { return }
        if let i = categories?.firstIndex(where: { $0.id == categoryId }) {
            var ids = categories![i].recipeIds.filter { $0 != recipeId }
            if on { ids.append(recipeId) }
            categories![i].recipeIds = ids
        }
        if isMock { return }
        db.collection("users").document(uid).collection("collections").document(categoryId).updateData([
            "recipeIds": on ? FieldValue.arrayUnion([recipeId]) : FieldValue.arrayRemove([recipeId]),
            "updatedAt": FieldValue.serverTimestamp(),
        ])
    }

    func signOut() {
        try? Auth.auth().signOut()
    }
}

// MARK: - Il server (lib/api.ts)

struct ApiError: LocalizedError {
    var status: Int, code: String, message: String
    var errorDescription: String? { message }
}

enum WebAPI {
    static let base = Secrets.backendURL

    @discardableResult
    static func call(_ path: String, _ body: [String: Any]? = nil, method: String? = nil) async throws -> [String: Any] {
        var req = URLRequest(url: URL(string: "\(base)/v1\(path)")!)
        req.httpMethod = method ?? (body == nil ? "GET" : "POST")
        if let user = Auth.auth().currentUser, let token = try? await user.getIDToken() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let data: Data, res: URLResponse
        do { (data, res) = try await URLSession.shared.data(for: req) } catch {
            throw ApiError(status: 0, code: "network", message: "Can’t reach Cherry. Check your connection.")
        }
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw ApiError(status: status, code: json["error"] as? String ?? "error", message: json["message"] as? String ?? "Something went wrong. Try again.")
        }
        return json
    }

    static func importRecipe(_ url: String) async throws -> (id: String, existing: Bool) {
        let r = try await call("/import", ["url": url])
        return (r["id"] as? String ?? "", r["existing"] as? Bool ?? false)
    }
    static func refreshCover(_ id: String) async throws -> String? { try await call("/recipes/\(id)/cover", [:])["imageUrl"] as? String }
    static func regenerateFrames(_ id: String) async throws { try await call("/recipes/\(id)/frames", [:]) }
    static func resolveEmbed(_ id: String) async throws -> WEmbed? { WEmbed(try await call("/recipes/\(id)/embed", [:])["embed"] as? [String: Any]) }
    static func embedFor(_ url: String) async throws -> WEmbed? { WEmbed(try await call("/embed", ["url": url])["embed"] as? [String: Any]) }
    static func openPortal() async throws -> URL? { (try await call("/portal", [:])["url"] as? String).flatMap(URL.init) }
    static func deleteAccount() async throws { try await call("/account/delete", [:]) }

    /// Il file del video di un reel Instagram: prima la funzione del sito, poi il backend.
    static func instagramVideo(_ shortcode: String, recipeId: String?, fresh: Bool = false) async -> URL? {
        if let u = URL(string: "https://hellocherry.app/api/ig/\(shortcode)\(fresh ? "?fresh=1" : "")"),
           let (data, res) = try? await URLSession.shared.data(from: u), (res as? HTTPURLResponse)?.statusCode == 200,
           let s = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["url"] as? String {
            return URL(string: s)
        }
        guard let recipeId, Auth.auth().currentUser != nil else { return nil }
        guard let r = try? await call("/recipes/\(recipeId)/video\(fresh ? "?fresh=1" : "")"), let s = r["url"] as? String else { return nil }
        return URL(string: s)
    }
}

// MARK: - Foto e video su Storage (lib/upload.ts)



enum Upload {
    /// Foto ridotta a 1600 px in JPEG, in users/{uid}/photos: il link ha il token, si vede ovunque.
    static func photo(_ image: UIImage, uid: String) async throws -> String {
        let max: CGFloat = 1600
        let scale = min(1, max / Swift.max(image.size.width, image.size.height))
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let fmt = UIGraphicsImageRendererFormat(); fmt.scale = 1; fmt.opaque = true
        let small = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        guard let data = small.jpegData(compressionQuality: 0.85) else { throw ApiError(status: 0, code: "photo", message: "Could not read that photo.") }
        let ref = Storage.storage().reference(withPath: "users/\(uid)/photos/\(UUID().uuidString.lowercased()).jpg")
        let meta = StorageMetadata(); meta.contentType = "image/jpeg"; meta.cacheControl = "public, max-age=31536000"
        _ = try await ref.putDataAsync(data, metadata: meta)
        let url = try await ref.downloadURL()
        ImageCache.store(small, for: url)
        return url.absoluteString
    }

    static let maxVideoMB = 300

    static func video(_ file: URL, uid: String, progress: @escaping (Double) -> Void) async throws -> String {
        let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int) ?? 0
        if size > maxVideoMB * 1024 * 1024 { throw ApiError(status: 0, code: "big", message: "Videos can be up to \(maxVideoMB) MB.") }
        let ext = String(file.pathExtension.lowercased().prefix(5)).isEmpty ? "mp4" : String(file.pathExtension.lowercased().prefix(5))
        let ref = Storage.storage().reference(withPath: "users/\(uid)/videos/\(UUID().uuidString.lowercased()).\(ext)")
        let meta = StorageMetadata(); meta.contentType = ext == "mov" ? "video/quicktime" : "video/mp4"
        return try await withCheckedThrowingContinuation { cont in
            let task = ref.putFile(from: file, metadata: meta) { _, err in
                if let err { cont.resume(throwing: err); return }
                ref.downloadURL { url, e in
                    if let url { cont.resume(returning: url.absoluteString) } else { cont.resume(throwing: e ?? URLError(.badServerResponse)) }
                }
            }
            task.observe(.progress) { snap in progress(snap.progress?.fractionCompleted ?? 0) }
        }
    }
}

// Il gesto "indietro" dal bordo resta anche senza la barra di navigazione di sistema.
extension UINavigationController: @retroactive UIGestureRecognizerDelegate {
    override open func viewDidLoad() {
        super.viewDidLoad()
        interactivePopGestureRecognizer?.delegate = self
    }
    public func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        viewControllers.count > 1 && !WebRouter.blockBack
    }
}
