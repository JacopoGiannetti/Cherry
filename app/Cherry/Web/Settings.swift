import SwiftUI
import StoreKit

// L'account (web/src/app/screens/Settings.tsx). Su iPhone in più: gestire l'abbonamento
// dell'App Store e ripristinare gli acquisti.

struct SettingsScreen: View {
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter
    @EnvironmentObject private var appState: AppState
    @State private var sheet: Panel?
    @State private var busy = false
    @State private var restoring = false
    @State private var manageApple = false
    @State private var setup = false

    enum Panel: String, Identifiable { case lang, delete; var id: String { rawValue } }

    private var stripe: [String: Any]? { store.stripe }
    private var stripeStatus: String? { stripe?["status"] as? String }
    private var fromApple: Bool {
        stripeStatus == nil && ((store.doc?["subscription"] as? [String: Any])?["status"] as? String == "active" || appState.subscriptions.isSubscribed)
    }
    /// Chi ha pagato da ospite e non ha ancora scelto la password: qui la può salvare.
    private var guest: Bool { store.user?.isAnonymous ?? false }
    private var life: Bool { (store.doc?["lifetime"] as? [String: Any])?["active"] as? Bool == true }
    private var plan: String {
        if life { return "Lifetime" }
        return switch stripe?["interval"] as? String { case "week": "Weekly"; case "month": "Monthly"; case "year": "Yearly"; default: "Member" }
    }
    private var status: String {
        if life { return "Paid once, yours forever" }
        if fromApple { return "Billed through the App Store" }
        var date: String?
        if let ms = (stripe?["currentPeriodEnd"] as? NSNumber)?.doubleValue {
            let f = DateFormatter(); f.locale = Locale(identifier: "en_US"); f.dateFormat = "MMMM d, yyyy"
            date = f.string(from: Date(timeIntervalSince1970: ms / 1000))
        }
        if stripe?["cancelAtPeriodEnd"] as? Bool == true { return "Ends \(date ?? "")" }
        // Gli annuali del sito con la prima settimana pagata ($0.99 o $2.99): non è una prova gratis.
        if stripeStatus == "trialing", (stripe?["plan"] as? String ?? "").range(of: #"^year(60|40|49d|49t|60t)$"#, options: .regularExpression) != nil { return "First week · yearly from \(date ?? "")" }
        if stripeStatus == "trialing" { return "Free trial · renews \(date ?? "")" }
        return date.map { "Renews \($0)" } ?? "Active"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Button { router.back() } label: { Icon("back") }.buttonStyle(BarBtn()).accessibilityLabel("Back")
                    Text("Account").font(W.body(18, weight: 700)).foregroundStyle(W.ink).frame(maxWidth: .infinity)
                    Color.clear.frame(width: 40)
                }
                .frame(height: 60).padding(.bottom, 6)

                HStack(spacing: 14) {
                    Avatar(size: 56)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(store.user?.displayName?.isEmpty == false ? store.user!.displayName! : "Your account").font(W.body(18, weight: 700)).foregroundStyle(W.ink)
                        if guest { Text("Login not saved yet").font(W.body(14)).foregroundStyle(W.mute) }
                        else if let e = store.user?.email { Text(e).font(W.body(14)).foregroundStyle(W.mute) }
                    }
                }
                .padding(.top, 14).padding(.bottom, 26)

                if guest {
                    Text("Save your login").eyebrow().padding(.horizontal, 4).padding(.bottom, 8)
                    Text("So you can open Cherry on any device\((stripe?["email"] as? String).map { " with \($0)" } ?? "").")
                        .font(W.body(15)).foregroundStyle(W.mute).padding(.horizontal, 4).padding(.bottom, 12)
                    SaveLoginForm(initialEmail: stripe?["email"] as? String ?? "") { toast("Login saved", "check") }
                        .padding(.bottom, 24)
                }

