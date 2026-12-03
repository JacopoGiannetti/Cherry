import SwiftUI

// La struttura della web app (web/src/app/main.tsx): due posti (Cookbook, Groceries) e un'azione (+),
// la barra fluttuante in basso che resta ferma mentre cambiano le pagine, le pagine che si aprono
// sopra (ricetta, cook mode, editor, impostazioni).

enum WebRoute: Hashable {
    case recipe(String)
    case cook(String)
    case editor(String?)
    case settings
}

enum WebTab: Hashable { case cookbook, groceries }

@MainActor
final class WebRouter: ObservableObject {
    static let shared = WebRouter()
    @Published var tab: WebTab = .cookbook
    @Published var path: [WebRoute] = []
    @Published var adding = false
    /// Un link arrivato da fuori (menu Condividi, incolla) da aprire nel pannello "Add a recipe".
    @Published var pendingLink: String?
    @Published var toast: ToastMsg?
    /// Il cook mode spegne il gesto indietro dal bordo (si scorre tra le foto).
    nonisolated(unsafe) static var blockBack = false

    func go(_ r: WebRoute) { path.append(r) }
    func back() { if !path.isEmpty { path.removeLast() } }
    func home(_ tab: WebTab? = nil) {
        path = []
        if let tab { self.tab = tab }
    }
}

struct ToastMsg: Equatable, Identifiable {
    let id = UUID()
    var text: String
    var icon: String?
}

/// `toast(text, icon)` del web.
@MainActor func toast(_ text: String, _ icon: String? = nil) {
    withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) { WebRouter.shared.toast = ToastMsg(text: text, icon: icon) }
}

struct WebShell: View {
    @StateObject private var store = WebStore.shared
    @StateObject private var router = WebRouter.shared
    @Namespace private var zoom

    var body: some View {
        Group {
            // Senza un account vero (uscito, o mai entrato) non c'è niente da mostrare: si entra.
            if store.docReady && store.uid == nil {
                WebSignIn()
            } else {
                app
            }
        }
        .environmentObject(store)
        .environmentObject(router)
        .onAppear {
            store.start()
            #if DEBUG
            // Per le foto nel simulatore, come gli indirizzi del sito: CHERRY_ROUTE=list | settings | r:<id> | cook:<id>
            if let r = ProcessInfo.processInfo.environment["CHERRY_ROUTE"] {
                if r == "list" { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { router.tab = .groceries } }
                else if r == "settings" { router.go(.settings) }
                else if r.hasPrefix("r:") { router.go(.recipe(String(r.dropFirst(2)))) }
                else if r.hasPrefix("cook:") { router.go(.cook(String(r.dropFirst(5)))) }
                else if r == "add" { router.adding = true }
            }
            #endif
        }
    }

    private var app: some View {
        NavigationStack(path: $router.path) {
            Group {
                switch router.tab {
                case .cookbook: LibraryScreen(zoom: zoom)
                case .groceries: ListScreen()
                }
            }
            .transition(.opacity)
            .animation(.easeOut(duration: 0.18), value: router.tab)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: WebRoute.self) { route in
                Group {
                    switch route {
                    case .recipe(let id): RecipeScreen(id: id).navigationTransition(.zoom(sourceID: id, in: zoom))
                    case .cook(let id): CookScreen(id: id)
                    case .editor(let id): RecipeEditor(id: id)
                    case .settings: SettingsScreen()
                    }
                }
                .toolbar(.hidden, for: .navigationBar)
            }
        }
        .overlay(alignment: .bottom) {
            if showTabs {
                TabBar().transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .overlay(alignment: .bottom) { ToastHost() }
        .animation(W.quick, value: showTabs)
        .sheet(isPresented: $router.adding) {
            AddRecipe(initialLink: router.pendingLink) { router.adding = false; router.pendingLink = nil }
                .autoSheet()
        }
        .tint(W.cherry)
    }

    private var showTabs: Bool { router.path.isEmpty || router.path.last == .settings }
}

// MARK: - Barra in basso (TabBar.tsx)

struct TabBar: View {
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter
    @Namespace private var pill

    var body: some View {
        let left = store.list?.items.filter { !$0.checked }.count ?? 0
        HStack(spacing: 2) {
            tab(.cookbook, "book", "Cookbook", 0)
            Button {
                Haptic.tap()
                router.adding = true
            } label: {
                Icon("plus", size: 24, stroke: 2.6)
                    .foregroundStyle(W.white)
                    .frame(width: 52, height: 52)
                    .background(Circle().fill(W.cherry))
                    .shadow(color: W.cherry.opacity(0.35), radius: 8, y: 6)
            }
            .buttonStyle(Press(scale: 0.9))
            .frame(width: 60)
            .accessibilityLabel("Add a recipe")
            tab(.groceries, "cart", "Groceries", left)
        }
        .padding(6)
        .frame(width: min(290, UIScreen.main.bounds.width - 48), height: 64)
        .background {
            Capsule().fill(.ultraThinMaterial)
                .overlay(Capsule().fill(Color.white.opacity(0.78)))
                .overlay(Capsule().strokeBorder(W.hair, lineWidth: 1))
                .shadow(color: W.ink.opacity(0.12), radius: 16, y: 12)
        }
        .padding(.bottom, 12)
    }

