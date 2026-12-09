import SwiftUI

struct RootView: View {
    @EnvironmentObject private var appState: AppState
    /// L'apertura con le ciliegie (Web/Splash.swift), a ogni avvio: sta sopra a tutto finché non ha finito.
    @State private var splash = ProcessInfo.processInfo.environment["CHERRY_NOSPLASH"] == nil

    var body: some View {
        ZStack {
            CherryBackground(mood: backgroundMood)

            if splash {
                CherrySplash(ready: appState.phase != .launching) { splash = false }
                    .zIndex(10)
            }

            switch appState.phase {
            case .launching:
                // Sotto l'apertura: lo stesso rosa della schermata di avvio.
                Color("LaunchPink").ignoresSafeArea()
                    .transition(.opacity)
            case .onboarding:
                OnboardingV6()
                    .transition(Theme.Motion.entrance)
            case .paywall:
                PaywallGateView()
                    .transition(.move(edge: .trailing).combined(with: .opacity))
            case .signIn:
                WebWelcome()
                    .transition(.move(edge: .trailing).combined(with: .opacity))
            case .main:
                WebShell()
                    .transition(Theme.Motion.entrance)
            }
        }
        .animation(Theme.Motion.slow, value: phaseKey)
    }

    private var phaseKey: Int {
        switch appState.phase {
        case .launching: 0
        case .onboarding: 1
        case .paywall: 2
        case .signIn: 3
        case .main: 4
        }
    }

    /// Ogni fase ha la sua atmosfera pastello.
    private var backgroundMood: CherryBackground.Mood {
        switch appState.phase {
        case .launching, .onboarding: .fresh
        case .paywall, .signIn: .warm
        case .main: .fresh
        }
    }
}
