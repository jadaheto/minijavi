// Javi para Mac: una ventana nativa que muestra el avatar (la misma página del servidor) y agrega lo que una página no
// puede: quedarse en una esquina encima de las demás ventanas. No lleva lógica ni claves: todo corre en el servidor.
//
// Seguridad: solo se navega dentro del sitio del avatar (lo demás se abre en el navegador del sistema) y el micrófono y la
// cámara solo se conceden a ese sitio. La dirección se fija al compilar (Info.plist → JaviURL); la app no deja cambiarla.
import AppKit
import WebKit
import Carbon.HIToolbox
import ServiceManagement
import UserNotifications
import AVFoundation
import ScreenCaptureKit
import Speech

let info = Bundle.main.infoDictionary ?? [:]
let home = URL(string: (info["JaviURL"] as? String) ?? "") ?? URL(string: "https://yo.minijavi.com")!
let fondo = NSColor(srgbRed: 0x10 / 255, green: 0x14 / 255, blue: 0x18 / 255, alpha: 1)

enum Modo: String { case flotante, esquina, grande, completa }
let MODOS: [Modo] = [.flotante, .grande, .completa, .esquina]   // orden de los menús (⌘1 … ⌘4)
/// Tamaños del avatar flotante (ventana sin marco): pequeño, mediano, grande.
let TAMANOS: [NSSize] = [NSSize(width: 220, height: 280), NSSize(width: 300, height: 380), NSSize(width: 400, height: 500)]
let CON_MARCO: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]

/// Una ventana sin marco no recibe el teclado ni pasa al frente por defecto: esta sí.
/// El velo para marcar una zona de la pantalla: se arrastra un recuadro; Esc o un clic sin arrastrar lo cancelan.
final class SelectorZona: NSView {
    var inicio: NSPoint?, actual: NSPoint?
    var listo: ((NSRect?) -> Void)?
    override var acceptsFirstResponder: Bool { true }
    var recuadro: NSRect? { guard let a = inicio, let b = actual else { return nil }; return NSRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(a.x - b.x), height: abs(a.y - b.y)) }
    override func draw(_ r: NSRect) {
        NSColor.black.withAlphaComponent(0.4).setFill(); bounds.fill()
        if let s = recuadro {
            NSColor.clear.setFill(); s.fill(using: .copy)
            NSColor.white.setStroke(); let p = NSBezierPath(rect: s); p.lineWidth = 2; p.stroke()
        } else {
            let t = "Arrastra para marcar lo que Javi debe ver · Esc para cancelar" as NSString
            let a: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 20, weight: .semibold), .foregroundColor: NSColor.white]
            let m = t.size(withAttributes: a); t.draw(at: NSPoint(x: (bounds.width - m.width) / 2, y: bounds.height * 0.8), withAttributes: a)
        }
    }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .crosshair) }
    override func mouseDown(with e: NSEvent) { inicio = convert(e.locationInWindow, from: nil); actual = inicio; needsDisplay = true }
    override func mouseDragged(with e: NSEvent) { actual = convert(e.locationInWindow, from: nil); needsDisplay = true }
    override func mouseUp(with e: NSEvent) { actual = convert(e.locationInWindow, from: nil); let r = recuadro; listo?(r.flatMap { $0.width >= 20 && $0.height >= 20 ? $0.intersection(bounds) : nil }) }
    override func keyDown(with e: NSEvent) { if e.keyCode == 53 { listo?(nil) } }
}

