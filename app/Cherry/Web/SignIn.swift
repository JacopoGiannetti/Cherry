import SwiftUI
import AuthenticationServices
import FirebaseAuth
import FirebaseCore
#if canImport(GoogleSignIn)
import GoogleSignIn
#endif

// L'accesso del sito (web/src/app/screens/SignIn.tsx + EmailAuth.tsx): una scheda sola, al centro
// di una tavola sfocata. Email e password, poi Google e Apple. Con lo stesso account del sito
// si ritrovano ricette, lista e abbonamento.

struct WebSignIn: View {
    /// Chi l'apre decide cosa succede dopo (utente di ritorno dall'onboarding); di default si entra.
    var onSignedIn: (() -> Void)?
    /// Se c'è, in alto a sinistra un pulsante per tornare indietro (aperta dall'onboarding).
    var onBack: (() -> Void)?
    @EnvironmentObject private var appState: AppState
    @State private var email = ""
    @State private var password = ""
    @State private var show = false
    @State private var busy = false
    @State private var error: String?
    @State private var note: String?
    @State private var appeared = false
    @State private var withPassword = false
    @FocusState private var field: Field?

    enum Field { case email, password }

    private var validEmail: Bool { email.trimmingCharacters(in: .whitespaces).range(of: #"^\S+@\S+\.\S+$"#, options: .regularExpression) != nil }

    var body: some View {
        ZStack {
            background
            ScrollView {
                card
                    .padding(.horizontal, 16)
                    .padding(.top, 72)
                    .padding(.bottom, 28)
                    .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            if let onBack {
                VStack {
                    HStack {
                        Button(action: onBack) { Icon("back", size: 20, stroke: 2.4) }
                            .buttonStyle(BarBtn(float: true))
                            .accessibilityLabel("Back")
                        Spacer()
                    }
                    Spacer()
                }
                .padding(.leading, 16).padding(.top, 8)
            }
        }
        .onAppear {
            withAnimation(.spring(response: 0.5, dampingFraction: 0.8)) { appeared = true }
        }
    }

    private var background: some View {
        ZStack {
            Color(w: 0xEFE6D8)
            if let img = UIImage(named: "v-fettuccine.jpg") {
                // Dentro un Color.clear: la foto riempie lo schermo senza allargare chi la contiene.
                Color.clear.overlay(Image(uiImage: img).resizable().scaledToFill()
                    .blur(radius: 46).brightness(0.08).scaleEffect(1.2))
                    .clipped()
            }
            LinearGradient(colors: [Color(w: 0xF9F3EA, alpha: 0.74), Color(w: 0xF6EEE2, alpha: 0.6), Color(w: 0xF3E8D8, alpha: 0.7)], startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [Color(w: 0xFFFAF2, alpha: 0.5), .clear], center: UnitPoint(x: 0.5, y: 0.18), startRadius: 0, endRadius: 420)
        }
        .ignoresSafeArea()
    }

    private var card: some View {
        VStack(spacing: 0) {
            Group {
                if let m = UIImage(named: "mascot.png") { Image(uiImage: m).resizable().scaledToFill() } else { W.white }
            }
            .frame(width: 68, height: 68)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .shadow(color: Color(w: 0x6E5234, alpha: 0.22), radius: 13, y: 12)
            .scaleEffect(appeared ? 1 : 0.5)
            .rotationEffect(.degrees(appeared ? 0 : -18))
            .opacity(appeared ? 1 : 0)
            .animation(.spring(response: 0.45, dampingFraction: 0.55).delay(0.1), value: appeared)

            Text("Sign in to Cherry")
                .font(W.body(23, weight: 650)).tracking(-0.46).foregroundStyle(W.ink)
                .padding(.top, 16).padding(.bottom, 22)

            // Come il sito: di default si entra con l'email data al pagamento e un codice; la password è un'alternativa.
            Group {
                if withPassword {
                    VStack(spacing: 8) {
                        fieldRow(icon: "envelope.fill") {
                            TextField("", text: $email, prompt: Text("Email").foregroundStyle(W.mute))
                                .keyboardType(.emailAddress).textContentType(.username)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                                .focused($field, equals: .email).submitLabel(.next)
                                .onSubmit { field = .password }
                        }
                        fieldRow(icon: "lock.fill") {
                            Group {
                                if show { TextField("", text: $password, prompt: Text("Password").foregroundStyle(W.mute)) }
                                else { SecureField("", text: $password, prompt: Text("Password").foregroundStyle(W.mute)) }
                            }
                            .textContentType(.password).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .focused($field, equals: .password).submitLabel(.go)
                            .onSubmit(submit)
                            Button { show.toggle() } label: {
                                Image(systemName: show ? "eye" : "eye.slash").font(.system(size: 17)).foregroundStyle(W.ink.opacity(0.5))
                                    .frame(width: 44, height: 44)
                            }
                            .padding(.trailing, 6)
                            .accessibilityLabel(show ? "Hide password" : "Show password")
                        }
                        HStack {
                            Spacer()
                            Button("Forgot password?", action: forgot)
                                .font(W.body(13.5, weight: 600)).foregroundStyle(W.ink2)
                                .padding(.vertical, 6).padding(.horizontal, 4)
                        }
                        .padding(.horizontal, 6).padding(.vertical, -2)
                        if let error { Text(error).font(W.body(14)).foregroundStyle(W.cherryPress).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10) }
                        if let note { Text(note).font(W.body(14)).foregroundStyle(W.mute).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10) }
                        Button(action: submit) {
                            ZStack { if busy { Spinner(color: W.paper) } else { Text("Sign in") } }
                                .font(W.body(16, weight: 700))
                                .foregroundStyle(W.paper)
                                .frame(maxWidth: .infinity).frame(height: 54)
                                .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(W.ink))
                                .shadow(color: Color(w: 0x3C281C, alpha: 0.26), radius: 11, y: 10)
                        }
                        .buttonStyle(Press(scale: 0.97))
                        .disabled(busy)
                        .padding(.top, 6)
                    }
                    .padding(.horizontal, 8)
                } else {
                    CodeLogin(onSignedIn: done).padding(.horizontal, 8)
                }
            }
            Button(withPassword ? "Sign in with a code instead" : "Sign in with password") {
                error = nil; note = nil; withPassword.toggle()
            }
            .font(W.body(13.5, weight: 600)).foregroundStyle(W.ink2)
            .padding(.top, 10)

            HStack(spacing: 12) {
                Rectangle().fill(W.ink.opacity(0.1)).frame(height: 1)
                Text("or").font(W.body(13)).foregroundStyle(W.mute)
                Rectangle().fill(W.ink.opacity(0.1)).frame(height: 1)
            }
            .padding(.horizontal, 16).padding(.top, 18).padding(.bottom, 12)

            VStack(spacing: 8) {
                if Self.googleReady { Button(action: google) {
                    HStack(spacing: 10) {
                        GoogleG().frame(width: 18, height: 18)
                        Text("Continue with Google").font(W.body(15, weight: 600)).foregroundStyle(W.ink)
                    }
                    .frame(maxWidth: .infinity).frame(height: 50)
                    .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(Color.white))
                    .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(W.ink.opacity(0.09), lineWidth: 1))
                }
                .buttonStyle(Press(scale: 0.97)) }

                SignInWithAppleButton(.continue) { request in
                    appState.auth.prepareAppleRequest(request)
                } onCompletion: { result in
                    Task {
                        let outcome = await appState.auth.handleAppleCompletion(result)
                        switch outcome {
                        case .signedIn: done()
                        case .cancelled: break
                        case .failed(let m): error = m
                        }
                    }
                }
                .signInWithAppleButtonStyle(.black)
                .frame(height: 50)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            }
            .padding(.horizontal, 8).padding(.bottom, 8)
        }
        .padding(.top, 30)
        .frame(maxWidth: 384)
        .background {
            RoundedRectangle(cornerRadius: 32, style: .continuous).fill(.ultraThinMaterial)
                .overlay(RoundedRectangle(cornerRadius: 32, style: .continuous).fill(Color.white.opacity(0.82)))
                .overlay(RoundedRectangle(cornerRadius: 32, style: .continuous).strokeBorder(Color.white.opacity(0.7), lineWidth: 1))
                .shadow(color: Color(w: 0x6E5234, alpha: 0.1), radius: 7, y: 6)
                .shadow(color: Color(w: 0x6E5234, alpha: 0.2), radius: 30, y: 26)
        }
        .offset(y: appeared ? 0 : 26)
        .scaleEffect(appeared ? 1 : 0.97)
        .opacity(appeared ? 1 : 0)
    }

    private func fieldRow<C: View>(icon: String, @ViewBuilder content: () -> C) -> some View {
        let on = (icon == "envelope.fill" && field == .email) || (icon == "lock.fill" && field == .password)
        return HStack(spacing: 0) {
            Image(systemName: icon).font(.system(size: 16)).foregroundStyle(W.ink.opacity(0.5))
                .frame(width: 19).padding(.leading, 18).padding(.trailing, 12)
            content().font(W.body(16)).foregroundStyle(W.ink)
        }
        .frame(height: 54)
        .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(on ? Color.white : W.ink.opacity(0.055)))
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(on ? W.ink : .clear, lineWidth: 1.75))
        .animation(.easeOut(duration: 0.18), value: on)
    }

    // MARK: Azioni

    /// Come signUpWithEmail del sito: l'account nasce sopra l'utente anonimo; se l'email
    /// ha già un account, con la stessa password si entra in quello.
    private func submit() {
        guard !busy else { return }
        note = nil
        guard validEmail else { error = "Enter a valid email."; return }
        guard password.count >= 6 else { error = "Use at least 6 characters for the password."; return }
        busy = true
        error = nil
        let mail = email.trimmingCharacters(in: .whitespaces)
        Task {
            do {
                if let anon = Auth.auth().currentUser, anon.isAnonymous {
                    do {
                        _ = try await anon.link(with: EmailAuthProvider.credential(withEmail: mail, password: password))
                    } catch let e as NSError where e.code == AuthErrorCode.emailAlreadyInUse.rawValue || e.code == AuthErrorCode.credentialAlreadyInUse.rawValue {
                        _ = try await Auth.auth().signIn(withEmail: mail, password: password)
                    }
                } else {
                    _ = try await Auth.auth().signIn(withEmail: mail, password: password)
                }
                done()
            } catch let e as NSError {
                busy = false
                error = Self.message(e)
            }
        }
    }

    static func message(_ e: NSError) -> String {
        switch AuthErrorCode(rawValue: e.code) {
        case .wrongPassword, .invalidCredential, .userNotFound:
            "Wrong email or password. If you signed up with Google or Apple, use those buttons below."
        case .invalidEmail: "Enter a valid email."
        case .weakPassword: "Use at least 6 characters for the password."
        case .tooManyRequests: "Too many attempts. Wait a minute and try again."
        case .networkError: "No connection. Check your internet and try again."
        default: e.domain == "cherry" ? e.localizedDescription : "That did not work. Try again."
        }
    }

    private func forgot() {
        error = nil
        guard validEmail else { error = "Enter your email first, then tap Forgot password."; return }
        let mail = email.trimmingCharacters(in: .whitespaces)
        Auth.auth().sendPasswordReset(withEmail: mail) { _ in }
        note = "If \(mail) has an account, we sent a link to reset the password."
    }

    private func google() {
        error = nil
        Self.googleOnTopOfGuest { result in
            switch result {
            case .success: done()
            case .failure(let e): error = Self.message(e)
            case nil: break
            }
        }
    }

    /// Google si mostra solo se è davvero pronto: la libreria GoogleSignIn nell'app e il CLIENT_ID nel
    /// GoogleService-Info.plist. Altrimenti il pulsante darebbe sempre errore (App Review 2.1).
    static var googleReady: Bool {
        #if canImport(GoogleSignIn)
        return FirebaseApp.app()?.options.clientID?.isEmpty == false
        #else
        return false
        #endif
    }

    /// Google sopra l'utente anonimo (stesso uid, quindi abbonamento e ricette restano); se quel
    /// Google ha già un account, si entra in quello. `nil` = annullato o non disponibile.
    static func googleOnTopOfGuest(_ completion: @escaping @MainActor (Result<Void, NSError>?) -> Void) {
        #if canImport(GoogleSignIn)
        guard let clientID = FirebaseApp.app()?.options.clientID,
              let root = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first?.rootViewController else {
            Task { @MainActor in completion(.failure(NSError(domain: "cherry", code: -1, userInfo: [NSLocalizedDescriptionKey: "Google sign-in isn’t ready yet. Use email or Apple."]))) }
            return
        }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        GIDSignIn.sharedInstance.signIn(withPresenting: root) { result, err in
            guard err == nil, let user = result?.user, let idToken = user.idToken?.tokenString else {
                Task { @MainActor in completion(nil) }
                return
            }
            let cred = GoogleAuthProvider.credential(withIDToken: idToken, accessToken: user.accessToken.tokenString)
            Task { @MainActor in
                do {
                    if let anon = Auth.auth().currentUser, anon.isAnonymous {
                        do { _ = try await anon.link(with: cred) } catch let e as NSError where e.code == AuthErrorCode.credentialAlreadyInUse.rawValue {
                            let updated = (e.userInfo[AuthErrorUserInfoUpdatedCredentialKey] as? AuthCredential) ?? cred
                            _ = try await Auth.auth().signIn(with: updated)
                        }
                    } else {
                        _ = try await Auth.auth().signIn(with: cred)
                    }
                    completion(.success(()))
                } catch let e as NSError { completion(.failure(e)) }
            }
        }
        #else
        Task { @MainActor in completion(.failure(NSError(domain: "cherry", code: -1, userInfo: [NSLocalizedDescriptionKey: "Google sign-in isn’t ready yet. Use email or Apple."]))) }
        #endif
    }

    func done() {
        Haptic.done()
        appState.auth.adoptCurrentUser()
        if let onSignedIn { onSignedIn() } else { appState.completeSignIn() }
    }
}

