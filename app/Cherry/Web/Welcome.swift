import AuthenticationServices
import FirebaseAuth
import SwiftUI

// Dopo il pagamento (web/src/app/screens/Welcome.tsx + components/SaveLogin.tsx), uguale su iOS:
// coriandoli, mascotte, "You're in.", e chi ha pagato da ospite salva il login (password, Google
// o Apple) sopra lo stesso utente, così abbonamento e ricette restano. "Later" entra lo stesso.
// Su iPhone non c'è la guida "Set up Cherry" del sito (Home, Comando, doppio tocco): l'app è già
// installata e le ricette arrivano dal pulsante Condividi.

struct WebWelcome: View {
    @EnvironmentObject private var appState: AppState
    @State private var appeared = false
    @State private var guide = false

    private var guest: Bool { Auth.auth().currentUser?.isAnonymous ?? true }
    private var firstName: String? { Auth.auth().currentUser?.displayName?.split(separator: " ").first.map(String.init) }

    var body: some View {
        ZStack {
            W.bg.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 16) {
                    Group {
                        if let m = UIImage(named: "mascot.png") { Image(uiImage: m).resizable().scaledToFit() } else { Color.clear }
                    }
                    .frame(width: 120, height: 120)
                    .scaleEffect(appeared ? 1 : 0)
                    .rotationEffect(.degrees(appeared ? 0 : -30))
                    .animation(.interpolatingSpring(stiffness: 220, damping: 11), value: appeared)

                    Headline(text: guest || firstName == nil ? "You're *in*." : "You're *in*, \(firstName!).", size: 48)
                        .multilineTextAlignment(.center)
                        .opacity(appeared ? 1 : 0).offset(y: appeared ? 0 : 12)
                        .animation(.easeOut(duration: 0.4).delay(0.2), value: appeared)

                    if guest {
                        Text("Choose a password so you can open Cherry on any device.")
                            .font(W.body(16.5)).foregroundStyle(W.mute).multilineTextAlignment(.center)
                            .opacity(appeared ? 1 : 0)
                            .animation(.easeOut(duration: 0.4).delay(0.35), value: appeared)
                        SaveLoginForm(onSaved: finish)
                            .padding(.top, 6)
                            .opacity(appeared ? 1 : 0)
                            .animation(.easeOut(duration: 0.4).delay(0.45), value: appeared)
                        Button("Later") { finish() }
                            .font(W.body(15, weight: 600)).foregroundStyle(W.mute)
                            .underline(true, color: W.line2)
                            .padding(.vertical, 8)
                    } else {
                        Text("Your cookbook is ready. Share a recipe video from TikTok or Instagram to Cherry and it shows up here.")
                            .font(W.body(16.5)).foregroundStyle(W.mute).multilineTextAlignment(.center)
                        Button { finish() } label: { HStack(spacing: 6) { Text("Open my cookbook"); Icon("next", size: 18, stroke: 2.6) } }
                            .buttonStyle(Btn(kind: .cherry))
                    }
                }
                .padding(24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity, minHeight: UIScreen.main.bounds.height - 120)
            }
            .scrollBounceBehavior(.basedOnSize)
            Confetti().allowsHitTesting(false)
        }
        .onAppear { appeared = true; Haptic.done() }
        // Come sul sito: dopo il pagamento parte la guida "Set up Cherry" (Condividi, doppio tocco, incolla).
        .fullScreenCover(isPresented: $guide) {
            SetupGuide {
                guide = false
                appState.auth.adoptCurrentUser()
                appState.completeSignIn()
            }
        }
    }

    private func finish() {
        appState.auth.adoptCurrentUser()
        guide = true
    }
}

/// components/SaveLogin.tsx: email + password sopra l'utente ospite (stesso uid), oppure Google o Apple.
struct SaveLoginForm: View {
    var initialEmail = ""
    let onSaved: () -> Void
    @EnvironmentObject private var appState: AppState
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @FocusState private var field: Field?
    enum Field { case email, password }

