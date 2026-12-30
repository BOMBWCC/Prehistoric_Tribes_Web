// Simulator-only WebKit driver. No bridge or test flags in the game bundle.
import UIKit
import WebKit

@main
class Probe: UIResponder, UIApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var window: UIWindow?
    let log = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("probe.txt")
    func record(_ line: String) {
        let old = (try? String(contentsOf: log, encoding: .utf8)) ?? ""
        try? (old + line + "\n").write(to: log, atomically: true, encoding: .utf8)
    }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        if let line = message.body as? String { record(line) }
    }
    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        record("error " + error.localizedDescription)
    }
    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey:Any]?) -> Bool {
        guard let url = URL(string: CommandLine.arguments[1]) else { return false }
        try? "".write(to: log, atomically: true, encoding: .utf8)
        let config = WKWebViewConfiguration()
        let controller = config.userContentController
        controller.add(self, name:"report")
        let drop = CommandLine.arguments.contains("--drop") ? "true" : "false"
        let driver = """
        const report=s=>window.webkit.messageHandlers.report.postMessage(s);
        window.addEventListener('error',e=>{ if (e.message) report('error '+e.message); });
        document.addEventListener('visibilitychange',()=>report(document.visibilityState));
        let joined=false, first=false, ack=0;
        window.WebSocket=class extends WebSocket {
          constructor(...args) {
            super(...args);
            window.connection=this;
            this.addEventListener('message',e=>{
              const p=JSON.parse(e.data);
              if (p.lobby && !joined && p.count===2) {
                joined=true;
                setTimeout(()=>document.querySelector('#ready').click(),200);
              }
              if (p.frame===undefined) return;
              if (!first) { first=true; report('seat '+p.seat); }
              if (p.accepted!==undefined) report('resume '+p.frame);
              if (p.ack>ack) { ack=p.ack; report('ack '+ack+' '+p.frame); }
              if (document.hidden || p.result || this.readyState!==1) return;
              const seq=ack===0 ? 1 : ack===1 && window.returned ? 2 : 0;
              if (seq && window.sent!==seq) {
                window.sent=seq;
                this.send(JSON.stringify({seq,ids:[52],x:45,y:27}));
              }
            });
          }
        };
        document.addEventListener('visibilitychange',()=>{
          if(!document.hidden) window.returned=true;
          else if(\(drop) && ack===1) window.connection.close(4010,'background test');
        });
        const check=setInterval(()=>{
          const focus=document.querySelector('#focus');
          if (focus && !focus.hidden && document.querySelector('canvas.screen')) {
            clearInterval(check);
            report('playing');
          }
        },300);
        """
        controller.addUserScript(WKUserScript(source:driver,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        let web=WKWebView(frame:UIScreen.main.bounds, configuration:config)
        web.navigationDelegate=self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        let root=UIViewController()
        root.view=web
        let win=UIWindow(frame:UIScreen.main.bounds)
        win.rootViewController=root
        win.makeKeyAndVisible()
        window=win
        web.load(URLRequest(url:url))
        return true
    }
}