/// La G di Google a quattro colori.
struct GoogleG: View {
    var body: some View {
        GeometryReader { g in
            let s = g.size.width
            ZStack {
                arc(0, 45, Color(w: 0x4285F4), s)
                arc(45, 135, Color(w: 0x34A853), s)
                arc(135, 210, Color(w: 0xFBBC05), s)
                arc(210, 315, Color(w: 0xEA4335), s)
                Rectangle().fill(Color(w: 0x4285F4)).frame(width: s * 0.42, height: s * 0.18).offset(x: s * 0.2, y: 0)
            }
        }
    }
    private func arc(_ a: Double, _ b: Double, _ c: Color, _ s: CGFloat) -> some View {
        Circle().trim(from: a / 360, to: b / 360)
            .stroke(c, lineWidth: s * 0.18)
            .padding(s * 0.09)
    }
}

/// components/CodeLogin.tsx: l'email data al pagamento, un codice di 6 cifre (POST /v1/auth/code),
/// poi /v1/auth/verify dà il token per entrare; la prima volta si sceglie anche la password.
struct CodeLogin: View {
    var initialEmail = ""
    let onSignedIn: () -> Void
    enum Step { case email, code, password }
    @State private var step: Step = .email
    @State private var email = ""
    @State private var code = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @State private var note: String?

