import AppKit
import WebKit

@MainActor
final class WebKitProbe: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    private let address: URL
    private var window: NSWindow!
    private var view: WKWebView!

    init(address: URL) { self.address = address }

    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 1200, height: 800),
                          styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = "Contour WebKit benchmark"
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: window.contentView!.bounds, configuration: config)
        view.navigationDelegate = self
        window.contentView = view
        window.orderBack(nil)
        view.load(URLRequest(url: address))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor in
            do {
                let value = try await webView.callAsyncJavaScript("""
                    const harness = await window.fixture;
                    const interactions = await harness.measure();
                    const disposeMs = await harness.dispose();
                    return JSON.stringify({ ...harness.startup, ...interactions, disposeMs });
                    """, arguments: [:], in: nil, contentWorld: .page)
                guard let json = value as? String else { exit(1) }
                print(json)
                exit(0)
            } catch {
                FileHandle.standardError.write(Data("\(error)\n".utf8))
                exit(1)
            }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: any Error) {
        FileHandle.standardError.write(Data("\(error)\n".utf8))
        exit(1)
    }
}

@main
struct Run {
    @MainActor static func main() {
        guard CommandLine.arguments.count == 2, let address = URL(string: CommandLine.arguments[1]) else {
            exit(2)
        }
        let app = NSApplication.shared
        let probe = WebKitProbe(address: address)
        app.setActivationPolicy(.accessory)
        app.delegate = probe
        app.run()
    }
}
