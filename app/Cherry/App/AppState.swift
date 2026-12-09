import SwiftUI
import Combine
import FirebaseFirestore
import AppTrackingTransparency

// Stato centrale dell'app: fase (onboarding → paywall → login → main),
// utente, profilo, deep link in sospeso. È qui che si corregge il
// difetto GutSense: i deep link vengono accettati in QUALSIASI fase
// e riscattati quando l'app è pronta.
@MainActor
final class AppState: ObservableObject {
    enum Phase {
        case launching
        case onboarding
        case paywall
        case signIn
        case main
    }

    @Published var phase: Phase = .launching
    /// Barra di stato chiara sulle schermate scure dell'onboarding (problema, differenza, promessa).
    @Published var darkChrome = false

    let auth = AuthService()
    let subscriptions = SubscriptionStore()
    lazy var jobs = JobClient(auth: auth)

    private var cancellables = Set<AnyCancellable>()
    private let defaults = UserDefaults.standard

    var uid: String { auth.uid ?? AuthService.demoUID }
    /// L'accesso dipende da StoreKit, non da un flag locale che
    /// sopravviverebbe a una disdetta.
    var hasAccess: Bool {
        if subscriptions.isSubscribed { return true }
        // Un abbonamento vale ovunque: chi paga sul sito (Stripe) entra anche qui.
        if WebStore.shared.webEntitled { return true }
        // Holdout Superwall: gruppo di controllo che per definizione
        // non vede il paywall, quindi non può nemmeno restare fuori.
        return defaults.bool(forKey: "paywall.bypassed")
    }

    // MARK: - Avvio

    func start() async {
        await auth.start()
        WebStore.shared.start()
        await auth.persistShareExtensionToken()
        await subscriptions.start()
        observeSubscription()
        // Chi ha pagato sul sito: il suo abbonamento arriva col documento utente. Si aspetta (al massimo
        // qualche secondo) prima di decidere, altrimenti gli comparirebbe il paywall a ogni apertura.
        if defaults.bool(forKey: "phase.onboardingDone") {
            for _ in 0..<40 where !WebStore.shared.docReady { try? await Task.sleep(for: .milliseconds(100)) }
        }
        advanceToCurrentPhase()
        redeemSharedURLFromAppGroup()
    }

    #if DEBUG
    private static var debugStartUsed = false
    #endif

    private func advanceToCurrentPhase() {
        #if DEBUG
        // Per le foto nel simulatore, solo al primo avvio della fase (poi il flusso va avanti normale):
        // CHERRY_PHASE=signIn apre la pagina dopo il pagamento, CHERRY_V4_STEP l'onboarding a un passo.
        if !Self.debugStartUsed {
            Self.debugStartUsed = true
            if ProcessInfo.processInfo.environment["CHERRY_PHASE"] == "signIn" { phase = .signIn; return }
            if ProcessInfo.processInfo.environment["CHERRY_V4_STEP"] != nil { phase = .onboarding; return }
        }
        if Mock.on { phase = .main; return }
        #endif
        if !defaults.bool(forKey: "phase.onboardingDone") {
            phase = .onboarding
        } else if !hasAccess {
            phase = .paywall
        } else if !defaults.bool(forKey: "phase.signedIn") && !auth.isAppleLinked {
            phase = .signIn
        } else {
            phase = .main
        }
    }

    /// Scadenze e rimborsi arrivano da Apple anche ad app aperta:
    /// chi perde l'abbonamento torna al paywall senza riavviare.
    private func observeSubscription() {
        // Le viste osservano AppState: senza questo inoltro non si
        // accorgerebbero dei cambiamenti dello store annidato.
        subscriptions.objectWillChange
            .sink { [weak self] in self?.objectWillChange.send() }
            .store(in: &cancellables)

        // L'abbonamento del sito arriva col documento dell'utente: chi è fermo al paywall entra;
        // chi è dentro e lo perde (scaduto, disdetto, rimborsato) torna al paywall, se non ha anche Apple.
        WebStore.shared.objectWillChange
            .receive(on: RunLoop.main)
            .sink { [weak self] in
                guard let self else { return }
                let web = WebStore.shared
                if self.phase == .paywall, web.webEntitled {
                    withAnimation(.easeInOut) { self.advanceToCurrentPhase() }
                } else if self.phase == .main, web.uid != nil, web.docReady, !self.hasAccess {
                    withAnimation(.easeInOut) { self.advanceToCurrentPhase() }
                }
            }
            .store(in: &cancellables)

        subscriptions.$isSubscribed
            .dropFirst()
            .removeDuplicates()
            .sink { [weak self] subscribed in
                SuperwallActions.shared.syncSubscriptionStatus(isSubscribed: subscribed)
                guard let self, self.phase != .onboarding, self.phase != .launching else { return }
                withAnimation(.easeInOut) { self.advanceToCurrentPhase() }
            }
            .store(in: &cancellables)
    }