final class Ventana: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate, NSMenuItemValidation, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var modo: Modo = .flotante
    var tam: Int { get { min(2, max(0, prefs.object(forKey: "flotante.tam") as? Int ?? 1)) } set { prefs.set(newValue, forKey: "flotante.tam") } }
    var guionBase = "", guionMic = ""
    var pendiente: Modo?            // tamaño que se aplica al salir de pantalla completa
    var cargada = false             // la ventana se cerró: la página se descargó (no queda oyendo)
    let prefs = UserDefaults.standard
    var encima: Bool { get { prefs.object(forKey: "encima") as? Bool ?? true } set { prefs.set(newValue, forKey: "encima") } }
    var oyente: WKWebView!          // página sin pantalla que espera los avisos del dueño (sin micrófono ni cámara)
    var oyenteVivo = false, oyenteIntento = Date.distantPast
    var sinVer = 0, llegados = 0
    var ultimoPermiso = "nadie lo pidió"
    var micPrueba = "sin probar"
    var ultimoError = ""
    var yaVistos = Set<Int>()      // un mismo aviso no cuenta dos veces
    var estado: NSStatusItem!
    var tecla: EventHotKeyRef?
    var teclaLista = false
    var escucharAlCargar = false    // se llamó con la tecla: al cargar la página, empieza a escuchar sin otro clic
    var escuchar: Bool { get { prefs.object(forKey: "escuchar") as? Bool ?? true } set { prefs.set(newValue, forKey: "escuchar") } }
    let alInicio = CommandLine.arguments.contains("--oculto")   // abierta por el arranque de sesión: sin ventana
    let prueba: String? = { let a = CommandLine.arguments; if let i = a.firstIndex(of: "--prueba"), i + 1 < a.count { return a[i + 1] }; return nil }()

    // ---------- arranque ----------
    func applicationDidFinishLaunching(_ note: Notification) {
        let cfg = WKWebViewConfiguration()
        cfg.mediaTypesRequiringUserActionForPlayback = []          // la voz del avatar suena sin esperar un clic
        cfg.applicationNameForUserAgent = "JaviMac/1"
        vigilarPuntero()
        if prueba != nil, ProcessInfo.processInfo.environment["JAVI_PRUEBA_OIDO"] != nil { let o = Oido(); oido = o; o.probarAudio() }  // autoprueba: micrófono + conversión, sin reconocer nada
        // La página puede saber que corre dentro de la app (no cambia permisos: es solo una marca).
        guionBase = "window.__javiMac = true; window.__javiMacAcciones = 1;" + (CommandLine.arguments.contains("--prueba") ? "window.__errs = []; window.__ctxs = []; for (const k of ['AudioContext', 'webkitAudioContext']) { const O = window[k]; if (O) window[k] = function (...a) { const c = new O(...a); __ctxs.push(c); return c; }; } addEventListener('error', (e) => __errs.push(String(e.message).slice(0,160))); addEventListener('unhandledrejection', (e) => __errs.push('promesa: ' + String(e.reason && (e.reason.name + ' ' + e.reason.message)).slice(0,160))); const ce = console.error; console.error = (...a) => { __errs.push('consola: ' + a.map(String).join(' ').slice(0,160)); ce(...a); };" : "")
        // Micrófono que funcione aunque el de por defecto esté apagado (tapa cerrada): ver microfono.js.
        if let u = Bundle.main.url(forResource: "microfono", withExtension: "js"), let js = try? String(contentsOf: u, encoding: .utf8) { guionMic = js }
        cfg.userContentController.add(self, name: "javi")          // la página avisa cuánto arrastraron el avatar (modo flotante)
        web = WKWebView(frame: .zero, configuration: cfg)
        web.uiDelegate = self; web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")              // mientras carga se ve el fondo de la ventana, no blanco

        window = Ventana(contentRect: NSRect(x: 0, y: 0, width: 340, height: 430), styleMask: CON_MARCO, backing: .buffered, defer: false)
        window.title = "Javi"; window.delegate = self; window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: .darkAqua); window.titlebarAppearsTransparent = true; window.backgroundColor = fondo
        window.minSize = NSSize(width: 300, height: 320)
        window.contentView = web
        NSApp.mainMenu = menu()
        // La primera vez con esta versión se pasa al avatar flotante (quien ya usaba «En la esquina» lo conserva en el menú).
        if !prefs.bool(forKey: "flotante.visto") { prefs.set(true, forKey: "flotante.visto"); prefs.set(Modo.flotante.rawValue, forKey: "modo") }
        aplicar(Modo(rawValue: prefs.string(forKey: "modo") ?? "") ?? .flotante, guardar: false)
        barraDeMenus(); registrarTecla(); if prueba == nil { avisos() }
        // Abierta al iniciar sesión (o con --oculto): queda en la barra de menús, sin ventana y sin oír, hasta que la llames.
        if !(alInicio || NSApp.isHidden || (NSAppleEventManager.shared().currentAppleEvent?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem)) { mostrar() }
        if let salida = prueba {
            // Autoprueba de avisos (solo contra un servidor local de pruebas): registra este visor como dispositivo del dueño
            // con la clave de prueba, arranca la espera de avisos sin pedir permisos y anota cuántos llegaron.
            if let clave = ProcessInfo.processInfo.environment["JAVI_PRUEBA_CLAVE"], home.host == "127.0.0.1" {
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.web.evaluateJavaScript("fetch('/owner/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: '\(clave)', name: 'app de Mac (prueba)' }) })") }
                DispatchQueue.main.asyncAfter(deadline: .now() + 5) { let cfg = WKWebViewConfiguration(); cfg.userContentController.add(self, name: "javi"); self.oyente = WKWebView(frame: .zero, configuration: cfg); self.escucharAvisos(); NSApp.deactivate() }
                DispatchQueue.main.asyncAfter(deadline: .now() + 40) { self.autoprueba(salida) }
            } else if ProcessInfo.processInfo.environment["JAVI_PRUEBA_MIC"] != nil {
                // Pide el micrófono como lo haría la página y anota qué respondió el sistema.
                DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
                    self.web.callAsyncJavaScript("const tono = async (c, ms) => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: c }); const t = s.getAudioTracks()[0]; const ctx = new AudioContext(); await ctx.resume(); const an = ctx.createAnalyser(); an.fftSize = 16384; an.smoothingTimeConstant = 0; ctx.createMediaStreamSource(s).connect(an); const b = new Float32Array(an.frequencyBinCount), hz = ctx.sampleRate / an.fftSize, votos = {}; const t0 = Date.now(); await new Promise((r) => setTimeout(r, 800)); while (Date.now() - t0 < ms) { an.getFloatFrequencyData(b); let k = 0, m = -1e9; for (let i = Math.round(400 / hz); i < Math.round(2500 / hz); i++) if (b[i] > m) { m = b[i]; k = i; } const f = Math.round(k * hz) + 'Hz@' + Math.round(m / 5) * 5 + 'dB'; votos[f] = (votos[f] || 0) + 1; await new Promise((r) => setTimeout(r, 150)); } const top = Object.entries(votos).sort((a, b) => b[1] - a[1]).slice(0, 3); const out = { pide: JSON.stringify(c).slice(0, 60), mic: t.label, tasaPista: t.getSettings().sampleRate, tasaCtx: ctx.sampleRate, frecuencias: top }; s.getTracks().forEach((x) => x.stop()); await ctx.close(); return out; } catch (e) { return { fallo: e.name + ' ' + e.message }; } }; const a = await tono({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, 5500); const b2 = await tono({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }, 5500); return JSON.stringify([a, b2, window.__javiMicInfo]);", arguments: [:], in: nil, in: .page) { r in
                        if case .success(let v) = r { self.micPrueba = String(describing: v) } else { self.micPrueba = "error al evaluar" }
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 30) { self.autoprueba(salida) }
            } else if ProcessInfo.processInfo.environment["JAVI_PRUEBA_HABLAR"] != nil {
                // Pulsa «Hablar con Javier» como lo haría Javier y anota cómo quedó la página a los 16 s.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.ir("/?diag=1") }
                DispatchQueue.main.asyncAfter(deadline: .now() + 6) { self.web.evaluateJavaScript("document.getElementById('btn-start')?.click()") }
                DispatchQueue.main.asyncAfter(deadline: .now() + 22) {
                    self.web.evaluateJavaScript("JSON.stringify({estado: document.getElementById('status-text')?.textContent, gate: getComputedStyle(document.getElementById('gate')).display, gateTexto: document.getElementById('gate-text')?.textContent.slice(0,120), gateError: document.getElementById('gate-error')?.textContent, mic: document.getElementById('mic')?.hidden, sub: document.getElementById('sub-avatar')?.textContent.slice(0,80), micElegido: window.__javiMic || 'el de por defecto', inyectado: window.__javiMicListo === true, picos: window.__javiMicInfo || null, picos: window.__javiMicInfo, diag: document.getElementById('diag')?.innerText.replace(/\\s+/g,' ').slice(0,600), ctx: (window.__ctxs||[]).map((c) => c.state + '@' + c.sampleRate), errores: window.__errs})") { r, _ in self.micPrueba = (r as? String) ?? "sin dato"; self.autoprueba(salida) }
                }
            } else if let vol = ProcessInfo.processInfo.environment["JAVI_PRUEBA_ACCIONES"] {
                // Le habla a la app como lo haría la página: qué permite, y que niega lo que no está en su lista. No abre nada.
                DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
                    self.web.callAsyncJavaScript("const app = webkit.messageHandlers.javi; let n = 900; const ask = (m) => new Promise((r) => { const id = ++n, prev = window.__javiMacReply; window.__javiMacReply = (i, x) => { if (i === id) r(x); else if (prev) prev(i, x); }; app.postMessage({ ...m, id }); setTimeout(() => r({ sinRespuesta: true }), 9000); }); const o = {}; o.caps = await ask({ tipo: 'capacidades' }); o.calculadora = await ask({ tipo: 'accion', accion: 'buscar_app', nombre: 'calculadora' }); o.notas = await ask({ tipo: 'accion', accion: 'buscar_app', nombre: 'Notas' }); o.noExiste = await ask({ tipo: 'accion', accion: 'abrir_app', nombre: 'Aplicacion Que No Existe' }); o.http = await ask({ tipo: 'accion', accion: 'abrir_pagina', direccion: 'http://example.com' }); o.archivo = await ask({ tipo: 'accion', accion: 'abrir_pagina', direccion: 'file:///etc/passwd' }); o.atajoNoPermitido = await ask({ tipo: 'accion', accion: 'atajo', nombre: 'Atajo que nadie permitió' }); o.volumenIgual = await ask({ tipo: 'accion', accion: 'volumen', nivel: Number(vol) }); o.cambioRaro = await ask({ tipo: 'accion', accion: 'volumen', cambio: 'explotar' }); o.cerrar = await ask({ tipo: 'accion', accion: 'cerrar_app', nombre: 'Safari' }); const ba = await ask({ tipo: 'accion', accion: 'buscar_archivo', texto: 'pdf' }); o.archivos = { ok: ba.ok, cuantos: ba.ok ? JSON.parse(ba.text || '[]').length : 0, campos: ba.ok && JSON.parse(ba.text || '[]')[0] ? Object.keys(JSON.parse(ba.text)[0]).join(',') : '', rutas: (ba.text || '').includes('Users'), motivo: ba.ok ? '' : ba.text }; o.abrirMalo = await ask({ tipo: 'accion', accion: 'abrir_archivo', numero: 99 }); o.buscarVacio = await ask({ tipo: 'accion', accion: 'buscar_archivo', texto: '..' }); const pp = await ask({ tipo: 'accion', accion: 'portapapeles_leer' }); o.portapapeles = { ok: pp.ok, largo: pp.ok ? String(pp.text || '').length : 0, motivo: pp.ok ? '' : pp.text }; o.pantalla = await ask({ tipo: 'accion', accion: 'pantalla' }).then((r) => ({ ok: r.ok, text: r.text, kb: r.image ? Math.round(r.image.length * 0.75 / 1024) : 0 })); o.ponerVacio = await ask({ tipo: 'accion', accion: 'portapapeles_poner', texto: '' }); o.puente = typeof window.__javiMacCaps; return JSON.stringify(o);", arguments: ["vol": vol], in: nil, in: .page) { r in
                        if case .success(let v) = r { self.micPrueba = String(describing: v) } else { self.micPrueba = "error al evaluar: \(r)" }
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 30) { self.autoprueba(salida) }
            } else { DispatchQueue.main.asyncAfter(deadline: .now() + 7) { self.autoprueba(salida) } }
        }
    }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows visible: Bool) -> Bool { mostrar(); return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

    func mostrar(_ ruta: String? = nil) {
        if !cargada || ruta != nil { ir(ruta ?? "/") }
        window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    }
    func ir(_ ruta: String) { cargada = true; web.load(URLRequest(url: URL(string: ruta, relativeTo: home) ?? home)) }

    var visible: Bool { window.isVisible && !window.isMiniaturized }
    /// La tecla global y el icono de la barra: si está al frente se guarda (y deja de oír); si no, aparece.
    func alternar() {
        aparecioSolo = false                                       // Javier lo llamó o lo guardó a mano: ya no se oculta solo
        if visible && NSApp.isActive { _ = windowShouldClose(window); return }
        if visible { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return }
        escucharAlCargar = escuchar && !cargada
        if window.isMiniaturized { window.deminiaturize(nil) }
        mostrar()
    }
    func webView(_ w: WKWebView, didFinish nav: WKNavigation!) {
        // Tras registrar el dispositivo en el panel, la espera de avisos se vuelve a intentar (como mucho una vez por minuto).
        if w === web, propio(w.url), oyente != nil, !oyenteVivo, Date().timeIntervalSince(oyenteIntento) > 60 { escucharAvisos() }
        guard w === web else { return }
        ajustarEscucha()
        if reunionPendiente != nil, propio(w.url), w.url?.path == "/" { DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.entregarReunion() } }
        if ordenPendiente != nil, propio(w.url), w.url?.path == "/" { escucharAlCargar = false; entregarPendiente(); return }
        guard escucharAlCargar, propio(w.url), w.url?.path == "/" else { escucharAlCargar = false; return }
        escucharAlCargar = false
        // Equivale a pulsar «Hablar con Javier»: lo pidió Javier con la tecla. Se espera a que la página termine de armarse.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { w.evaluateJavaScript("(() => { const g = document.getElementById('gate'); if (g && getComputedStyle(g).display !== 'none') document.getElementById('btn-start')?.click(); })()") }
    }

    // ---------- avisos del Mac ----------
    // Una segunda página, sin pantalla, espera los avisos del avatar con la sesión del dueño (comparte las cookies de la
    // ventana) y se los pasa a la app. Así llegan aunque la ventana esté cerrada. Sin dispositivo del dueño no llega nada.
    func avisos() {
        let centro = UNUserNotificationCenter.current(); centro.delegate = self
        centro.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
        let cfg = WKWebViewConfiguration(); cfg.userContentController.add(self, name: "javi")
        oyente = WKWebView(frame: .zero, configuration: cfg)
        escucharAvisos()
    }
    func escucharAvisos() { oyenteVivo = true; oyenteIntento = Date(); oyente?.load(URLRequest(url: URL(string: "/app-avisos.html", relativeTo: home)!)) }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, propio(m.frameInfo.request.url), let d = m.body as? [String: Any], let tipo = d["tipo"] as? String else { return }
        if tipo == "capacidades" || tipo == "accion" {            // la página pasa lo que el servidor pide hacer en este Mac
            guard m.webView === web, let id = (d["id"] as? NSNumber)?.intValue else { return }
            if tipo == "capacidades" { responder(id, ["ok": accionesOn, "caps": capacidades()]); return }
            if (d["accion"] as? String) == "pantalla" { capturar(zona: (d["zona"] as? Bool) == true) { ok, texto, img in self.responder(id, img == nil ? ["ok": ok, "text": texto] : ["ok": ok, "text": texto, "image": img!]) }; return }
            accion(d) { ok, texto in self.responder(id, ["ok": ok, "text": texto]) }
            return
        }
        if tipo == "tarjeta" {                                    // el avatar flotante muestra u oculta una tarjeta al lado
            guard m.webView === web else { return }
            if (d["on"] as? Bool) == true { ponerTarjeta() } else { quitarTarjeta() }
            return
        }
        if tipo == "conversacion" {                               // la página avisa si hay conversación abierta
            guard m.webView === web else { return }
            conversacionViva = (d["viva"] as? Bool) == true
            if conversacionViva { fueViva = true }
            else if aparecioSolo && fueViva { DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in guard let s = self, !s.conversacionViva else { return }; s.ocultarSolo() } } // deja leer la respuesta y se guarda
            ajustarEscucha(); return
        }
        if tipo == "zonas" {                                      // dónde hay algo que tocar en el avatar flotante (lo demás deja pasar el ratón)
            guard m.webView === web, modo == .flotante, let lista = d["r"] as? [[NSNumber]] else { return }
            zonas = lista.prefix(12).compactMap { $0.count == 4 ? NSRect(x: $0[0].doubleValue, y: $0[1].doubleValue, width: $0[2].doubleValue, height: $0[3].doubleValue) : nil }
            return
        }
        if tipo == "mover" {                                      // arrastraron el avatar: la ventana sin marco lo sigue
            aparecioSolo = false                                   // lo movió: se queda a la vista
            guard m.webView === web, modo == .flotante, let dx = (d["dx"] as? NSNumber)?.doubleValue, let dy = (d["dy"] as? NSNumber)?.doubleValue, abs(dx) < 2000, abs(dy) < 2000 else { return }
            var o = window.frame.origin; o.x += dx; o.y -= dy; window.setFrameOrigin(o); return
        }
        guard m.webView !== web else { return }                  // los avisos solo llegan de la página sin pantalla
        if tipo == "sin_dueno" { oyenteVivo = false; return }   // este Mac aún no está registrado como dispositivo del dueño
        guard tipo == "aviso" else { return }
        let num = (d["id"] as? Int) ?? 0
        if num > 0 { if yaVistos.contains(num) { return }; yaVistos.insert(num); if yaVistos.count > 500 { yaVistos.removeAll() } }
        llegados += 1
        // Con la página cargada, el avatar lo muestra en su burbuja y, si hay conversación abierta, lo cuenta ('dicho').
        if cargada, visible, let j = try? JSONSerialization.data(withJSONObject: ["id": num, "titulo": String(((d["titulo"] as? String) ?? "").prefix(120))]), let t = String(data: j, encoding: .utf8) {
            web.evaluateJavaScript("window.__javiAviso ? window.__javiAviso(\(t)) : ''") { r, _ in self.avisar(d, num, (r as? String) ?? "") }
        } else { avisar(d, num, "") }
    }
    /// Lo que hace el Mac con un aviso según lo que hizo la página: si el avatar lo dijo, nada más; si solo lo mostró
    /// y la app está al frente, un sonido corto; si la app no está al frente, notificación e insignia.
    func avisar(_ d: [String: Any], _ num: Int, _ pagina: String) {
        ultimoAviso = pagina
        if pagina == "dicho" { return }
        if visible && NSApp.isActive { if pagina == "mostrado" && prueba == nil { NSSound(named: "Glass")?.play() }; return }
        sinVer += 1; NSApp.dockTile.badgeLabel = String(sinVer)
        if prueba != nil { return }
        let n = UNMutableNotificationContent()
        n.title = String(((d["titulo"] as? String) ?? "Javi").prefix(80)); n.body = String(((d["cuerpo"] as? String) ?? "").prefix(200)); n.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "aviso-\(num > 0 ? num : Int(Date().timeIntervalSince1970))", content: n, trigger: nil), withCompletionHandler: nil)
    }
    func limpiarInsignia() { sinVer = 0; NSApp.dockTile.badgeLabel = nil }
    func windowDidBecomeKey(_ note: Notification) { limpiarInsignia() }
    /// Tocar la notificación trae la ventana.
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) { DispatchQueue.main.async { self.mostrar() }; done() }
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([.banner, .sound]) }

    // ---------- acciones en este Mac ----------
    // Lo ÚNICO que el avatar puede hacer aquí: abrir una app o una página https, el volumen, apagar la pantalla y ejecutar
    // los atajos que Javier marcó en el menú. La lista vive en este Mac; ni el servidor ni la página la pueden cambiar.
    var accionesOn: Bool { get { prefs.object(forKey: "acciones") as? Bool ?? true } set { prefs.set(newValue, forKey: "acciones") } }
    /// Atajos permitidos: nombre → si hay que pedirle su «sí» antes de ejecutarlo.
    var permitidos: [String: Bool] { get { (prefs.dictionary(forKey: "atajos.permitidos") as? [String: Bool]) ?? [:] } set { prefs.set(newValue, forKey: "atajos.permitidos") } }
    func capacidades() -> [String: Any] { ["pantalla": accionesOn && pantallaOn, "reunion": accionesOn && reunionOn, "atajos": accionesOn ? permitidos.keys.sorted().map { ["nombre": $0, "confirmar": permitidos[$0] ?? true] as [String: Any] } : []] }
    func responder(_ id: Int, _ r: [String: Any]) {
        guard let j = try? JSONSerialization.data(withJSONObject: r), let t = String(data: j, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web.evaluateJavaScript("window.__javiMacReply && window.__javiMacReply(\(id), \(t))") }
    }
    func avisarCapacidades() {
        guard cargada, let j = try? JSONSerialization.data(withJSONObject: capacidades()), let t = String(data: j, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.__javiMacCaps && window.__javiMacCaps(\(accionesOn ? t : "null"))")
    }
    /// Ejecuta un programa del sistema con argumentos fijos (sin shell) y un tope de tiempo. Devuelve el código y lo que escribió.
    func correr(_ ruta: String, _ args: [String], segundos: Double, tope limite: Int = 8000) -> (Int32, String) {
        let p = Process(), salida = Pipe(); p.executableURL = URL(fileURLWithPath: ruta); p.arguments = args; p.standardOutput = salida; p.standardError = salida
        do { try p.run() } catch { return (-1, "no se pudo iniciar") }
        let tope = DispatchWorkItem { if p.isRunning { p.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + segundos, execute: tope)
        let datos = salida.fileHandleForReading.readDataToEndOfFile(); p.waitUntilExit(); tope.cancel()
        return (p.terminationStatus, String(decoding: datos.prefix(limite), as: UTF8.self))
    }
    // ---------- buscar y abrir archivos ----------
    // Solo por nombre, solo en las carpetas que Javier marcó (de fábrica Documentos, Descargas y Escritorio). A la página
    // y al servidor van el nombre, la carpeta relativa y la fecha; la ruta completa se queda aquí. No se lee el contenido.
    var archivos: [URL] = []
    var archivosAt = Date.distantPast
    static let carpetasBase: [(String, FileManager.SearchPathDirectory)] = [("Documentos", .documentDirectory), ("Descargas", .downloadsDirectory), ("Escritorio", .desktopDirectory)]
    func carpetaOn(_ nombre: String) -> Bool { (prefs.dictionary(forKey: "archivos.carpetas") as? [String: Bool])?[nombre] ?? true }
    func carpetasBusqueda() -> [(String, URL)] {
        App.carpetasBase.compactMap { par in carpetaOn(par.0) ? FileManager.default.urls(for: par.1, in: .userDomainMask).first.map { (par.0, $0) } : nil }
    }
    func permitida(_ u: URL) -> Bool { let p = u.standardizedFileURL.path; return carpetasBusqueda().contains { p.hasPrefix($0.1.standardizedFileURL.path + "/") } }
    /// Hasta 8 archivos cuyo nombre trae todas las palabras, los más recientes primero. Usa el buscador del Mac (mdfind).
    func buscarArchivos(_ palabras: [String], _ carpetas: [(String, URL)]) -> [(URL, Date, String)] {
        let consulta = palabras.map { "kMDItemFSName == \"*\($0)*\"cd" }.joined(separator: " && ")   // las palabras son solo letras y números
        var todos: [(URL, Date, String)] = []
        for (nombre, base) in carpetas {
            let (c, salida) = correr("/usr/bin/mdfind", ["-onlyin", base.path, consulta], segundos: 6, tope: 200_000)
            guard c == 0 else { continue }
            for linea in salida.split(separator: "\n").prefix(400) {
                let u = URL(fileURLWithPath: String(linea)), rel = String(u.deletingLastPathComponent().path.dropFirst(base.path.count))
                if u.lastPathComponent.hasPrefix(".") || rel.contains("/.") || rel.contains("/node_modules") || rel.contains(".app/") || rel.contains(".photoslibrary") { continue }
                guard let v = try? u.resourceValues(forKeys: [.contentModificationDateKey, .isDirectoryKey]), v.isDirectory != true, let fecha = v.contentModificationDate else { continue }
                todos.append((u, fecha, nombre + rel))
            }
        }
        return Array(todos.sorted { $0.1 > $1.1 }.prefix(8))
    }
    @objc func mCarpeta(_ s: NSMenuItem) {
        var d = (prefs.dictionary(forKey: "archivos.carpetas") as? [String: Bool]) ?? [:]
        d[s.title] = !carpetaOn(s.title); prefs.set(d, forKey: "archivos.carpetas")
    }
    func todosLosAtajos() -> [String] {
        let (c, t) = correr("/usr/bin/shortcuts", ["list"], segundos: 5)
        return c == 0 ? t.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty } : []
    }
    func plegar(_ t: String) -> String { t.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased().trimmingCharacters(in: .whitespaces) }
    /// La aplicación instalada con ese nombre (el del archivo o el que muestra el Finder); si no es exacto, la única que lo contiene.
    func buscarApp(_ dicho: String) -> URL? {
        let fm = FileManager.default, quiero = plegar(dicho); if quiero.isEmpty { return nil }
        var todas: [(String, URL)] = []
        for base in ["/Applications", "/System/Applications", "/System/Applications/Utilities", "/Applications/Utilities", NSHomeDirectory() + "/Applications"] {
            for n in (try? fm.contentsOfDirectory(atPath: base)) ?? [] where n.hasSuffix(".app") {
                let u = URL(fileURLWithPath: base).appendingPathComponent(n), visible = fm.displayName(atPath: u.path)
                todas.append((plegar(String(n.dropLast(4))), u)); todas.append((plegar(visible.hasSuffix(".app") ? String(visible.dropLast(4)) : visible), u))
            }
        }
        if let e = todas.first(where: { $0.0 == quiero }) { return e.1 }
        let cerca = Set(todas.filter { $0.0.contains(quiero) }.map { $0.1 })
        return cerca.count == 1 ? cerca.first : nil
    }
    func accion(_ d: [String: Any], _ listo: @escaping (Bool, String) -> Void) {
        guard accionesOn else { listo(false, "las acciones en este Mac están apagadas (icono de las gafas → «Permitir acciones en este Mac»)"); return }
        let nombre = String(((d["nombre"] as? String) ?? "").prefix(80))
        switch (d["accion"] as? String) ?? "" {
        case "buscar_app" where prueba != nil:                    // solo en la autoprueba: busca sin abrir
            listo(buscarApp(nombre) != nil, buscarApp(nombre)?.lastPathComponent ?? "no encontrada")
        case "abrir_app":
            guard let u = buscarApp(nombre) else { listo(false, "no encontré una aplicación llamada «\(nombre)» (o hay varias parecidas)"); return }
            NSWorkspace.shared.openApplication(at: u, configuration: NSWorkspace.OpenConfiguration()) { _, e in listo(e == nil, e == nil ? "abrí \(u.deletingPathExtension().lastPathComponent)" : "no se pudo abrir \(u.deletingPathExtension().lastPathComponent)") }
        case "abrir_pagina":
            guard let t = d["direccion"] as? String, t.count <= 500, let u = URL(string: t), u.scheme == "https", let h = u.host, h.contains("."), u.user == nil else { listo(false, "solo se abren direcciones https de un sitio"); return }
            listo(NSWorkspace.shared.open(u), "abrí \(h) en el navegador")
        case "volumen":
            var guion: [String]
            if let n = (d["nivel"] as? NSNumber)?.intValue { guion = ["set volume output volume \(min(100, max(0, n)))", "set volume output muted false"] }
            else {
                switch (d["cambio"] as? String) ?? "" {
                case "subir": guion = ["set v to (output volume of (get volume settings)) + 12", "if v > 100 then set v to 100", "set volume output volume v", "set volume output muted false"]
                case "bajar": guion = ["set v to (output volume of (get volume settings)) - 12", "if v < 0 then set v to 0", "set volume output volume v"]
                case "silenciar": guion = ["set volume output muted true"]
                case "activar": guion = ["set volume output muted false"]
                default: listo(false, "ese cambio de volumen no existe"); return
                }
            }
            guion.append("set s to (get volume settings)"); guion.append("return ((output volume of s) as text) & \",\" & ((output muted of s) as text)")
            DispatchQueue.global().async {
                let (c, t) = self.correr("/usr/bin/osascript", guion.flatMap { ["-e", $0] }, segundos: 8), p = t.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ",")
                listo(c == 0, c == 0 ? (p.last == "true" ? "el sonido quedó en silencio" : "el volumen quedó en \(p.first ?? "?") de 100") : "no se pudo cambiar el volumen")
            }
        case "bloquear":
            DispatchQueue.global().async { let (c, _) = self.correr("/usr/bin/pmset", ["displaysleepnow"], segundos: 8); listo(c == 0, c == 0 ? "apagué la pantalla (queda bloqueada si tu Mac pide la clave al volver)" : "no se pudo apagar la pantalla") }
        case "buscar_archivo":                                     // por nombre, solo en las carpetas que Javier permitió
            let palabras = ((d["texto"] as? String) ?? "").split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init).filter { $0.count >= 2 }.prefix(5)
            guard !palabras.isEmpty else { listo(false, "faltan palabras del nombre"); return }
            let carpetas = carpetasBusqueda()
            guard !carpetas.isEmpty else { listo(false, "no hay carpetas permitidas para buscar (icono de las gafas → «Carpetas donde puede buscar archivos»)"); return }
            DispatchQueue.global().async {
                let hallados = self.buscarArchivos(Array(palabras), carpetas)
                DispatchQueue.main.async {
                    self.archivos = hallados.map { $0.0 }; self.archivosAt = Date()
                    let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
                    let lista = hallados.map { ["nombre": String($0.0.lastPathComponent.prefix(120)), "carpeta": String($0.2.prefix(80)), "fecha": f.string(from: $0.1)] }
                    let j = (try? JSONSerialization.data(withJSONObject: lista)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
                    listo(true, j)
                }
            }
        case "reunion":                                            // tomar nota de una reunión (transcribe dentro del Mac)
            guard reunionOn else { listo(false, "tomar nota de reuniones está apagado en este Mac (icono de las gafas)"); return }
            switch (d["op"] as? String) ?? "" {
            case "empezar": let r = empezarReunion((d["titulo"] as? String) ?? ""); listo(r.0, r.1)
            case "terminar": let r = terminarReunion(); listo(r.0, r.1)
            default: listo(true, reunion.map { "tomando nota desde hace \(max(1, Int(Date().timeIntervalSince($0.inicio) / 60))) min, \($0.lineas.count) frases" } ?? "no está tomando nota de ninguna reunión")
            }
        case "abrir_archivo":                                      // solo uno de la última lista (10 minutos)
            let n = (d["numero"] as? NSNumber)?.intValue ?? 0
            guard Date().timeIntervalSince(archivosAt) < 600, n >= 1, n <= archivos.count else { listo(false, "ese número no está en la última búsqueda (o ya pasó mucho tiempo): hay que buscar otra vez"); return }
            let u = archivos[n - 1]
            guard FileManager.default.fileExists(atPath: u.path), self.permitida(u) else { listo(false, "ese archivo ya no está ahí"); return }
            listo(NSWorkspace.shared.open(u), "abrí \(u.lastPathComponent.prefix(80))")
        case "portapapeles_leer":                                  // solo texto, y solo cuando Javier lo pide
            guard let t = NSPasteboard.general.string(forType: .string), !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { listo(false, "el portapapeles no tiene texto"); return }
            listo(true, String(t.prefix(8000)))
        case "portapapeles_poner":
            let t = String(((d["texto"] as? String) ?? "").prefix(8000))
            guard !t.isEmpty else { listo(false, "no llegó texto para copiar"); return }
            let p = NSPasteboard.general; p.clearContents()
            listo(p.setString(t, forType: .string), "quedó en el portapapeles")
        case "atajo":
            guard permitidos[nombre] != nil else { listo(false, "ese atajo no está permitido en este Mac"); return }
            let texto = String(((d["texto"] as? String) ?? "").prefix(2000))
            DispatchQueue.global().async {
                let tmp = FileManager.default.temporaryDirectory, sello = UUID().uuidString, entra = tmp.appendingPathComponent("javi-\(sello)-entrada.txt"), sale = tmp.appendingPathComponent("javi-\(sello)-salida.txt")
                var args = ["run", nombre, "--output-path", sale.path, "--output-type", "public.plain-text"]
                if !texto.isEmpty, (try? texto.write(to: entra, atomically: true, encoding: .utf8)) != nil { args += ["--input-path", entra.path] }
                let (c, t) = self.correr("/usr/bin/shortcuts", args, segundos: 60)
                let fuera = (try? String(contentsOf: sale, encoding: .utf8)) ?? ""
                try? FileManager.default.removeItem(at: entra); try? FileManager.default.removeItem(at: sale)
                listo(c == 0, c == 0 ? String(fuera.prefix(3000)) : "el atajo no terminó bien: \(String(t.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200)))")
            }
        default: listo(false, "esa acción no existe en este Mac")
        }
    }
    // Menú «Atajos que puede usar el avatar»: se arma al abrirlo con los atajos que hay en este Mac.
    let menuAtajos = NSMenu()
    func menuNeedsUpdate(_ menu: NSMenu) {
        guard menu === menuAtajos else { return }
        menu.removeAllItems()
        let todos = todosLosAtajos(), dados = permitidos
        if todos.isEmpty { menu.addItem(NSMenuItem(title: "No hay atajos en este Mac (se crean en la app Atajos)", action: nil, keyEquivalent: "")); return }
        for n in todos {
            let i = NSMenuItem(title: n, action: nil, keyEquivalent: ""), sub = NSMenu(); i.state = dados[n] != nil ? .on : .off
            let a = NSMenuItem(title: "Permitir al avatar", action: #selector(mAtajo(_:)), keyEquivalent: ""); a.target = self; a.representedObject = n; a.state = dados[n] != nil ? .on : .off
            let b = NSMenuItem(title: "Pedir mi «sí» antes de ejecutarlo", action: #selector(mAtajoSi(_:)), keyEquivalent: ""); b.target = self; b.representedObject = n; b.state = (dados[n] ?? true) ? .on : .off; b.isEnabled = dados[n] != nil
            sub.autoenablesItems = false; sub.addItem(a); sub.addItem(b); i.submenu = sub; menu.addItem(i)
        }
        // Un atajo permitido que ya no existe deja de estarlo.
        let vivos = dados.filter { todos.contains($0.key) }; if vivos.count != dados.count { permitidos = vivos; avisarCapacidades() }
    }
    @objc func mAtajo(_ s: NSMenuItem) { guard let n = s.representedObject as? String else { return }; var p = permitidos; if p[n] != nil { p[n] = nil } else { p[n] = true }; permitidos = p; avisarCapacidades() }
    @objc func mAtajoSi(_ s: NSMenuItem) { guard let n = s.representedObject as? String, let v = permitidos[n] else { return }; var p = permitidos; p[n] = !v; permitidos = p; avisarCapacidades() }
    @objc func mAcciones(_ s: NSMenuItem) { accionesOn.toggle(); avisarCapacidades() }
    @objc func mPantalla(_ s: NSMenuItem) { pantallaOn.toggle(); avisarCapacidades() }

    // ---------- elegir una zona de la pantalla ----------
    var selector: NSWindow?
    /// Oscurece esa pantalla y deja marcar un recuadro. Entrega el recuadro en puntos de la pantalla (origen arriba a la izquierda) o nil.
    func elegirZona(_ pantalla: NSScreen, _ listo: @escaping (NSRect?) -> Void) {
        selector?.orderOut(nil)
        let w = Ventana(contentRect: pantalla.frame, styleMask: .borderless, backing: .buffered, defer: false)
        w.isOpaque = false; w.backgroundColor = .clear; w.level = .screenSaver; w.hasShadow = false; w.isReleasedWhenClosed = false
        let v = SelectorZona(frame: NSRect(origin: .zero, size: pantalla.frame.size))
        var hecho = false
        let cerrar: (NSRect?) -> Void = { [weak self] r in
            if hecho { return }; hecho = true
            w.orderOut(nil); self?.selector = nil
            let z = r.map { NSRect(x: $0.minX, y: pantalla.frame.height - $0.maxY, width: $0.width, height: $0.height) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { listo(z) }   // que el velo ya no esté en pantalla al capturar
        }
        v.listo = cerrar; w.contentView = v; selector = w
        w.makeKeyAndOrderFront(nil); w.makeFirstResponder(v); NSApp.activate(ignoringOtherApps: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 40) { cerrar(nil) }
    }

    // ---------- «mira mi pantalla» ----------
    // UNA captura, solo cuando la página lo pide (y la página solo lo pide cuando Javier se lo dice al avatar): la pantalla
    // donde está el puntero, sin las ventanas de esta app, reducida y en JPEG. No se guarda en disco.
    var pantallaOn: Bool { get { prefs.object(forKey: "pantalla") as? Bool ?? true } set { prefs.set(newValue, forKey: "pantalla") } }
    func capturar(zona: Bool = false, _ listo: @escaping (Bool, String, String?) -> Void) {
        let fin: (Bool, String, String?) -> Void = { a, b, c in DispatchQueue.main.async { listo(a, b, c) } }
        guard accionesOn, pantallaOn else { fin(false, "ver la pantalla está apagado en este Mac (icono de las gafas → «Permitir ver mi pantalla»)", nil); return }
        guard #available(macOS 14.0, *) else { fin(false, "esta versión de macOS no permite la captura", nil); return }
        if !CGPreflightScreenCaptureAccess() {
            if prueba == nil { CGRequestScreenCaptureAccess() }   // muestra el aviso del sistema la primera vez
            fin(false, "falta el permiso de Grabación de pantalla para Javi: actívalo en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y audio del sistema, cierra Javi y vuelve a abrirla", nil); return
        }
        let punto = NSEvent.mouseLocation
        let pantalla = NSScreen.screens.first(where: { NSMouseInRect(punto, $0.frame, false) }) ?? NSScreen.main
        let numero = (pantalla?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
        // Solo una parte: Javier marca un recuadro sobre esa pantalla; si lo cancela (Esc, un clic sin arrastrar, 40 s) no se captura nada.
        if zona, let p = pantalla {
            elegirZona(p) { r in
                guard let r = r else { fin(false, "Javier no marcó ninguna zona (canceló o pasó el tiempo)", nil); return }
                let w = max(1, p.frame.width), h = max(1, p.frame.height)
                self.tomar(numero, NSRect(x: r.minX / w, y: r.minY / h, width: r.width / w, height: r.height / h), fin)
            }
            return
        }
        tomar(numero, nil, fin)
    }
    /// La parte de la imagen que cubre `f` (fracciones de 0 a 1, origen arriba a la izquierda). Se recorta aquí, con cuentas
    /// propias, en vez de pedirle la zona al sistema: así se puede probar sin el permiso de pantalla.
    /// Autoprueba del recorte con una imagen dibujada aquí: arriba a la izquierda rojo, arriba a la derecha verde, abajo azul.
    static func pruebaRecorte() -> String {
        let cs = CGColorSpaceCreateDeviceRGB(), info = CGImageAlphaInfo.premultipliedLast.rawValue
        guard let c = CGContext(data: nil, width: 200, height: 100, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: info) else { return "sin lienzo" }
        c.setFillColor(red: 0, green: 0, blue: 1, alpha: 1); c.fill(CGRect(x: 0, y: 0, width: 200, height: 50))        // el lienzo cuenta desde abajo
        c.setFillColor(red: 1, green: 0, blue: 0, alpha: 1); c.fill(CGRect(x: 0, y: 50, width: 100, height: 50))
        c.setFillColor(red: 0, green: 1, blue: 0, alpha: 1); c.fill(CGRect(x: 100, y: 50, width: 100, height: 50))
        guard let img = c.makeImage() else { return "sin imagen" }
        func color(_ f: CGRect) -> String {
            guard let r = recortar(img, f), let p = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: cs, bitmapInfo: info), let d = { p.draw(r, in: CGRect(x: 0, y: 0, width: 1, height: 1)); return p.data }() else { return "nada" }
            let b = d.bindMemory(to: UInt8.self, capacity: 4)
            return "\(r.width)x\(r.height):" + (b[0] > 200 ? "rojo" : b[1] > 200 ? "verde" : b[2] > 200 ? "azul" : "otro")
        }
        return [color(CGRect(x: 0, y: 0, width: 0.5, height: 0.5)), color(CGRect(x: 0.5, y: 0, width: 0.5, height: 0.5)), color(CGRect(x: 0, y: 0.5, width: 1, height: 0.5)), color(CGRect(x: 0.9, y: 0.9, width: 0.01, height: 0.01))].joined(separator: ",")
    }
    static func recortar(_ img: CGImage, _ f: CGRect) -> CGImage? {
        let w = CGFloat(img.width), h = CGFloat(img.height)
        let r = CGRect(x: f.minX * w, y: f.minY * h, width: f.width * w, height: f.height * h).integral.intersection(CGRect(x: 0, y: 0, width: w, height: h))
        guard r.width >= 4, r.height >= 4 else { return nil }
        return img.cropping(to: r)
    }
    /// `zona`: la parte de esa pantalla que Javier marcó, en fracciones (origen arriba a la izquierda); nil = la pantalla entera.
    @available(macOS 14.0, *)
    func tomar(_ numero: UInt32?, _ zona: NSRect?, _ fin: @escaping (Bool, String, String?) -> Void) {
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { contenido, error in
            guard let c = contenido, let d = c.displays.first(where: { $0.displayID == numero }) ?? c.displays.first else { fin(false, "no se pudo leer la pantalla (\(error?.localizedDescription ?? "sin detalle"))", nil); return }
            let propias = c.applications.filter { $0.bundleIdentifier == Bundle.main.bundleIdentifier }
            let filtro = SCContentFilter(display: d, excludingApplications: propias, exceptingWindows: [])
            let cfg = SCStreamConfiguration()
            cfg.showsCursor = false
            // Con zona, la pantalla se captura a más detalle (hasta el doble) para que el recorte quede de hasta 1.600 de ancho.
            let k = zona.map { min(2.0, 1600 / max(1, Double($0.width) * Double(d.width))) } ?? min(2.0, 1600 / max(1, Double(d.width)))
            let ancho = max(1, Int(Double(d.width) * k)); cfg.width = ancho; cfg.height = max(1, ancho * d.height / max(1, d.width))
            SCScreenshotManager.captureImage(contentFilter: filtro, configuration: cfg) { imagen, e in
                guard let entera = imagen else { fin(false, "no se pudo tomar la captura (\(e?.localizedDescription ?? "sin detalle"))", nil); return }
                // Si pidió solo una zona y no se puede recortar, no se manda nada: nunca la pantalla entera en su lugar.
                var img = entera
                if let z = zona { guard let c = App.recortar(entera, z) else { fin(false, "no se pudo recortar la zona marcada", nil); return }; img = c }
                let rep = NSBitmapImageRep(cgImage: img)
                for calidad in [0.6, 0.4, 0.25, 0.12] {
                    if let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: calidad]), jpg.count <= 850_000 { fin(true, "captura de \(img.width)×\(img.height)", jpg.base64EncodedString()); return }
                }
                fin(false, "la captura quedó demasiado pesada", nil)
            }
        }
    }

    // ---------- tecla global (⌥ Espacio) ----------
    // Con el registro de teclas de Carbon no hace falta el permiso de Accesibilidad (un monitor global de teclado sí lo pide).
    func registrarTecla() {
        var tipo = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, datos in
            if let d = datos { let a = Unmanaged<App>.fromOpaque(d).takeUnretainedValue(); DispatchQueue.main.async { a.alternar() } }
            return noErr
        }, 1, &tipo, Unmanaged.passUnretained(self).toOpaque(), nil)
        let id = EventHotKeyID(signature: OSType(0x4A415649), id: 1) // 'JAVI'
        teclaLista = RegisterEventHotKey(UInt32(kVK_Space), UInt32(optionKey), id, GetApplicationEventTarget(), 0, &tecla) == noErr
    }

    // ---------- barra de menús ----------
    func barraDeMenus() {
        estado = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let img = NSImage(systemSymbolName: "eyeglasses", accessibilityDescription: "Javi") { img.isTemplate = true; estado.button?.image = img } else { estado.button?.title = "Javi" }
        let m = NSMenu(); m.delegate = self
        func item(_ t: String, _ sel: Selector, tag: Int = 0) -> NSMenuItem { let i = NSMenuItem(title: t, action: sel, keyEquivalent: ""); i.target = self; i.tag = tag; return i }
        m.addItem(item("Mostrar u ocultar   ⌥ Espacio", #selector(mAlternar)))
        m.addItem(.separator())
        m.addItem(item("Chat escrito", #selector(mIr(_:)), tag: 1)); m.addItem(item("Resumen del día", #selector(mIr(_:)), tag: 2)); m.addItem(item("Panel del dueño", #selector(mIr(_:)), tag: 3))
        m.addItem(.separator())
        m.addItem(item("Solo el avatar", #selector(mModo(_:)), tag: 1)); m.addItem(item("Grande", #selector(mModo(_:)), tag: 2)); m.addItem(item("Pantalla completa", #selector(mModo(_:)), tag: 3)); m.addItem(item("Con ventana, en la esquina", #selector(mModo(_:)), tag: 4))
        let t = NSMenu(); ["Pequeño", "Mediano", "Grande"].enumerated().forEach { t.addItem(item($0.element, #selector(mTam(_:)), tag: $0.offset)) }
        let ti = NSMenuItem(title: "Tamaño del avatar", action: nil, keyEquivalent: ""); ti.submenu = t; m.addItem(ti)
        m.addItem(.separator())
        m.addItem(item("Permitir acciones en este Mac", #selector(mAcciones(_:))))
        m.addItem(item("Permitir ver mi pantalla cuando lo pido", #selector(mPantalla(_:))))
        m.addItem(item("Permitir tomar nota de reuniones", #selector(mReunionOn(_:)))); m.addItem(item("Terminar la reunión y hacer el acta", #selector(mReunionFin)))
        m.addItem(item("Probar si me oyes decir «Javi»…", #selector(mOido)))
        let ci = NSMenuItem(title: "Carpetas donde puede buscar archivos", action: nil, keyEquivalent: ""), cm = NSMenu()
        for par in App.carpetasBase { cm.addItem(item(par.0, #selector(mCarpeta(_:)))) }
        ci.submenu = cm; m.addItem(ci)
        let ai = NSMenuItem(title: "Atajos que puede usar el avatar", action: nil, keyEquivalent: ""); menuAtajos.delegate = self; ai.submenu = menuAtajos; m.addItem(ai)
        m.addItem(.separator())
        m.addItem(item("Llamarlo por su nombre («Javi…»)", #selector(mNombre(_:)))); m.addItem(item("Oírme también con el avatar oculto", #selector(mNombreOculto(_:)))); m.addItem(item("Saludarme al empezar el día (lunes a viernes)", #selector(mSaludo(_:))))
        m.addItem(item("Dejar pasar los clics por lo transparente", #selector(mAtravesar(_:))))
        m.addItem(item("Empezar a escuchar al llamarlo", #selector(mEscuchar(_:)))); m.addItem(item("Abrir al iniciar sesión", #selector(mLogin(_:))))
        m.addItem(.separator())
        m.addItem(NSMenuItem(title: "Salir de Javi", action: #selector(NSApplication.terminate(_:)), keyEquivalent: ""))
        estado.menu = m
    }
    @objc func mAlternar() { alternar() }
    @objc func mEscuchar(_ s: NSMenuItem) { escuchar.toggle() }
    /// Abrir al iniciar sesión (macOS 13+). Si el sistema no lo permite, se dice y se abre el ajuste para hacerlo a mano.
    @objc func mLogin(_ s: NSMenuItem) {
        do { if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() } }
        catch {
            let a = NSAlert(); a.messageText = "No se pudo cambiar el arranque al iniciar sesión"; a.informativeText = "\(error.localizedDescription)\n\nPuedes agregarla a mano en Ajustes del Sistema → General → Ítems de inicio."
            a.addButton(withTitle: "Abrir ajustes"); a.addButton(withTitle: "Cerrar")
            if a.runModal() == .alertFirstButtonReturn { SMAppService.openSystemSettingsLoginItems() }
        }
    }

    // Cerrar la ventana termina la conversación: la página se descarga para que el micrófono no quede abierto a escondidas.
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        recordar(); window.orderOut(nil); cargada = false; conversacionViva = false; ajustarEscucha()
        web.loadHTMLString("<body style='background:#101418'></body>", baseURL: nil)
        return false
    }

    // ---------- tamaños ----------
    func marcoInicial(_ m: Modo) -> NSRect {
        let v = (window.screen ?? NSScreen.main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        if m == .flotante { let z = TAMANOS[tam]; return NSRect(x: v.maxX - z.width - 24, y: v.minY + 24, width: z.width, height: z.height) }
        if m == .esquina { return NSRect(x: v.maxX - 340 - 16, y: v.minY + 16, width: 340, height: 430) }
        let w = min(1180, v.width - 80), h = min(760, v.height - 80)
        return NSRect(x: v.midX - w / 2, y: v.midY - h / 2, width: w, height: h)
    }
    // Tarjeta al lado del avatar flotante: la ventana se ensancha hacia donde haya sitio y la página acomoda la cabeza.
    // Clics que atraviesan la parte transparente del avatar flotante. Una ventana que ignora el ratón no recibe sus
    // movimientos, así que se mira dónde está el puntero unas veinte veces por segundo (no pide ningún permiso).
    var zonas: [NSRect] = []                                     // en puntos de la página, origen arriba a la izquierda
    var atravesar: Bool { get { prefs.object(forKey: "atravesar") as? Bool ?? true } set { prefs.set(newValue, forKey: "atravesar") } }
    // ---------- llamarlo por su nombre, sin gasto ----------
    // Con el interruptor encendido y el avatar a la vista, el Mac oye por sí solo (reconocimiento de Apple en el
    // dispositivo: no sale audio). Al oír «Javi…» le pasa a la página lo que vino después, ya en texto. Mientras hay
    // conversación abierta deja de oír (si no, se oiría a sí mismo); al cerrarse, vuelve.
    var escucha: Oido?
    var llamadoPrueba = ""
    var conversacionViva = false
    var escuchaPausa = Date.distantPast
    var llamados = 0
    func ajustarEscucha() {
        // A la vista, con la página cargada; u oculto, si Javier encendió «oírme también con el avatar oculto».
        let donde = (visible && cargada) || (nombreOculto && !visible)
        let enReunion = reunion != nil                             // tomando nota: oye siempre, esté o no a la vista el avatar
        let quiere = (enReunion || (nombre && donde && Date() > escuchaPausa)) && !conversacionViva && oidoPanel == nil && prueba == nil
        if quiere, escucha == nil {
            let o = Oido(); escucha = o
            o.alOir = { [weak self] t, orden, fin in
                guard let self = self, fin, self.escucha === o else { return }
                if self.reunion != nil { self.reunionOye(t, orden); return }   // en una reunión todo se anota; el nombre solo sirve para terminarla
                guard let orden = orden else { return }
                self.llamar(orden)
            }
            o.empezar()
        } else if !quiere, let o = escucha { o.parar(); escucha = nil }
    }
    var ocultoPrueba = ""
    var zonaPrueba = ""
    func llamar(_ orden: String) {
        llamados += 1
        escucha?.parar(); escucha = nil; escuchaPausa = Date().addingTimeInterval(6)   // margen para que la página abra la conversación
        if visible && cargada { pasarOrden(orden); return }
        // Estaba oculto: aparece sin quitarle el foco a lo que Javier esté haciendo, carga la página y, al estar lista, le pasa
        // la orden. Cuando la conversación termina se vuelve a ocultar (si Javier no lo tocó mientras tanto).
        ordenPendiente = String(orden.prefix(300)); aparecioSolo = true; fueViva = false; escuchaPausa = Date().addingTimeInterval(15)
        if window.isMiniaturized { window.deminiaturize(nil) }
        if !cargada { ir("/") } else { entregarPendiente() }
        window.orderFrontRegardless()
        DispatchQueue.main.asyncAfter(deadline: .now() + 45) { [weak self] in guard let s = self, s.aparecioSolo, !s.fueViva, !s.conversacionViva else { return }; s.ocultarSolo() }  // no llegó a abrir conversación
    }
    var ordenPendiente: String?
    var aparecioSolo = false, fueViva = false
    func pasarOrden(_ orden: String) {
        guard cargada, let j = try? JSONSerialization.data(withJSONObject: [String(orden.prefix(300))]), let t = String(data: j, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.__javiLlamado ? window.__javiLlamado(\(t)[0]) : ''", completionHandler: nil)
    }
    func entregarPendiente() {
        guard let o = ordenPendiente else { return }                  // "" = solo abrir la conversación (saludo del día)
        ordenPendiente = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.pasarOrden(o) }   // la página termina de armarse
    }
    func ocultarSolo() { guard aparecioSolo, visible else { aparecioSolo = false; return }; aparecioSolo = false; _ = windowShouldClose(window) }
    /// También con el avatar oculto (aparece al llamarlo y se vuelve a guardar). Apagado de fábrica.
    var nombreOculto: Bool { get { prefs.object(forKey: "nombre.oculto") as? Bool ?? false } set { prefs.set(newValue, forKey: "nombre.oculto") } }
    @objc func mNombreOculto(_ s: NSMenuItem) { nombreOculto.toggle(); ajustarEscucha() }

    // ---------- modo reunión ----------
    // «Javi, toma nota de esta reunión»: el Mac transcribe lo que se oye, dentro del computador, y lo guarda solo en memoria.
    // Al terminar («Javi, termina la reunión», el menú, tres horas o el tope de texto) la página del dueño entrega el texto
    // al servidor, que redacta el acta; aquí se borra. Mientras dura, el icono de la barra dice «● Reunión».
    struct Reunion { var titulo: String; let inicio: Date; var lineas: [String]; var chars: Int }
    var reunion: Reunion?
    var reunionPendiente: [String: Any]?
    var reunionOn: Bool { get { prefs.object(forKey: "reunion") as? Bool ?? true } set { prefs.set(newValue, forKey: "reunion") } }
    @objc func mReunionOn(_ s: NSMenuItem) { reunionOn.toggle(); avisarCapacidades() }
    @objc func mReunionFin() { _ = terminarReunion() }
    /// ¿La frase dicha después de «Javi» pide terminar la reunión?
    static func pideTerminar(_ orden: String) -> Bool {
        let t = orden.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()
        return t.contains("reunion") && ["termin", "acab", "cierr", "finaliz", "fin de"].contains { t.contains($0) }
    }
    func empezarReunion(_ titulo: String) -> (Bool, String) {
        if reunion != nil { return (true, "ya estaba tomando nota") }
        if prueba == nil {
            guard let r = SFSpeechRecognizer(locale: Locale(identifier: Oido.idioma)), r.supportsOnDeviceRecognition else { return (false, "este Mac no puede transcribir en español sin internet") }
            let st = SFSpeechRecognizer.authorizationStatus()
            if st == .denied || st == .restricted { return (false, "falta el permiso de Reconocimiento de voz para Javi (Ajustes del Sistema → Privacidad y seguridad)") }
        }
        reunion = Reunion(titulo: String(titulo.prefix(100)), inicio: Date(), lineas: [], chars: 0)
        estado.button?.title = " ● Reunión"
        ajustarEscucha()
        return (true, "queda tomando nota; el icono de la barra dice «Reunión»")
    }
    func reunionOye(_ texto: String, _ orden: String?) {
        guard var r = reunion else { return }
        if let o = orden, App.pideTerminar(o) { _ = terminarReunion(); return }
        let linea = texto.trimmingCharacters(in: .whitespacesAndNewlines); guard !linea.isEmpty else { return }
        r.lineas.append(linea); r.chars += linea.count + 1; reunion = r
        if r.chars >= 78_000 || Date().timeIntervalSince(r.inicio) > 3 * 3600 { _ = terminarReunion() }   // tope de lo que el servidor recibe
    }
    func terminarReunion() -> (Bool, String) {
        guard let r = reunion else { return (false, "no estaba tomando nota de ninguna reunión") }
        reunion = nil; estado.button?.title = ""; ajustarEscucha()
        let minutos = max(1, Int(Date().timeIntervalSince(r.inicio) / 60))
        guard r.chars >= 200 else { return (true, "duró \(minutos) min pero casi no se oyó nada: no hay de qué hacer un acta") }
        reunionPendiente = ["titulo": r.titulo, "minutos": minutos, "texto": r.lineas.joined(separator: "\n")]
        entregarReunion()
        return (true, "\(minutos) min, \(r.lineas.count) frases")
    }
    /// La transcripción sale por la página del dueño (que tiene su sesión). Si no se puede, se guarda en memoria y se reintenta al cargar la página.
    func entregarReunion() {
        guard let p = reunionPendiente else { return }
        if !cargada { ir("/"); window.orderFrontRegardless(); return }
        web.callAsyncJavaScript("return window.__javiReunion ? await window.__javiReunion(p) : 'sin página'", arguments: ["p": p], in: nil, in: .page) { [weak self] res in
            guard let self = self else { return }
            var r = "error"; if case .success(let v) = res { r = (v as? String) ?? "error" }
            self.reunionEntrega = r
            if r == "ok" || r == "corta" { self.reunionPendiente = nil; return }
            guard self.prueba == nil else { return }
            let c = UNMutableNotificationContent(); c.title = "No pude entregar la reunión"; c.body = "La transcripción sigue en este Mac. Abre el avatar con tu dispositivo de dueño y se envía sola."
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "reunion", content: c, trigger: nil))
        }
    }
    var reunionEntrega = ""

    // ---------- saludo al empezar el día ----------
    // La primera vez que Javier usa el Mac en la mañana de un día hábil, el avatar aparece y abre la conversación (si es la
    // primera del día, el servidor le cuenta el resumen). No se mira ningún «desbloqueo»: se mira que la sesión no esté
    // bloqueada y que haya tocado el teclado o el ratón hace un momento. Una vez al día. Apagado de fábrica.
    var saludo: Bool { get { prefs.object(forKey: "saludo") as? Bool ?? false } set { prefs.set(newValue, forKey: "saludo") } }
    @objc func mSaludo(_ s: NSMenuItem) { saludo.toggle() }
    /// ¿Toca saludar? `dia` 1 = domingo … 7 = sábado; `inactivo` = segundos desde la última tecla o movimiento.
    static func tocaSaludo(on: Bool, hora: Int, dia: Int, hoy: String, ultimo: String, inactivo: Double, bloqueada: Bool, ocupado: Bool) -> Bool {
        on && !ocupado && !bloqueada && hoy != ultimo && (2...6).contains(dia) && hora >= 6 && hora < 12 && inactivo < 20
    }
    func revisarSaludo() {
        guard saludo, prueba == nil, oyenteVivo else { return }           // solo en un Mac registrado como dispositivo del dueño
        let ahora = Date(), cal = Calendar.current, f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
        let hoy = f.string(from: ahora)
        let sesion = CGSessionCopyCurrentDictionary() as? [String: Any]
        let bloqueada = (sesion?["CGSSessionScreenIsLocked"] as? Bool) == true || (sesion?["kCGSSessionOnConsoleKey"] as? Bool) == false
        let inactivo = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
        guard App.tocaSaludo(on: true, hora: cal.component(.hour, from: ahora), dia: cal.component(.weekday, from: ahora), hoy: hoy, ultimo: prefs.string(forKey: "saludo.dia") ?? "", inactivo: inactivo, bloqueada: bloqueada, ocupado: conversacionViva || ordenPendiente != nil) else { return }
        prefs.set(hoy, forKey: "saludo.dia")                               // se anota antes: pase lo que pase, una vez al día
        escucha?.parar(); escucha = nil; escuchaPausa = Date().addingTimeInterval(15)
        if visible && cargada { pasarOrden(""); return }
        ordenPendiente = ""; aparecioSolo = false                          // se queda a la vista con el resumen
        if window.isMiniaturized { window.deminiaturize(nil) }
        if !cargada { ir("/") } else { entregarPendiente() }
        window.orderFrontRegardless()
    }
    /// «Llamarlo por su nombre»: apagado de fábrica.
    var nombre: Bool { get { prefs.object(forKey: "nombre") as? Bool ?? false } set { prefs.set(newValue, forKey: "nombre") } }
    var vigia: Timer?
    func enZona(_ x: CGFloat, _ y: CGFloat) -> Bool { zonas.contains { $0.insetBy(dx: -2, dy: -2).contains(NSPoint(x: x, y: y)) } }
    func revisarPuntero() {
        guard modo == .flotante, atravesar, visible, !zonas.isEmpty, !window.styleMask.contains(.fullScreen) else {
            if window.ignoresMouseEvents { window.ignoresMouseEvents = false }
            return
        }
        if NSEvent.pressedMouseButtons != 0 { return }           // a mitad de un arrastre no se cambia nada
        let p = NSEvent.mouseLocation, f = window.frame
        let fuera = !enZona(p.x - f.minX, f.maxY - p.y)
        if window.ignoresMouseEvents != fuera { window.ignoresMouseEvents = fuera }
    }
    func vigilarPuntero() {
        guard vigia == nil else { return }
        let t = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in self?.revisarPuntero() }
        RunLoop.main.add(t, forMode: .common); vigia = t
        let sal = Timer(timeInterval: 15, repeats: true) { [weak self] _ in self?.revisarSaludo() }
        RunLoop.main.add(sal, forMode: .common)
        let e = Timer(timeInterval: 2, repeats: true) { [weak self] _ in self?.ajustarEscucha() }   // ventana cerrada o mostrada, pausa vencida…
        RunLoop.main.add(e, forMode: .common)
    }
    @objc func mAtravesar(_ s: NSMenuItem) { atravesar.toggle(); revisarPuntero() }
    @objc func mNombre(_ s: NSMenuItem) {
        nombre.toggle(); guiones()
        if cargada { conversacionViva = false; web.reload() }      // la página nace otra vez con (o sin) la marca
        ajustarEscucha()
    }
    // ---------- prueba del oído local ----------
    // Una ventanita que muestra lo que el Mac reconoce por sí solo (sin enviar audio) y si oyó el nombre. Solo para medir
    // qué tan bien lo oye antes de construir el «Javi…» sin gasto; no abre conversaciones ni guarda lo que oye.
    var oido: Oido?
    var oidoPanel: NSPanel?
    var oidoVeces = 0
    @objc func mOido() {
        if let p = oidoPanel { p.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return }
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 460, height: 230), styleMask: [.titled, .closable, .utilityWindow], backing: .buffered, defer: false)
        p.title = "Prueba: ¿te oigo decir «Javi»?"; p.isFloatingPanel = true; p.isReleasedWhenClosed = false; p.center()
        func texto(_ y: CGFloat, _ alto: CGFloat, _ tam: CGFloat, _ negrita: Bool = false) -> NSTextField {
            let t = NSTextField(wrappingLabelWithString: ""); t.frame = NSRect(x: 16, y: y, width: 428, height: alto)
            t.font = negrita ? .boldSystemFont(ofSize: tam) : .systemFont(ofSize: tam); p.contentView?.addSubview(t); return t
        }
        let estado = texto(178, 40, 12), oyendo = texto(96, 76, 15), llamado = texto(34, 56, 14, true), cuenta = texto(8, 20, 11)
        estado.textColor = .secondaryLabelColor; cuenta.textColor = .secondaryLabelColor
        estado.stringValue = "Preparando…"; cuenta.stringValue = "Nada de lo que oye esta prueba sale de tu Mac."
        oidoVeces = 0
        let o = Oido(); oido = o; oidoPanel = p
        o.alEstado = { estado.stringValue = $0 }
        o.alOir = { [weak self] t, orden, fin in
            guard let self = self else { return }
            oyendo.stringValue = "Oigo: " + String(t.suffix(160))
            if let orden = orden, fin {
                self.oidoVeces += 1
                llamado.stringValue = "✅ Te oí llamarme (\(self.oidoVeces)). Orden: «" + (orden.isEmpty ? "solo el nombre" : String(orden.prefix(120))) + "»"
            }
        }
        NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: p, queue: .main) { [weak self] _ in self?.oido?.parar(); self?.oido = nil; self?.oidoPanel = nil }
        p.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
        o.empezar()
    }
    var tarjetaLado: String?
    var ultimoAviso = ""
    let tarjetaAncho: CGFloat = 240
    func ponerTarjeta() {
        guard modo == .flotante, tarjetaLado == nil else { return }
        var f = window.frame
        let v = (window.screen ?? NSScreen.main)?.visibleFrame ?? f
        let lado = f.minX - tarjetaAncho >= v.minX ? "izq" : "der"
        if lado == "izq" { f.origin.x -= tarjetaAncho }
        f.size.width += tarjetaAncho
        tarjetaLado = lado; window.setFrame(f, display: true)
        web.evaluateJavaScript("window.__javiTarjeta && window.__javiTarjeta('\(lado)')")
    }
    func quitarTarjeta() {
        guard let lado = tarjetaLado else { return }
        tarjetaLado = nil
        var f = window.frame
        if lado == "izq" { f.origin.x += tarjetaAncho }
        f.size.width = max(160, f.size.width - tarjetaAncho)
        if modo == .flotante { window.setFrame(f, display: true) }
        if cargada { web.evaluateJavaScript("window.__javiTarjeta && window.__javiTarjeta('')") }
    }
    func recordar() {
        quitarTarjeta()                                            // la posición que se recuerda es la del avatar solo
        if modo == .completa || window.styleMask.contains(.fullScreen) { return }
        // Del flotante se recuerda la esquina inferior derecha: al cambiar de tamaño crece hacia arriba y a la izquierda.
        if modo == .flotante { prefs.set(NSStringFromPoint(NSPoint(x: window.frame.maxX, y: window.frame.minY)), forKey: "flotante.ancla") }
        else { prefs.set(NSStringFromRect(window.frame), forKey: "marco.\(modo.rawValue)") }
    }
    /// Los guiones que se inyectan al empezar cada página; el modo flotante va ahí para que la página nazca sin fondo.
    func guiones() {
        let c = web.configuration.userContentController; c.removeAllUserScripts()
        c.addUserScript(WKUserScript(source: guionBase + (modo == .flotante ? "document.documentElement.classList.add('flotante');" : "") + (nombre ? "window.__javiNombre = true;" : ""), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if !guionMic.isEmpty { c.addUserScript(WKUserScript(source: guionMic, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
    }
    /// Con marco y fondo (ventana normal) o sin nada alrededor (solo el avatar).
    func vestir(_ m: Modo) {
        let sola = m == .flotante
        if sola != (window.styleMask == .borderless) { window.styleMask = sola ? .borderless : CON_MARCO; window.contentView = web }
        window.isOpaque = !sola; window.backgroundColor = sola ? .clear : fondo; window.hasShadow = !sola
        window.minSize = sola ? NSSize(width: 160, height: 200) : NSSize(width: 300, height: 320)
        if !sola { window.title = "Javi"; window.titlebarAppearsTransparent = true }
        guiones()
        if cargada { web.evaluateJavaScript("window.__javiFlotante && window.__javiFlotante(\(sola))") }
    }
    func aplicar(_ m: Modo, guardar: Bool = true) {
        if guardar { recordar() }
        if window.styleMask.contains(.fullScreen) {                 // primero hay que salir de pantalla completa
            if m == .completa { return }
            pendiente = m; window.toggleFullScreen(nil); return
        }
        modo = m; prefs.set(m.rawValue, forKey: "modo")
        vestir(m)
        if m == .completa {
            window.level = .normal; window.collectionBehavior = [.fullScreenPrimary]
            window.toggleFullScreen(nil); return
        }
        // En la esquina queda encima de las demás ventanas y en todos los escritorios; en grande es una ventana normal.
        let flota = (m == .esquina || m == .flotante) && encima
        window.level = flota ? .floating : .normal
        window.collectionBehavior = flota ? [.canJoinAllSpaces, .fullScreenAuxiliary] : [.fullScreenPrimary]
        var marco = marcoInicial(m)
        if m == .flotante, let s = prefs.string(forKey: "flotante.ancla") {
            let a = NSPointFromString(s), r = NSRect(x: a.x - marco.width, y: a.y, width: marco.width, height: marco.height)
            if NSScreen.screens.contains(where: { $0.visibleFrame.intersects(r) }) { marco = r }
        } else if let s = prefs.string(forKey: "marco.\(m.rawValue)") { let r = NSRectFromString(s); if r.width >= 300, r.height >= 320, NSScreen.screens.contains(where: { $0.visibleFrame.intersects(r) }) { marco = r } }
        window.setFrame(marco, display: true, animate: window.isVisible && m != .flotante)
    }
    func windowDidExitFullScreen(_ note: Notification) { let m = pendiente ?? .grande; pendiente = nil; modo = .grande; aplicar(m, guardar: false) }
    func windowDidEnterFullScreen(_ note: Notification) { modo = .completa; prefs.set(Modo.completa.rawValue, forKey: "modo") }
    func applicationWillTerminate(_ note: Notification) { recordar() }

    // ---------- menú ----------
    func menu() -> NSMenu {
        let barra = NSMenu()
        func sub(_ titulo: String, _ items: [NSMenuItem]) { let m = NSMenu(title: titulo); items.forEach { m.addItem($0) }; let i = NSMenuItem(); i.submenu = m; barra.addItem(i) }
        func item(_ t: String, _ sel: Selector, _ tecla: String = "", tag: Int = 0) -> NSMenuItem { let i = NSMenuItem(title: t, action: sel, keyEquivalent: tecla); i.tag = tag; if sel.description.hasPrefix("m") { i.target = self }; return i }
        sub("Javi", [item("Acerca de Javi", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
                     item("Ocultar Javi", #selector(NSApplication.hide(_:)), "h"), .separator(), item("Salir de Javi", #selector(NSApplication.terminate(_:)), "q")])
        sub("Edición", [item("Deshacer", Selector(("undo:")), "z"), item("Rehacer", Selector(("redo:")), "Z"), .separator(),
                        item("Cortar", #selector(NSText.cut(_:)), "x"), item("Copiar", #selector(NSText.copy(_:)), "c"), item("Pegar", #selector(NSText.paste(_:)), "v"), item("Seleccionar todo", #selector(NSText.selectAll(_:)), "a")])
        sub("Ir", [item("Avatar", #selector(mIr(_:)), "0", tag: 0), item("Chat escrito", #selector(mIr(_:)), "j", tag: 1), item("Resumen del día", #selector(mIr(_:)), "d", tag: 2),
                   item("Panel del dueño", #selector(mIr(_:)), "p", tag: 3), .separator(), item("Avatar con medidor de audio", #selector(mIr(_:)), "", tag: 4), item("Recargar", #selector(mRecargar), "r")])
        sub("Ventana", [item("Solo el avatar", #selector(mModo(_:)), "1", tag: 1), item("Grande", #selector(mModo(_:)), "2", tag: 2), item("Pantalla completa", #selector(mModo(_:)), "3", tag: 3),
                        item("Con ventana, en la esquina", #selector(mModo(_:)), "4", tag: 4), .separator(),
                        item("Avatar pequeño", #selector(mTam(_:)), tag: 0), item("Avatar mediano", #selector(mTam(_:)), tag: 1), item("Avatar grande", #selector(mTam(_:)), tag: 2), .separator(),
                        item("Siempre encima (solo el avatar y en la esquina)", #selector(mEncima(_:))), .separator(),
                        item("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Cerrar", #selector(NSWindow.performClose(_:)), "w")])
        return barra
    }
    /// El chat, el resumen, el panel y el medidor necesitan ventana: desde el avatar solo (o la esquina, para el medidor) se pasa a «Grande».
    @objc func mIr(_ s: NSMenuItem) { if s.tag == 4 || (s.tag > 0 && modo == .flotante) { aplicar(.grande) }; mostrar(["/", "/?abrir=chat", "/?abrir=resumen", "/dueno.html", "/?diag=1"][s.tag]) }
    @objc func mTam(_ s: NSMenuItem) { if modo == .flotante { recordar() }; tam = s.tag; aplicar(.flotante, guardar: false); mostrar() }
    @objc func mRecargar() { if cargada { web.reload() } else { mostrar() } }
    @objc func mModo(_ s: NSMenuItem) { aplicar(MODOS[s.tag - 1]); mostrar() }
    @objc func mEncima(_ s: NSMenuItem) { encima.toggle(); if modo == .esquina || modo == .flotante { aplicar(modo) } }
    func validateMenuItem(_ i: NSMenuItem) -> Bool {
        if i.action == #selector(mModo(_:)) { i.state = MODOS[i.tag - 1] == modo ? .on : .off }
        if i.action == #selector(mTam(_:)) { i.state = modo == .flotante && i.tag == tam ? .on : .off }
        if i.action == #selector(mEncima(_:)) { i.state = encima ? .on : .off }
        if i.action == #selector(mEscuchar(_:)) { i.state = escuchar ? .on : .off }
        if i.action == #selector(mNombre(_:)) { i.state = nombre ? .on : .off }
        if i.action == #selector(mCarpeta(_:)) { i.state = carpetaOn(i.title) ? .on : .off; return accionesOn }
        if i.action == #selector(mReunionOn(_:)) { i.state = reunionOn ? .on : .off; return accionesOn }
        if i.action == #selector(mReunionFin) { return reunion != nil }
        if i.action == #selector(mSaludo(_:)) { i.state = saludo ? .on : .off }
        if i.action == #selector(mNombreOculto(_:)) { i.state = nombreOculto ? .on : .off; return nombre }
        if i.action == #selector(mAtravesar(_:)) { i.state = atravesar ? .on : .off }
        if i.action == #selector(mAcciones(_:)) { i.state = accionesOn ? .on : .off }
        if i.action == #selector(mPantalla(_:)) { i.state = pantallaOn ? .on : .off; return accionesOn }
        if i.action == #selector(mLogin(_:)) { i.state = SMAppService.mainApp.status == .enabled ? .on : .off }
        if i.action == #selector(mAlternar) { i.title = teclaLista ? "Mostrar u ocultar   ⌥ Espacio" : "Mostrar u ocultar (la tecla ⌥ Espacio está ocupada)" }
        return true
    }

    // ---------- la página ----------
    func propio(_ url: URL?) -> Bool { guard let u = url else { return false }; return u.scheme == home.scheme && u.host == home.host && u.port == home.port }
    /// Solo se navega dentro del sitio del avatar; cualquier otro enlace se abre en el navegador del sistema.
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.targetFrame?.isMainFrame == false || url?.scheme == "about" || propio(url) { decisionHandler(.allow); return }
        if let u = url, ["http", "https", "mailto", "tel"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        decisionHandler(.cancel)
    }
    /// Un enlace que pide ventana nueva (carátula de Spotify, «abrir en…»): al navegador del sistema, o aquí si es del sitio.
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url { if propio(u) { w.load(URLRequest(url: u)) } else if ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) } }
        return nil
    }
    /// Micrófono y cámara: solo para el sitio del avatar (además, el Mac pregunta la primera vez).
    @available(macOS 12.0, *)
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        // El puerto llega como 0 o como el puerto por defecto del esquema, según la versión de WebKit: valen los dos.
        let porDefecto = home.scheme == "https" ? 443 : 80, puerto = home.port ?? porDefecto
        let ok = frame.isMainFrame && origin.protocol == home.scheme && origin.host == home.host && (origin.port == puerto || (origin.port == 0 && puerto == porDefecto))
        ultimoPermiso = "\(origin.protocol)://\(origin.host):\(origin.port) principal=\(frame.isMainFrame) → \(ok ? "concedido" : "negado")"
        guard ok else { decisionHandler(.deny); return }
        // El permiso del Mac lo pide la APP (no la página): sin él, la captura llega en silencio. Se pide lo que haga falta.
        let medios: [AVMediaType] = type == .camera ? [.video] : type == .microphone ? [.audio] : [.audio, .video]
        permisoDelMac(medios) { dado in
            self.ultimoPermiso += dado ? " · el Mac lo permite" : " · el Mac lo niega"
            if !dado { self.avisarPermiso(medios.contains(.audio) ? "el micrófono" : "la cámara") }
            decisionHandler(dado ? .grant : .deny)
        }
    }
    func permisoDelMac(_ medios: [AVMediaType], _ listo: @escaping (Bool) -> Void) {
        guard let m = medios.first else { listo(true); return }
        let sigue = { (ok: Bool) in if ok { self.permisoDelMac(Array(medios.dropFirst()), listo) } else { listo(false) } }
        switch AVCaptureDevice.authorizationStatus(for: m) {
        case .authorized: sigue(true)
        case .notDetermined: AVCaptureDevice.requestAccess(for: m) { ok in DispatchQueue.main.async { sigue(ok) } }
        default: sigue(false)
        }
    }
    func avisarPermiso(_ que: String) {
        if prueba != nil { return }
        let a = NSAlert(); a.messageText = "Javi no tiene permiso para usar \(que)"; a.informativeText = "Actívalo en Ajustes del Sistema → Privacidad y seguridad, y vuelve a abrir Javi."
        a.addButton(withTitle: "Abrir ajustes"); a.addButton(withTitle: "Cerrar")
        if a.runModal() == .alertFirstButtonReturn, let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") { NSWorkspace.shared.open(u) }
    }
    /// El clip del chat (adjuntar archivos).
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel(); panel.allowsMultipleSelection = p.allowsMultipleSelection; panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { r in completionHandler(r == .OK ? panel.urls : nil) }
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) {
        let e = error as NSError
        if w !== web || (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || e.code == 102 { return } // una carga reemplazada por otra no es un fallo
        ultimoError = "\(e.domain) \(e.code): \(e.localizedDescription)"
        let html = "<body style='margin:0;height:100vh;display:grid;place-items:center;background:#101418;color:#f2f4f7;font:15px -apple-system'><div style='text-align:center;padding:24px'><p>No pude abrir el avatar.</p><p style='color:#9aa5b1'>Revisa la conexión y pulsa ⌘R.</p><p style='color:#5f6b78;font-size:11px'>\(e.localizedDescription.replacingOccurrences(of: "<", with: ""))</p></div></body>"
        w.loadHTMLString(html, baseURL: nil); cargada = false
    }

    // ---------- autoprueba (solo con --prueba <carpeta>): deja una foto de la ventana y su estado, y sale ----------
    func autoprueba(_ carpeta: String) {
        // Antes de la foto: se simula arrastrar el avatar 30 a la derecha y 20 hacia abajo, para ver que la ventana lo sigue.
        let antes = window.frame.origin
        web.evaluateJavaScript("(() => { const ev = (t, x, y) => document.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, screenX: x, screenY: y })); ev('pointerdown', 500, 500); ev('pointermove', 510, 505); ev('pointermove', 530, 520); ev('pointerup', 530, 520); })()")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            let o = self.window.frame.origin; self.arrastre = "\(Int(o.x - antes.x)),\(Int(o.y - antes.y))"
            if ProcessInfo.processInfo.environment["JAVI_PRUEBA_REUNION2"] != nil {
                // Sin micrófono: se empieza, se le «dicen» frases como las entregaría el oído, y se termina por voz.
                var paso = "empezar=\(self.empezarReunion("Prueba").0) icono=\(self.estado.button?.title ?? "")"
                for i in 1...12 { self.reunionOye("Esta es la frase número \(i) de la reunión de prueba, con un acuerdo sobre el punto \(i).", nil) }
                self.reunionOye("Javi cómo vas con eso", "cómo vas con eso")           // lo nombran sin pedir terminar: se anota y sigue
                paso += " · frases=\(self.reunion?.lineas.count ?? -1) termina=\(App.pideTerminar("termina la reunión por favor")),\(App.pideTerminar("qué hora es")),\(App.pideTerminar("ya acabamos la reunión"))"
                self.reunionOye("Javi termina la reunión", "termina la reunión")
                let t = (self.reunionPendiente?["texto"] as? String) ?? ""
                paso += " · activa=\(self.reunion != nil) icono=«\(self.estado.button?.title ?? "")» pendiente=\(t.count) caracteres, \(t.components(separatedBy: "\n").count) líneas, sin la orden=\(!t.contains("termina la reunión"))"
                DispatchQueue.main.asyncAfter(deadline: .now() + 4) { self.zonaPrueba = paso + " · entrega=\(self.reunionEntrega) sigue pendiente=\(self.reunionPendiente != nil)"; self.autoprueba2(carpeta) }
                return
            }
            if let audio = ProcessInfo.processInfo.environment["JAVI_PRUEBA_REUNION"] {
                Oido.probarArchivo(audio) { r in DispatchQueue.main.async { self.zonaPrueba = r; self.autoprueba2(carpeta) } }
                return
            }
            if ProcessInfo.processInfo.environment["JAVI_PRUEBA_ZONA"] != nil, let p = NSScreen.main {
                // El velo aparece, se «marca» un recuadro como lo haría el ratón y debe llegar en puntos de la pantalla; luego uno cancelado.
                self.elegirZona(p) { r in
                    self.zonaPrueba = r.map { "x=\(Int($0.minX)) y=\(Int($0.minY)) \(Int($0.width))×\(Int($0.height)) de \(Int(p.frame.width))×\(Int(p.frame.height))" } ?? "cancelada"
                    self.elegirZona(p) { r2 in
                        self.zonaPrueba += " · chica=\(r2 == nil ? "cancelada" : "aceptada") · velo=\(self.selector == nil ? "quitado" : "sigue")"
                        // Si este Mac ya dio el permiso de pantalla, se toma de verdad la zona (solo se anota su tamaño; la imagen se descarta).
                        self.zonaPrueba += " · recorte=\(App.pruebaRecorte())"
                        guard #available(macOS 14.0, *), CGPreflightScreenCaptureAccess(), let z = r else { self.zonaPrueba += " · captura=sin permiso en esta copia"; self.autoprueba2(carpeta); return }
                        let num = (p.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
                        self.tomar(num, NSRect(x: z.minX / p.frame.width, y: z.minY / p.frame.height, width: z.width / p.frame.width, height: z.height / p.frame.height)) { ok, texto, img in DispatchQueue.main.async { self.zonaPrueba += " · captura=\(ok ? texto : "falló: " + texto) (\((img?.count ?? 0) * 3 / 4 / 1024) KB)"; self.autoprueba2(carpeta) } }
                    }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { if let v = self.selector?.contentView as? SelectorZona { v.inicio = NSPoint(x: 10, y: 10); v.actual = NSPoint(x: 18, y: 15); v.listo?(v.recuadro.flatMap { $0.width >= 20 && $0.height >= 20 ? $0 : nil }) } }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { if let v = self.selector?.contentView as? SelectorZona { v.inicio = NSPoint(x: 100, y: 200); v.actual = NSPoint(x: 500, y: 450); v.display(); v.listo?(v.recuadro) } }
                return
            }
            if ProcessInfo.processInfo.environment["JAVI_PRUEBA_OCULTO"] != nil {
                // Como si lo llamaran con el avatar oculto: se guarda, «oye» una orden y debe aparecer con la página cargada.
                _ = self.windowShouldClose(self.window)
                let antes = "oculto=\(!self.visible)"
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { self.llamar("qué hora es") }
                DispatchQueue.main.asyncAfter(deadline: .now() + 14.0) {
                    self.web.evaluateJavaScript("document.getElementById('gate') ? String(document.getElementById('gate').hidden) + ' [' + (document.getElementById('gate-error')?.textContent || '') + '] ' + typeof window.__javiLlamado : 'sin página'") { r, _ in
                        self.ocultoPrueba = "\(antes) → visible=\(self.visible) cargada=\(self.cargada) entregada=\(self.ordenPendiente == nil) conversación=\((r as? String) ?? "?") viva=\(self.conversacionViva)"
                        self.autoprueba2(carpeta)
                    }
                }
                return
            }
            guard ProcessInfo.processInfo.environment["JAVI_PRUEBA_TARJETA"] != nil else { self.autoprueba2(carpeta); return }
            // Tarjeta de ejemplo y un aviso, como llegarían del servidor: la ventana se ensancha y la foto los muestra.
            let w0 = self.window.frame.width

            self.web.evaluateJavaScript("window.__miniPrueba && window.__miniPrueba()") { _, _ in }
            self.web.evaluateJavaScript("window.__javiAviso && window.__javiAviso({ id: 0, titulo: 'Nuevo interesado: Ana (ejemplo)' })") { r, _ in self.ultimoAviso = (r as? String) ?? "" }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
                self.tarjetaPrueba = "\(self.tarjetaLado ?? "sin"):\(Int(self.window.frame.width - w0))"
                self.autoprueba2(carpeta)
            }
        }
    }
    var arrastre = ""
    var tarjetaPrueba = ""
    func autoprueba2(_ carpeta: String) {
        let js = "JSON.stringify({url: location.href, titulo: document.title, compacto: document.body.classList.contains('compact'), flotante: document.documentElement.classList.contains('flotante'), fondo: getComputedStyle(document.body).backgroundImage.slice(0, 24) + ' ' + getComputedStyle(document.body).backgroundColor, lienzo: document.getElementById('stage').clientHeight, marca: window.__javiMac === true, ancho: innerWidth, alto: innerHeight, puntero: matchMedia('(pointer: fine)').matches, medios: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), avisos: 'Notification' in window, audio: (() => { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const e = c.state; c.close(); return e; } catch (x) { return 'error'; } })(), gate: getComputedStyle(document.getElementById('gate')).display, ua: navigator.userAgent.slice(-24)})"
        web.evaluateJavaScript(js) { r, e in
            let estado: [String: Any] = ["pagina": (r as? String) ?? "error: \(String(describing: e))", "modo": self.modo.rawValue, "sinMarco": self.window.styleMask == .borderless, "opaca": self.window.isOpaque, "sombra": self.window.hasShadow, "arrastre": self.arrastre, "saludo": [App.tocaSaludo(on: true, hora: 8, dia: 2, hoy: "b", ultimo: "a", inactivo: 3, bloqueada: false, ocupado: false), App.tocaSaludo(on: true, hora: 8, dia: 2, hoy: "a", ultimo: "a", inactivo: 3, bloqueada: false, ocupado: false), App.tocaSaludo(on: true, hora: 8, dia: 1, hoy: "b", ultimo: "a", inactivo: 3, bloqueada: false, ocupado: false), App.tocaSaludo(on: true, hora: 14, dia: 3, hoy: "b", ultimo: "a", inactivo: 3, bloqueada: false, ocupado: false), App.tocaSaludo(on: true, hora: 8, dia: 3, hoy: "b", ultimo: "a", inactivo: 3, bloqueada: true, ocupado: false), App.tocaSaludo(on: true, hora: 8, dia: 3, hoy: "b", ultimo: "a", inactivo: 300, bloqueada: false, ocupado: false), App.tocaSaludo(on: false, hora: 8, dia: 3, hoy: "b", ultimo: "a", inactivo: 3, bloqueada: false, ocupado: false), App.tocaSaludo(on: true, hora: 8, dia: 6, hoy: "b", ultimo: "a", inactivo: 3, bloqueada: false, ocupado: true)], "inactivo": CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!) < 100000, "bloqueadaAhora": ((CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool) == true, "zona": self.zonaPrueba, "oculto": self.ocultoPrueba, "llamado": self.llamadoPrueba, "oidoTramas": self.oido?.tramas ?? -1, "oido": [Oido.orden("Oye Javi, ábreme las noticias de Colombia") ?? "nil", Oido.orden("Xavi qué hora es") ?? "nil", Oido.orden("pásame el informe de ventas") ?? "nil", Oido.orden("Javi") ?? "nil"], "zonas": self.zonas.count, "zonaCentro": self.enZona(self.window.frame.width / 2, self.window.frame.height * 0.45), "zonaEsquina": self.enZona(3, 3), "tarjeta": self.tarjetaPrueba, "ultimoAviso": self.ultimoAviso, "nivel": self.window.level.rawValue, "marco": NSStringFromRect(self.window.frame), "todosLosEscritorios": self.window.collectionBehavior.contains(.canJoinAllSpaces), "tecla": self.teclaLista, "barra": self.estado?.button != nil, "permisoPedido": self.ultimoPermiso, "permisoMicDelMac": "\(AVCaptureDevice.authorizationStatus(for: .audio).rawValue)", "errorDeCarga": self.ultimoError, "microfono": self.micPrueba, "avisosRecibidos": self.sinVer, "avisosLlegados": self.llegados, "activa": NSApp.isActive, "oyenteVivo": self.oyenteVivo, "insignia": NSApp.dockTile.badgeLabel ?? "", "inicioSesion": "\(SMAppService.mainApp.status.rawValue)"]
            try? JSONSerialization.data(withJSONObject: estado, options: [.prettyPrinted]).write(to: URL(fileURLWithPath: carpeta + "/estado.json"))
            self.web.takeSnapshot(with: nil) { img, _ in
                if let t = img?.tiffRepresentation, let b = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? b.write(to: URL(fileURLWithPath: carpeta + "/ventana.png")) }
                NSApp.terminate(nil)
            }
        }
    }
}

let app = NSApplication.shared
let delegado = App()
app.delegate = delegado
app.setActivationPolicy(.regular)
app.run()