    var body: some View {
        VStack(spacing: 10) {
            row(icon: "envelope.fill", on: field == .email) {
                TextField("", text: $email, prompt: Text("Email").foregroundStyle(W.mute))
                    .keyboardType(.emailAddress).textContentType(.username)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .focused($field, equals: .email).submitLabel(.next)
                    .onSubmit { field = .password }
            }
            row(icon: "lock.fill", on: field == .password) {
                SecureField("", text: $password, prompt: Text("Choose a password").foregroundStyle(W.mute))
                    .textContentType(.newPassword).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .focused($field, equals: .password).submitLabel(.go)
                    .onSubmit(save)
            }
            if let error {
                Text(error).font(W.body(14)).foregroundStyle(W.cherryPress).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 6)
            }
            Button(action: save) { ZStack { if busy { Spinner(color: W.paper) } else { Text("Save my login") } } }
                .buttonStyle(Btn(kind: .ink, height: 54, font: 16, block: true))
                .disabled(busy)
            HStack(spacing: 12) {
                Rectangle().fill(W.line).frame(height: 1)
                Text("or").font(W.body(13)).foregroundStyle(W.mute)
                Rectangle().fill(W.line).frame(height: 1)
            }
            .padding(.vertical, 6)
            if WebSignIn.googleReady { Button {
                error = nil
                WebSignIn.googleOnTopOfGuest { r in
                    switch r {
                    case .success: saved()
                    case .failure(let e): error = WebSignIn.message(e)
                    case nil: break
                    }
                }
            } label: {
                HStack(spacing: 10) { GoogleG().frame(width: 18, height: 18); Text("Use my Google account") }
            }
            .buttonStyle(Btn(kind: .ghost, height: 52, font: 15, block: true)) }
            SignInWithAppleButton(.continue) { request in
                appState.auth.prepareAppleRequest(request)
            } onCompletion: { result in
                Task {
                    switch await appState.auth.handleAppleCompletion(result) {
                    case .signedIn: saved()
                    case .cancelled: break
                    case .failed(let m): error = m
                    }
                }
            }
            .signInWithAppleButtonStyle(.black)
            .frame(height: 52)
            .clipShape(Capsule())
        }
        .onAppear { if email.isEmpty { email = initialEmail } }
    }

    private func row<C: View>(icon: String, on: Bool, @ViewBuilder content: () -> C) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 16)).foregroundStyle(W.ink.opacity(0.5)).frame(width: 19)
            content().font(W.body(16)).foregroundStyle(W.ink)
        }
        .padding(.horizontal, 18)
        .frame(height: 54)
        .background(Capsule().fill(on ? Color.white : W.ink.opacity(0.055)))
        .overlay(Capsule().strokeBorder(on ? W.ink : .clear, lineWidth: 1.75))
        .animation(.easeOut(duration: 0.18), value: on)
    }

    /// Come saveGuestWithEmail del sito: l'email e la password diventano il login dello stesso utente.
    private func save() {
        guard !busy else { return }
        let mail = email.trimmingCharacters(in: .whitespaces)
        guard mail.range(of: #"^\S+@\S+\.\S+$"#, options: .regularExpression) != nil else { error = "Enter a valid email."; return }
        guard password.count >= 6 else { error = "Use at least 6 characters for the password."; return }
        busy = true
        error = nil
        Task {
            do {
                guard let user = Auth.auth().currentUser else { throw NSError(domain: "cherry", code: -1) }
                _ = try await user.link(with: EmailAuthProvider.credential(withEmail: mail, password: password))
                saved()
            } catch let e as NSError {
                busy = false
                if e.code == AuthErrorCode.emailAlreadyInUse.rawValue || e.code == AuthErrorCode.credentialAlreadyInUse.rawValue {
                    error = "This email already has a Cherry account. You can keep using Cherry here; on other devices sign in with a code sent to your email."
                } else {
                    error = WebSignIn.message(e)
                }
            }
        }
    }

    private func saved() {
        Haptic.done()
        appState.auth.adoptCurrentUser()
        onSaved()
    }
}

/// I coriandoli del sito: 36 pezzi che cadono una volta.
private struct Confetti: View {
    @State private var fall = false
    private let colors: [Color] = [W.cherry, W.ink, W.paper3, W.cherry, W.white]
    var body: some View {
        GeometryReader { g in
            ForEach(0..<36, id: \.self) { i in
                Circle().fill(colors[i % colors.count])
                    .frame(width: 10, height: 10)
                    .position(x: g.size.width * CGFloat((i * 37) % 100) / 100, y: fall ? g.size.height * 1.05 : -40)
                    .rotationEffect(.degrees(fall ? 360 + Double(i) * 40 : 0))
                    .opacity(fall ? 0.6 : 1)
                    .animation(.timingCurve(0.2, 0.6, 0.4, 1, duration: 2.2 + Double(i % 5) * 0.35).delay(Double(i % 9) * 0.06), value: fall)
            }
        }
        .ignoresSafeArea()
        .onAppear { fall = true }
    }
}
