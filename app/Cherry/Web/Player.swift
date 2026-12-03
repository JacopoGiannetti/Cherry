import SwiftUI
import AVKit
import WebKit

// Il video del cook mode (web/src/components/VideoPlayer.tsx).
// TikTok: l'Embed Player comandato via postMessage (salto allo spezzone e loop).
// Instagram: il file del reel (dalla funzione del sito o dal backend) in un lettore nostro.
// Video caricati da te: lo stesso lettore. Se il file di Instagram non c'è: "unavailable".

@MainActor
final class PlayerControl: ObservableObject {
    fileprivate var sendJS: ((String, Double?) -> Void)?
    fileprivate weak var av: AVPlayer?

    func seek(_ t: Double) {
        if let av { av.seek(to: CMTime(seconds: max(0, t), preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) }
        else { sendJS?("seekTo", t) }
    }
    func play() { if let av { av.play() } else { sendJS?("play", nil) } }
    func pause() { if let av { av.pause() } else { sendJS?("pause", nil) } }
    func mute(_ m: Bool) { if let av { av.isMuted = m } else { sendJS?(m ? "mute" : "unMute", nil) } }
}

struct CookVideo: View {
    let embed: WEmbed
    let recipeId: String
    let control: PlayerControl
    var onControl: (Bool) -> Void
    var onReady: () -> Void
    var onTime: (Double, Double?) -> Void
    var onEnded: () -> Void
    var onFail: () -> Void
    var onUnavailable: () -> Void

    @State private var igURL: URL??

    var body: some View {
        switch embed {
        case .tiktok(let id):
            TikTokWeb(postId: id, control: control, onReady: onReady, onTime: onTime, onEnded: onEnded, onFail: onFail)
                .onAppear { onControl(true) }
        case .file(let s):
            AVLoop(url: URL(string: s), control: control, onReady: onReady, onTime: onTime, onEnded: onEnded, onError: { onFail(); return nil })
                .onAppear { onControl(true) }
        case .instagram(let code):
            ZStack {
                Color.black
                switch igURL {
                case .none: Spinner(color: W.paper)
                case .some(.none): Color.black
                case .some(.some(let u)):
                    AVLoop(url: u, control: control, onReady: onReady, onTime: onTime, onEnded: onEnded, onError: {
                        await WebAPI.instagramVideo(code, recipeId: recipeId, fresh: true)
                    }, onGiveUp: { igURL = .some(nil); onUnavailable() })
                    .onAppear { onControl(true) }
                }
            }
            .task(id: code) {
                let u = await WebAPI.instagramVideo(code, recipeId: recipeId)
                igURL = .some(u)
                if u == nil { onUnavailable() }
            }
        }
    }
}

// MARK: - Lettore nativo

private final class PlayerUIView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

private struct AVLoop: UIViewRepresentable {
    let url: URL?
    let control: PlayerControl
    var onReady: () -> Void
    var onTime: (Double, Double?) -> Void
    var onEnded: () -> Void
    /// Il link del CDN può essere scaduto: se ne chiede uno nuovo, una volta sola.
    var onError: () async -> URL?
    var onGiveUp: (() -> Void)?

    func makeCoordinator() -> Coord { Coord() }

    func makeUIView(context: Context) -> PlayerUIView {
        let v = PlayerUIView()
        v.backgroundColor = .black
        v.playerLayer.videoGravity = .resizeAspect
        let c = context.coordinator
        c.parent = self
        let player = AVPlayer()
        player.isMuted = true
        player.automaticallyWaitsToMinimizeStalling = false
        v.playerLayer.player = player
        c.player = player
        control.av = player
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        c.load(url)
        c.timeObs = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 30), queue: .main) { [weak c] t in
            guard let c, let item = c.player?.currentItem else { return }
            let d = item.duration.seconds
            MainActor.assumeIsolated { c.parent?.onTime(t.seconds, d.isFinite ? d : nil) }
        }
        return v
    }

    func updateUIView(_ v: PlayerUIView, context: Context) { context.coordinator.parent = self }

    static func dismantleUIView(_ v: PlayerUIView, coordinator: Coord) {
        coordinator.player?.pause()
        if let o = coordinator.timeObs { coordinator.player?.removeTimeObserver(o) }
        coordinator.obs.forEach { $0.invalidate() }
        NotificationCenter.default.removeObserver(coordinator)
    }

    @MainActor final class Coord: NSObject {
        var parent: AVLoop?
        var player: AVPlayer?
        var timeObs: Any?
        var obs: [NSKeyValueObservation] = []
        var retried = false

        func load(_ url: URL?) {
            guard let url, let player else { parent?.onGiveUp?(); return }
            let item = AVPlayerItem(url: url)
            obs = [item.observe(\.status, options: [.new]) { [weak self] item, _ in
                Task { @MainActor in
                    guard let self else { return }
                    if item.status == .readyToPlay { self.player?.play(); self.parent?.onReady() }
                    if item.status == .failed { await self.fail() }
                }
            }]
            NotificationCenter.default.removeObserver(self)
            NotificationCenter.default.addObserver(self, selector: #selector(ended), name: AVPlayerItem.didPlayToEndTimeNotification, object: item)
            player.replaceCurrentItem(with: item)
        }

        @objc func ended() { parent?.onEnded() }

        func fail() async {
            if !retried, let p = parent {
                retried = true
                if let u = await p.onError() { load(u); return }
            }
            parent?.onGiveUp?()
        }
    }
}