                group("Membership") {
                    row { Text("Cherry \(plan)"); Spacer(); Text(status).font(W.body(14)).foregroundStyle(W.mute) }
                    // Solo l'abbonamento dell'App Store si gestisce da qui. Il portale di Stripe (chi ha pagato
                    // sul sito) sarebbe un link a pagamenti fuori dall'App Store (guideline 3.1.1): su iOS no.
                    if fromApple {
                        button("Manage subscription") { manageApple = true }
                    }
                    button(restoring ? "Restoring…" : "Restore purchases", busy: restoring) {
                        restoring = true
                        Task { await appState.subscriptions.restore(); restoring = false; toast("Purchases restored", "check") }
                    }
                }

                group("Recipes") {
                    let p = store.prefs
                    let lang = LANGUAGES.first { $0.0 == p.language } ?? LANGUAGES[0]
                    button("Language", value: "\(lang.2) \(lang.1) · \(p.units == "metric" ? "Metric" : "US")") { sheet = .lang }
                }

                group("App") {
                    button("Set up Cherry on your phone") { setup = true }
                    link("Help & feedback", URL(string: "mailto:\(AppConfig.Legal.supportEmail)")!, external: false)
                    link("Privacy Policy", URL(string: "https://hellocherry.app/privacy")!)
                    link("Terms of Service", URL(string: "https://hellocherry.app/terms")!)
                }

                #if DEBUG
                // Solo nelle build di sviluppo (da Xcode): mai nella versione dell'App Store.
                group("Developer") {
                    button("Replay onboarding") { appState.replayOnboarding() }
                }
                #endif

                group(nil) {
                    if !guest {
                        button("Sign out", arrow: false) {
                            store.signOut()
                            router.home(.cookbook)
                        }
                    }
                    button("Delete account", arrow: false, danger: true) { sheet = .delete }
                }
            }
            .padding(.horizontal, W.pad).padding(.top, 6).padding(.bottom, 120)
        }
        .background(W.bg.ignoresSafeArea())
        .manageSubscriptionsSheet(isPresented: $manageApple)
        .fullScreenCover(isPresented: $setup) { SetupGuide { setup = false } }
        .sheet(item: $sheet) { p in panel(p).autoSheet() }
    }


    // MARK: Pezzi (.group, .group__row)

    private func group<C: View>(_ title: String?, @ViewBuilder _ c: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let title { Text(title).eyebrow().padding(.horizontal, 4).padding(.bottom, 8) }
            _VariadicView.Tree(Divided()) { c() }.card()
        }
        .padding(.bottom, 24)
    }

    private func row<C: View>(@ViewBuilder _ c: () -> C) -> some View {
        HStack(spacing: 12) { c() }.font(W.body(16.5)).foregroundStyle(W.ink).padding(.horizontal, 16).frame(minHeight: 54)
    }

    private func button(_ t: String, value: String? = nil, arrow: Bool = true, danger: Bool = false, busy: Bool = false, _ f: @escaping () -> Void) -> some View {
        Button(action: f) {
            row {
                Text(t).foregroundStyle(danger ? W.cherry : W.ink)
                Spacer()
                if let value { Text(value).font(W.body(14)).foregroundStyle(W.mute) }
                if arrow { Icon("next", size: 18).foregroundStyle(W.faint) }
            }
            .contentShape(Rectangle())
            .opacity(busy ? 0.5 : 1)
        }
        .buttonStyle(RowTap())
        .disabled(busy)
    }

    private func link(_ t: String, _ u: URL, external: Bool = true) -> some View {
        Link(destination: u) {
            row { Text(t); Spacer(); Icon(external ? "external" : "next", size: external ? 16 : 18).foregroundStyle(W.faint) }.contentShape(Rectangle())
        }
        .buttonStyle(RowTap())
    }

    @ViewBuilder private func panel(_ p: Panel) -> some View {
        switch p {
        case .lang: LanguagePanel { sheet = nil }
        case .delete:
            VStack(spacing: 8) {
                Text("Delete your account? Your cookbook and grocery list are erased\(stripe?["subscriptionId"] != nil ? " and your membership is cancelled right away" : ""). This can’t be undone.\(fromApple ? " Cancel the App Store subscription in Settings › Apple ID › Subscriptions." : "")")
                    .font(W.body(17)).foregroundStyle(W.ink).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 4).padding(.bottom, 10)
                Button("Delete everything") {
                    busy = true
                    Task {
                        do {
                            // Chi è entrato con Apple: prima si revoca il login Apple (5.1.1(v)), poi via i dati.
                            await AppleRevoker.revokeIfNeeded()
                            try await WebAPI.deleteAccount()
                            sheet = nil
                            router.home(.cookbook)
                            await appState.finishAccountDeletion()
                        } catch { toast(error.localizedDescription, "close") }
                        busy = false
                    }
                }
                .buttonStyle(Btn(kind: .danger, block: true, busy: busy))
                Button("Keep my account") { sheet = nil }.buttonStyle(Btn(kind: .ghost, block: true))
            }
        }
    }
}