    // MARK: - Funnel di onboarding

    // MARK: - Aperture dell'app

    /// Un ping per apertura dell'app.
    ///
    /// È l'unica traccia che lascia chi non paga. Col paywall duro quella
    /// persona non genera nient'altro — non una ricetta, non una lista,
    /// non un job — quindi in dashboard risultava entrata una volta e mai
    /// più tornata, anche se l'app l'ha riaperta dieci volte. Senza questo
    /// contatore non si può sapere quante volte torna prima di decidere,
    /// né a quale ritorno compra chi compra.
    ///
    /// Due aperture a meno di cinque minuti sono la stessa visita: uscire
    /// per leggere un messaggio e rientrare non è tornare.
    func trackAppOpen() {
        // Senza uid vero il ping fallirebbe in silenzio: non si segna la
        // data, così il prossimo tentativo — a login pronto — conta.
        guard auth.uid != nil else { return }
        let now = Date()
        let key = "session.lastOpenAt"
        if let last = defaults.object(forKey: key) as? Date, now.timeIntervalSince(last) < 300 { return }
        defaults.set(now, forKey: key)
        jobs.ping("app.open")
    }

    // MARK: - Transizioni di fase

    #if DEBUG
    /// Settings › Developer › Replay onboarding: rivedere l'onboarding senza reinstallare l'app.
    /// Alla fine `completeOnboarding` riporta dove si era (chi ha l'abbonamento torna al ricettario).
    func replayOnboarding() {
        defaults.set(false, forKey: "phase.onboardingDone")
        withAnimation(.easeInOut) { phase = .onboarding }
    }
    #endif

    /// `answers`: le risposte dell'onboarding v4 (goal, level, uses_on, pick) per l'evento di AppsFlyer.
    func completeOnboarding(answers: [String: Any] = [:]) {
        defaults.set(true, forKey: "phase.onboardingDone")
        Analytics.log("onboarding_complete", answers)
        jobs.ping("onboarding.complete")
        withAnimation(.easeInOut) { advanceToCurrentPhase() }
    }

    /// Chiamata quando Superwall conferma l'acquisto: si ricontrolla
    /// comunque con Apple prima di dare accesso.
    func completePurchase() {
        Task {
            await subscriptions.refresh()
            withAnimation(.easeInOut) {
                phase = hasAccess ? .signIn : .paywall
            }
        }
    }

    /// L'utente è nel gruppo di controllo di un test Superwall: nessun
    /// paywall da mostrare, quindi si prosegue.
    func grantPaywallBypass() {
        defaults.set(true, forKey: "paywall.bypassed")
        withAnimation(.easeInOut) { advanceToCurrentPhase() }
    }

    /// Utente di ritorno dal Welcome (§9): login + restore, saltando
    /// onboarding e paywall.
    ///
    /// L'uid è appena cambiato: tutto ciò che pendeva dall'account
    /// anonimo (profilo, listener, spazi, inbox) va rimontato PRIMA di
    /// decidere dove atterrare, altrimenti la home si apre sui dati di
    /// nessuno. Torna false se su questo Apple ID non risulta alcun
    /// abbonamento: chi chiama deve poterlo dire, invece di lasciare
    /// che il paywall ricompaia senza spiegazioni.
    @discardableResult
    func completeReturningUser() async -> Bool {
        defaults.set(true, forKey: "phase.onboardingDone")
        defaults.set(true, forKey: "phase.signedIn")

        Analytics.identify(uid) // l'uid è cambiato: era anonimo, ora è il suo
        await auth.persistShareExtensionToken()

        await subscriptions.restore()
        withAnimation(.easeInOut) { advanceToCurrentPhase() }
        redeemSharedURLFromAppGroup()
        return hasAccess
    }