// MARK: - TikTok

private struct TikTokWeb: UIViewRepresentable {
    let postId: String
    let control: PlayerControl
    var onReady: () -> Void
    var onTime: (Double, Double?) -> Void
    var onEnded: () -> Void
    var onFail: () -> Void

    func makeCoordinator() -> Coord { Coord() }

    func makeUIView(context: Context) -> WKWebView {
        let c = context.coordinator
        c.parent = self
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(WeakHandler(c), name: "player")
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
        web.navigationDelegate = c
        c.web = web
        control.av = nil
        control.sendJS = { [weak web] type, value in
            web?.evaluateJavaScript("window.send && send('\(type)', \(value.map { String($0) } ?? "undefined"))")
        }
        web.loadHTMLString(Self.page(postId), baseURL: URL(string: "https://hellocherry.app")!)
        c.watchdog = Task { [weak c] in
            try? await Task.sleep(for: .seconds(15))
            guard let c, !Task.isCancelled, !c.ready else { return }
            c.parent?.onFail()
        }
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) { context.coordinator.parent = self }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coord) {
        coordinator.watchdog?.cancel()
        web.evaluateJavaScript("window.send && send('pause')")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "player")
    }

    private static func page(_ id: String) -> String {
        let params = ["controls=0", "autoplay=1", "loop=0", "muted=1", "progress_bar=0", "play_button=0", "volume_control=0",
                      "fullscreen_button=0", "timestamp=0", "rel=0", "music_info=0", "description=0", "native_context_menu=0", "closed_caption=0"].joined(separator: "&")
        return """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
        <style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head><body>
        <iframe id="p" src="https://www.tiktok.com/player/v1/\(id)?\(params)" allow="autoplay; encrypted-media; fullscreen"></iframe>
        <script>
        function send(type, value) { document.getElementById('p').contentWindow.postMessage({ type: type, value: value, 'x-tiktok-player': true }, '*'); }
        window.addEventListener('message', function (e) {
          var d = e.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
          if (!d || !d['x-tiktok-player']) return;
          window.webkit.messageHandlers.player.postMessage(JSON.stringify(d));
        });
        </script></body></html>
        """
    }

    @MainActor final class Coord: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var parent: TikTokWeb?
        weak var web: WKWebView?
        var ready = false
        var watchdog: Task<Void, Never>?

        nonisolated func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? String, let data = body.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let type = json["type"] as? String else { return }
            let value = json["value"]
            let t = ((value as? [String: Any])?["currentTime"] as? NSNumber)?.doubleValue
            let d = ((value as? [String: Any])?["duration"] as? NSNumber)?.doubleValue
            let state = (value as? NSNumber)?.intValue
            Task { @MainActor in
                switch type {
                case "onPlayerReady":
                    guard !self.ready else { return }
                    self.ready = true
                    self.watchdog?.cancel()
                    self.parent?.onReady()
                case "onCurrentTime": if let t { self.parent?.onTime(t, (d ?? 0) > 0 ? d : nil) }
                case "onStateChange": if state == 0 { self.parent?.onEnded() }
                default: break
                }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard action.navigationType == .linkActivated, let url = action.request.url else { return .allow }
            await UIApplication.shared.open(url)
            return .cancel
        }
    }
}

private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}
