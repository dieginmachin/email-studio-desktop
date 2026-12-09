// Email Studio for Mac: a native window (own Dock icon, menus, ⌘ shortcuts) around the local studio.
// make-app.mjs compiles this with swiftc when the Mac has the Command Line Tools; otherwise the app falls back to
// opening the studio in a Chrome app window. The studio itself is still the Node server on localhost: this only shows it.
// Resources/start.sh starts the studio if it isn't running and prints its URL (desktop/open.mjs --print).
import AppKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
  var window: NSWindow!
  var web: WKWebView!
  var status: NSTextField!
  var home: URL?

  func applicationDidFinishLaunching(_ note: Notification) {
    buildMenu()
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .default()
    cfg.preferences.setValue(true, forKey: "developerExtrasEnabled") // right-click → Inspect Element
    web = WKWebView(frame: .zero, configuration: cfg)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = true
    web.setValue(false, forKey: "drawsBackground")

    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 920),
                      styleMask: [.titled, .closable, .miniaturizable, .resizable],
                      backing: .buffered, defer: false)
    window.title = "Email Studio"
    window.titlebarAppearsTransparent = false
    window.minSize = NSSize(width: 900, height: 600)
    window.isReleasedWhenClosed = false
    window.center()
    window.setFrameAutosaveName("EmailStudioMain")
    window.contentView = web

    status = NSTextField(labelWithString: "Starting the Email Studio…")
    status.font = .systemFont(ofSize: 15)
    status.textColor = .secondaryLabelColor
    status.translatesAutoresizingMaskIntoConstraints = false
    web.addSubview(status)
    NSLayoutConstraint.activate([status.centerXAnchor.constraint(equalTo: web.centerXAnchor), status.centerYAnchor.constraint(equalTo: web.centerYAnchor)])

    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    start()
  }

  // start the studio (or find the running one) off the main thread, then load it
  func start() {
    status.stringValue = "Starting the Email Studio…"
    status.isHidden = false
    DispatchQueue.global().async {
      let p = Process()
      p.executableURL = URL(fileURLWithPath: "/bin/bash")
      p.arguments = [Bundle.main.path(forResource: "start", ofType: "sh") ?? "", "--print"]
      let out = Pipe(), err = Pipe()
      p.standardOutput = out
      p.standardError = err
      do { try p.run() } catch { return self.fail("Couldn’t run the launcher: \(error.localizedDescription)") }
      p.waitUntilExit()
      let text = String(data: out.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
      let line = text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.last { $0.hasPrefix("http") }
      guard let s = line, let url = URL(string: s) else {
        let e = String(data: err.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        return self.fail(e.isEmpty ? "The Email Studio didn’t start." : e)
      }
      DispatchQueue.main.async {
        self.home = url
        self.web.load(URLRequest(url: url))
      }
    }
  }

  func fail(_ msg: String) {
    DispatchQueue.main.async {
      self.status.isHidden = true
      let a = NSAlert()
      a.messageText = "The Email Studio didn’t open"
      a.informativeText = msg.trimmingCharacters(in: .whitespacesAndNewlines)
      a.addButton(withTitle: "Try again")
      a.addButton(withTitle: "Quit")
      if a.runModal() == .alertFirstButtonReturn { self.start() } else { NSApp.terminate(nil) }
    }
  }

  func isLocal(_ url: URL?) -> Bool {
    guard let h = url?.host else { return url?.scheme == "about" || url?.scheme == "blob" || url?.scheme == "data" }
    return h == "localhost" || h == "127.0.0.1"
  }

  // ---- navigation: the studio stays in the window, everything else (ClickUp, Figma…) opens in the browser
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if let u = a.request.url, !isLocal(u), a.targetFrame?.isMainFrame ?? true {
      NSWorkspace.shared.open(u)
      return decisionHandler(.cancel)
    }
    decisionHandler(.allow)
  }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
    if let u = a.request.url { if isLocal(u) { w.load(URLRequest(url: u)) } else { NSWorkspace.shared.open(u) } }
    return nil
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { status.isHidden = true }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
    if (e as NSError).code == NSURLErrorCancelled { return }
    fail("Couldn’t reach the studio: \(e.localizedDescription)")
  }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

  // ---- the page's alert / confirm / prompt / file picker as Mac dialogs
  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.beginSheetModal(for: window) { _ in completionHandler() }
  }
  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
    a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
  }
  func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText d: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
    let a = NSAlert(); a.messageText = p; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
    let t = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24)); t.stringValue = d ?? ""; a.accessoryView = t
    a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn ? t.stringValue : nil) }
  }
  func webView(_ w: WKWebView, runOpenPanelWith o: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let p = NSOpenPanel(); p.allowsMultipleSelection = o.allowsMultipleSelection; p.canChooseDirectories = o.allowsDirectories; p.canChooseFiles = true
    p.beginSheetModal(for: window) { completionHandler($0 == .OK ? p.urls : nil) }
  }

  // ---- window life: closing the window keeps the app (and the studio) running; the Dock icon brings it back
  func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows v: Bool) -> Bool {
    if !v { window.makeKeyAndOrderFront(nil) }
    return true
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }

  // ---- menus (Edit is what makes ⌘C / ⌘V / ⌘A work inside the page)
  @objc func reload(_ s: Any?) { if web.url == nil { start() } else { web.reload() } }
  @objc func goHome(_ s: Any?) { if let h = home { web.load(URLRequest(url: h)) } }
  @objc func goBack(_ s: Any?) { web.goBack() }
  @objc func goForward(_ s: Any?) { web.goForward() }
  @objc func openInBrowser(_ s: Any?) { if let u = web.url ?? home { NSWorkspace.shared.open(u) } }
  @objc func zoomIn(_ s: Any?) { web.pageZoom = min(web.pageZoom + 0.1, 2) }
  @objc func zoomOut(_ s: Any?) { web.pageZoom = max(web.pageZoom - 0.1, 0.5) }
  @objc func zoomReset(_ s: Any?) { web.pageZoom = 1 }

  func buildMenu() {
    let main = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) {
      let top = NSMenuItem(); let m = NSMenu(title: title); items.forEach { m.addItem($0) }; top.submenu = m; main.addItem(top)
    }
    func item(_ t: String, _ a: Selector?, _ k: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
      let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i
    }
    add("Email Studio", [
      item("About Email Studio", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
      item("Hide Email Studio", #selector(NSApplication.hide(_:)), "h"),
      item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
      item("Show All", #selector(NSApplication.unhideAllApplications(_:)), ""), .separator(),
      item("Quit Email Studio", #selector(NSApplication.terminate(_:)), "q"),
    ])
    add("Edit", [
      item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
      item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
      item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a"),
    ])
    add("View", [
      item("Reload", #selector(reload(_:)), "r"), item("Home", #selector(goHome(_:)), "h", [.command, .shift]), .separator(),
      item("Back", #selector(goBack(_:)), "["), item("Forward", #selector(goForward(_:)), "]"), .separator(),
      item("Zoom In", #selector(zoomIn(_:)), "+"), item("Zoom Out", #selector(zoomOut(_:)), "-"), item("Actual Size", #selector(zoomReset(_:)), "0"), .separator(),
      item("Open in Browser", #selector(openInBrowser(_:)), "o", [.command, .shift]),
      item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
    ])
    add("Window", [
      item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.performZoom(_:)), ""),
      item("Close", #selector(NSWindow.performClose(_:)), "w"),
    ])
    NSApp.mainMenu = main
  }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