    func completeSignIn() {
        defaults.set(true, forKey: "phase.signedIn")
        Analytics.identify(uid)
        Analytics.logRegistration()
        withAnimation(.easeInOut) { phase = .main }
        redeemSharedURLFromAppGroup()
    }

    /// La risposta al prompt ATT, come l'ha data iOS: authorized,
    /// denied, restricted (o notDetermined se il prompt non è uscito).
    /// Non cambia niente per l'utente: serve a leggere in dashboard
    /// quanti dicono sì e se il confine trust → hello ha iniziato a
    /// perdere gente da quando lo chiediamo.
    func saveTrackingChoice(_ status: ATTrackingManager.AuthorizationStatus) {
        let label: String
        switch status {
        case .authorized: label = "authorized"
        case .denied: label = "denied"
        case .restricted: label = "restricted"
        case .notDetermined: label = "notDetermined"
        @unknown default: label = "unknown"
        }
        FirestoreService.setUserFields(uid, [
            "tracking": label,
            "trackingAskedAt": FieldValue.serverTimestamp(),
        ])
    }

    // MARK: - Cancellazione account

    /// Cancellazione dell'account (Apple 5.1.1(v)). Il backend cancella
    /// spazi, file e documento; qui si smontano listener e stato locale
    /// e si riparte dall'onboarding con un utente anonimo nuovo.
    func deleteAccount() async throws {
        try await jobs.call("/account/delete", body: [:])
        await finishAccountDeletion()
    }

    /// Dopo la cancellazione sul server (vecchia rotta o quella del sito): si riparte da zero.
    func finishAccountDeletion() async {


        for key in [
            "phase.onboardingDone",
            "phase.signedIn",
            "paywall.bypassed",
            "tour.home.done",
        ] {
            defaults.removeObject(forKey: key)
        }

        if let group = UserDefaults(suiteName: AppConfig.appGroupID) {
            group.removeObject(forKey: AppConfig.sharedInboxDefaultsKey)
            group.removeObject(forKey: AppConfig.sharedURLDefaultsKey)
            group.removeObject(forKey: AppConfig.sharedAuthTokenKey)
        }

        await auth.resetAfterDeletion()
        Analytics.identify(uid)
        withAnimation(.easeInOut) { phase = .onboarding }
    }

    // MARK: - Link da fuori (menu Condividi)

    /// La share extension mette il link nell'App Group e apre `cherry://import`.
    /// Il deep link si accetta in qualunque fase; si apre appena l'app è pronta.
    func handleDeepLink(_ url: URL) {
        guard url.scheme == AppConfig.urlScheme, url.host == "import" || url.host == "swap" else { return }
        if url.host == "swap", let shared = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "url" })?.value, !shared.isEmpty {
            UserDefaults(suiteName: AppConfig.appGroupID)?.set([shared], forKey: AppConfig.sharedInboxDefaultsKey)
        }
        redeemSharedURLFromAppGroup()
    }

    /// L'ultimo link condiviso si apre in "Add a recipe", che lo importa da solo
    /// (la share extension l'ha già avviato: il server restituisce la stessa ricetta).
    func redeemSharedURLFromAppGroup() {
        guard phase == .main, let group = UserDefaults(suiteName: AppConfig.appGroupID) else { return }
        var inbox = group.stringArray(forKey: AppConfig.sharedInboxDefaultsKey) ?? []
        if let legacy = group.string(forKey: AppConfig.sharedURLDefaultsKey), !legacy.isEmpty {
            inbox.append(legacy)
            group.removeObject(forKey: AppConfig.sharedURLDefaultsKey)
        }
        guard let latest = inbox.last else { return }
        group.removeObject(forKey: AppConfig.sharedInboxDefaultsKey)
        let router = WebRouter.shared
        router.pendingLink = latest
        router.home()
        router.adding = true
    }
}