    private var validEmail: Bool { email.trimmingCharacters(in: .whitespaces).range(of: #"^\S+@\S+\.\S+$"#, options: .regularExpression) != nil }

    var body: some View {
        VStack(spacing: 8) {
            if let note { Text(note).font(W.body(14)).foregroundStyle(W.mute).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.bottom, 4) }
            switch step {
            case .email:
                field(icon: "envelope.fill") {
                    TextField("", text: $email, prompt: Text("Email you used to pay").foregroundStyle(W.mute))
                        .keyboardType(.emailAddress).textContentType(.username)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .submitLabel(.send).onSubmit(send)
                }
            case .code:
                field(icon: "number") {
                    TextField("", text: $code, prompt: Text("6-digit code").foregroundStyle(W.mute))
                        .keyboardType(.numberPad).textContentType(.oneTimeCode)
                        .onChange(of: code) { _, v in code = String(v.filter(\.isNumber).prefix(6)) }
                }
            case .password:
                field(icon: "lock.fill") {
                    SecureField("", text: $password, prompt: Text("New password").foregroundStyle(W.mute))
                        .textContentType(.newPassword).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .submitLabel(.go).onSubmit { enter(password: password) }
                }
            }
            if let error { Text(error).font(W.body(14)).foregroundStyle(W.cherryPress).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10) }
            Button {
                switch step {
                case .email: send()
                case .code: enter()
                case .password: enter(password: password)
                }
            } label: {
                ZStack { if busy { Spinner(color: W.paper) } else { Text(step == .email ? "Email me a code" : step == .code ? "Continue" : "Save and sign in") } }
                    .font(W.body(16, weight: 700)).foregroundStyle(W.paper)
                    .frame(maxWidth: .infinity).frame(height: 54)
                    .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(W.ink))
                    .shadow(color: Color(w: 0x3C281C, alpha: 0.26), radius: 11, y: 10)
            }
            .buttonStyle(Press(scale: 0.97))
            .disabled(busy || (step == .code && code.count != 6))
            .padding(.top, 6)
            if step == .code {
                Button("Send a new code") { code = ""; send() }.font(W.body(13.5, weight: 600)).foregroundStyle(W.ink2).padding(.top, 4)
            }
            if step == .password {
                Button("Skip, sign in with codes") { if !busy { enter(skip: true) } }.font(W.body(13.5, weight: 600)).foregroundStyle(W.ink2).padding(.top, 4)
            }
        }
        .onAppear { if email.isEmpty { email = initialEmail } }
    }

    private func field<C: View>(icon: String, @ViewBuilder _ content: () -> C) -> some View {
        HStack(spacing: 0) {
            Image(systemName: icon).font(.system(size: 16)).foregroundStyle(W.ink.opacity(0.5)).frame(width: 19).padding(.leading, 18).padding(.trailing, 12)
            content().font(W.body(16)).foregroundStyle(W.ink)
        }
        .frame(height: 54)
        .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(W.ink.opacity(0.055)))
    }

    private func send() {
        guard !busy else { return }
        guard validEmail else { error = "Enter a valid email."; return }
        busy = true; error = nil; note = nil
        let mail = email.trimmingCharacters(in: .whitespaces)
        Task {
            defer { busy = false }
            do {
                let r = try await WebAPI.call("/auth/code", ["email": mail])
                if r["found"] as? Bool != true {
                    error = "We could not find a Cherry membership with this email. Use the email you entered when you paid."
                    return
                }
                step = .code
                note = "We sent a 6-digit code to \(mail). Check spam if you don't see it."
            } catch {
                self.error = error.localizedDescription.isEmpty ? "We could not send the code. Try again." : error.localizedDescription
            }
        }
    }

    private func enter(password: String? = nil, skip: Bool = false) {
        busy = true; error = nil
        var body: [String: Any] = ["email": email.trimmingCharacters(in: .whitespaces), "code": code]
        if let password { body["password"] = password }
        if skip { body["skip"] = true }
        Task {
            do {
                let r = try await WebAPI.call("/auth/verify", body)
                if r["needsPassword"] as? Bool == true { step = .password; note = "Choose a password, so next time you can sign in with \(email.trimmingCharacters(in: .whitespaces)) and your password."; busy = false; return }
                guard let token = r["token"] as? String else { throw ApiError(status: 0, code: "verify", message: "That did not work. Try again.") }
                _ = try await Auth.auth().signIn(withCustomToken: token)
                onSignedIn()
            } catch {
                self.error = error.localizedDescription.isEmpty ? "That did not work. Try again." : error.localizedDescription
                busy = false
            }
        }
    }
}