    private func tab(_ t: WebTab, _ icon: String, _ label: String, _ badge: Int) -> some View {
        let active = router.tab == t && (router.path.isEmpty)
        return Button {
            if router.tab != t || !router.path.isEmpty { Haptic.soft() }
            withAnimation(W.pill) { router.home(t) }
        } label: {
            VStack(spacing: 2) {
                Icon(icon, size: 21, stroke: active ? 2.4 : 2)
                    .overlay(alignment: .topLeading) {
                        if badge > 0 {
                            Text("\(badge)")
                                .font(W.body(10, weight: 700))
                                .foregroundStyle(W.white)
                                .padding(.horizontal, 4)
                                .frame(minWidth: 17, minHeight: 17)
                                .background(Capsule().fill(W.cherry))
                                .overlay(Capsule().strokeBorder(W.surface, lineWidth: 2).padding(-2))
                                .offset(x: 13, y: -5)
                        }
                    }
                Text(label).font(W.body(11, weight: 600))
            }
            .foregroundStyle(active ? W.ink : W.faint)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background {
                if active { Capsule().fill(W.ink.opacity(0.06)).matchedGeometryEffect(id: "pill", in: pill) }
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .frame(height: 52)
        .accessibilityAddTraits(active ? .isSelected : [])
    }
}

// MARK: - Avvisi (Toast.tsx)

struct ToastHost: View {
    @EnvironmentObject private var router: WebRouter
    var body: some View {
        ZStack {
            if let t = router.toast {
                HStack(spacing: 10) {
                    if let icon = t.icon { Icon(icon, size: 18, stroke: 2.6) }
                    Text(t.text).font(W.body(14.5, weight: 600)).multilineTextAlignment(.leading)
                }
                .foregroundStyle(W.white)
                .padding(.horizontal, 18).padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(W.ink))
                .shadow(color: W.ink.opacity(0.14), radius: 25, y: 24)
                .padding(.horizontal, 16)
                .id(t.id)
                .transition(.move(edge: .bottom).combined(with: .opacity).combined(with: .scale(scale: 0.9)))
                .task(id: t.id) {
                    try? await Task.sleep(for: .seconds(2.4))
                    if router.toast?.id == t.id { withAnimation(.easeOut(duration: 0.2)) { router.toast = nil } }
                }
            }
        }
        .padding(.bottom, 92)
        .allowsHitTesting(false)
    }
}

// MARK: - Pannello che sale dal basso (Sheet.tsx)

private struct SheetHeight: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

private struct AutoSheet: ViewModifier {
    @State private var height: CGFloat = 400
    func body(content: Content) -> some View {
        ScrollView {
            content
                .padding(.horizontal, W.pad)
                .padding(.top, 22)
                .padding(.bottom, 24)
                .background(GeometryReader { g in Color.clear.preference(key: SheetHeight.self, value: g.size.height) })
        }
        .scrollBounceBehavior(.basedOnSize)
        .onPreferenceChange(SheetHeight.self) { h in if h > 0 { height = h } }
        .presentationDetents([.height(min(height, UIScreen.main.bounds.height * 0.88))])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
        .presentationBackground(W.bg)
    }
}

extension View {
    /// Un foglio alto quanto il suo contenuto, come i pannelli del sito.
    func autoSheet() -> some View { modifier(AutoSheet()) }
}

// MARK: - Foto con cache (lib/img.ts)

/// Le foto già viste compaiono subito (memoria/disco); le nuove entrano con una dissolvenza.
struct Photo: View {
    let url: String?
    var contentMode: ContentMode = .fill
    @State private var image: UIImage?
    @State private var shown = false

    init(url: String?, contentMode: ContentMode = .fill) {
        self.url = url
        self.contentMode = contentMode
        let hit = url.flatMap(URL.init(string:)).flatMap(ImageCache.memoryImage)
        _image = State(initialValue: hit)
        _shown = State(initialValue: hit != nil)
    }

    var body: some View {
        if contentMode == .fit, let image {
            // Intera (galleria): grande quanto la foto, così gli angoli tondi stanno sulla foto.
            Image(uiImage: image).resizable().aspectRatio(contentMode: .fit).opacity(shown ? 1 : 0)
        } else {
            fill
        }
    }

    private var fill: some View {
        // La foto prende la misura che le si dà e si ritaglia dentro: non allarga mai chi la contiene.
        Color.clear
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().aspectRatio(contentMode: contentMode)
                        .opacity(shown ? 1 : 0)
                }
            }
            .clipped()
            // .clipped() taglia solo il disegno: senza questo la foto (verticale, più alta del riquadro)
            // riceveva i tocchi anche fuori, per esempio sopra i chip delle categorie del ricettario.
            .contentShape(Rectangle())
            .task(id: url) { await load() }
    }

    private func load() async {
        guard let s = url, let u = URL(string: s) else { image = nil; return }
        if let hit = ImageCache.memoryImage(u) { image = hit; shown = true; return }
        image = nil; shown = false
        if let img = await ImageCache.load(u) {
            image = img
            withAnimation(.easeOut(duration: 0.25)) { shown = true }
        }
    }
}