private struct RowTap: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(W.ink.opacity(configuration.isPressed ? 0.03 : 0))
    }
}

/// Un filo tra le righe di un gruppo.
private struct Divided: _VariadicView_MultiViewRoot {
    func body(children: _VariadicView.Children) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(children.enumerated()), id: \.element.id) { n, c in
                c.overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.hair).frame(height: 1) } }
            }
        }
    }
}

private struct LanguagePanel: View {
    var onDone: () -> Void
    @EnvironmentObject private var store: WebStore
    @Namespace private var ns

    var body: some View {
        let p = store.prefs
        VStack(alignment: .leading, spacing: 12) {
            SheetTitle("Recipe language")
            SheetLead("Cherry writes your next recipes in this language, translating from the video. Recipes you already saved stay as they are.")
            VStack(spacing: 0) {
                ForEach(Array(LANGUAGES.enumerated()), id: \.offset) { n, l in
                    let on = p.language == l.0
                    Button {
                        Haptic.tap()
                        Task { try? await store.setRecipePrefs(language: l.0, units: l.0 == "en" ? "us" : "metric") }
                    } label: {
                        HStack(spacing: 12) {
                            Text(l.2).font(.system(size: 20))
                            Text(l.1).font(W.body(16.5, weight: on ? 700 : 500)).foregroundStyle(W.ink)
                            Spacer()
                            if on {
                                Icon("check", size: 16, stroke: 2.8).foregroundStyle(W.white).frame(width: 26, height: 26)
                                    .background(Circle().fill(W.ink)).matchedGeometryEffect(id: "tick", in: ns)
                            }
                        }
                        .padding(.horizontal, 16).frame(height: 52).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.hair).frame(height: 1) } }
                }
            }
            .card()
            .animation(W.pill, value: p.language)
            Text("Measurements").eyebrow().padding(.horizontal, 4).padding(.top, 10)
            HStack(spacing: 0) {
                ForEach(["metric", "us"], id: \.self) { u in
                    Button { Task { try? await store.setRecipePrefs(units: u) } } label: {
                        Text(u == "metric" ? "Metric · g, ml" : "US · cups, oz").font(W.body(14.5, weight: 600))
                            .foregroundStyle(p.units == u ? W.ink : W.mute)
                            .frame(maxWidth: .infinity).frame(height: 38)
                            .background { if p.units == u { RoundedRectangle(cornerRadius: 10, style: .continuous).fill(W.surface).shadow(color: W.ink.opacity(0.1), radius: 1.5, y: 1).matchedGeometryEffect(id: "units", in: ns) } }
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(4)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(W.ink.opacity(0.055)))
            .animation(W.pill, value: p.units)
            Button("Done", action: onDone).buttonStyle(Btn(kind: .cherry, block: true)).padding(.top, 8)
        }
    }
}
