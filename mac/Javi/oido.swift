// Oído local: reconoce el nombre del avatar DENTRO del Mac con el reconocimiento de voz de Apple, sin enviar audio a
// ningún servicio (se exige el modo «en el dispositivo»; si este Mac no lo tiene para el idioma, no arranca).
// Por ahora solo lo usa la prueba «Probar si me oyes decir Javi»: muestra lo que oye; no abre conversaciones ni guarda nada.
import AVFoundation
import Speech

final class Oido: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    /// Cómo puede escribir «Javi» el reconocedor (sin tildes ni mayúsculas).
    static let nombres: Set<String> = ["javi", "jabi", "javy", "yavi", "xavi", "havi", "javier", "jabier", "xavier"]
    static let idioma = "es-MX"                                   // el único español que este Mac reconoce sin salir del computador
    private let cola = DispatchQueue(label: "com.minijavi.oido")
    private let reconocedor = SFSpeechRecognizer(locale: Locale(identifier: Oido.idioma))
    private var sesion: AVCaptureSession?
    private var micros: [AVCaptureDevice] = []
    private var indice = 0, elegido = false, activo = false
    private var pico: Float = 0, desde = Date(), cambio = Date()
    private var pedido: SFSpeechAudioBufferRecognitionRequest?
    private var tarea: SFSpeechRecognitionTask?
    private var texto = "", serie = 0
    /// (lo oído, lo que vino después del nombre o nil si no lo nombró, frase terminada)
    var alOir: ((String, String?, Bool) -> Void)?
    var alEstado: ((String) -> Void)?

    private func estado(_ t: String) { DispatchQueue.main.async { self.alEstado?(t) } }

    /// El texto después del nombre, o nil si la frase no lo trae.
    static func orden(_ frase: String) -> String? {
        let palabras = frase.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init)
        guard let i = palabras.firstIndex(where: { nombres.contains($0.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()) }) else { return nil }
        return palabras[(i + 1)...].joined(separator: " ")
    }

    func empezar() {
        guard let r = reconocedor, r.supportsOnDeviceRecognition else { estado("Este Mac no puede reconocer voz en español sin internet: la prueba no arranca."); return }
        SFSpeechRecognizer.requestAuthorization { permiso in
            guard permiso == .authorized else { self.estado("Falta el permiso de Reconocimiento de voz para Javi (Ajustes del Sistema → Privacidad y seguridad)."); return }
            AVCaptureDevice.requestAccess(for: .audio) { ok in
                guard ok else { self.estado("Falta el permiso del micrófono para Javi."); return }
                self.cola.async {
                    let tipos: [AVCaptureDevice.DeviceType]
                    if #available(macOS 14.0, *) { tipos = [.microphone, .external] } else { tipos = [.builtInMicrophone, .externalUnknown] }
                    self.micros = AVCaptureDevice.DiscoverySession(deviceTypes: tipos, mediaType: .audio, position: .unspecified).devices
                    guard !self.micros.isEmpty else { self.estado("No encontré ningún micrófono."); return }
                    self.activo = true; self.abrir(0)
                }
            }
        }
    }
    func parar() { cola.async { self.activo = false; self.sesion?.stopRunning(); self.sesion = nil; self.tarea?.cancel(); self.tarea = nil; self.pedido = nil } }

    /// Abre un micrófono. El que macOS da por defecto puede estar mudo (portátil con la tapa cerrada): se prueban en orden
    /// y se queda con el primero que traiga señal.
    private func abrir(_ i: Int) {
        sesion?.stopRunning()
        indice = i; elegido = false; pico = 0; desde = Date()
        let s = AVCaptureSession()
        guard let entrada = try? AVCaptureDeviceInput(device: micros[i]), s.canAddInput(entrada) else { siguiente(); return }
        s.addInput(entrada)
        let salida = AVCaptureAudioDataOutput(); salida.setSampleBufferDelegate(self, queue: cola)
        guard s.canAddOutput(salida) else { siguiente(); return }
        s.addOutput(salida); sesion = s; s.startRunning()
        estado("Probando el micrófono «\(micros[i].localizedName)»…")
        nuevoPedido()
    }
    private func siguiente() {
        if indice + 1 < micros.count { abrir(indice + 1) } else if indice != 0 { abrir(0) } else { elegido = true; estado("El micrófono «\(micros[0].localizedName)» no trae señal.") }
    }
    private func nuevoPedido() {
        tarea?.cancel(); serie += 1; let mia = serie
        texto = ""; cambio = Date()
        let p = SFSpeechAudioBufferRecognitionRequest()
        p.requiresOnDeviceRecognition = true                       // nada de audio sale del Mac
        p.shouldReportPartialResults = true; p.contextualStrings = ["Javi"]
        pedido = p
        tarea = reconocedor?.recognitionTask(with: p) { r, e in
            self.cola.async {
                guard mia == self.serie else { return }
                if let r = r {
                    let t = r.bestTranscription.formattedString
                    if t != self.texto { self.texto = t; self.cambio = Date(); self.avisar(false) }
                    if r.isFinal { self.cerrarFrase() }
                } else if e != nil, self.activo { self.cola.asyncAfter(deadline: .now() + 0.4) { if mia == self.serie { self.nuevoPedido() } } }
            }
        }
    }
    private func avisar(_ fin: Bool) { let t = texto, o = Oido.orden(texto); DispatchQueue.main.async { self.alOir?(t, o, fin) } }
    private func cerrarFrase() { if !texto.isEmpty { avisar(true) }; if activo { nuevoPedido() } }

    func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard activo else { return }
        pico = max(pico, Oido.nivel(sb))
        if !elegido {
            if pico > 3e-4 { elegido = true; estado("Oyendo por «\(micros[indice].localizedName)». Di «Javi…» y una orden.") }
            else if Date().timeIntervalSince(desde) > 1.2 { siguiente(); return }
        }
        pedido?.appendAudioSampleBuffer(sb)
        // Una frase termina cuando el texto deja de cambiar un par de segundos; un pedido muy largo también se cierra.
        if !texto.isEmpty, Date().timeIntervalSince(cambio) > 1.8 { cerrarFrase() }
        else if texto.isEmpty, Date().timeIntervalSince(cambio) > 45 { nuevoPedido() }
    }
    /// Pico de la trama (0 a 1), para saber si el micrófono trae señal.
    static func nivel(_ sb: CMSampleBuffer) -> Float {
        guard let fd = CMSampleBufferGetFormatDescription(sb), let d = CMAudioFormatDescriptionGetStreamBasicDescription(fd)?.pointee, let bb = CMSampleBufferGetDataBuffer(sb) else { return 0 }
        var largo = 0; var p: UnsafeMutablePointer<Int8>?
        guard CMBlockBufferGetDataPointer(bb, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &largo, dataPointerOut: &p) == kCMBlockBufferNoErr, let base = p else { return 0 }
        var m: Float = 0
        if d.mFormatFlags & kAudioFormatFlagIsFloat != 0, d.mBitsPerChannel == 32 {
            base.withMemoryRebound(to: Float.self, capacity: largo / 4) { f in for i in stride(from: 0, to: largo / 4, by: 3) { m = max(m, abs(f[i])) } }
        } else if d.mBitsPerChannel == 16 {
            base.withMemoryRebound(to: Int16.self, capacity: largo / 2) { f in for i in stride(from: 0, to: largo / 2, by: 3) { m = max(m, abs(Float(f[i])) / 32768) } }
        }
        return m
    }
}
