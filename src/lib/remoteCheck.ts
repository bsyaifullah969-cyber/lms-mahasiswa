/**
 * Deteksi apakah browser mahasiswa sedang dijalankan dalam mode Remote Desktop,
 * Remote Browser Control (AnyDesk / TeamViewer / RDP / VNC / RustDesk / Chrome Remote Desktop),
 * atau Automasi Browser (WebDriver / Selenium / Playwright / Puppeteer).
 */

export interface RemoteCheckResult {
  checked: boolean;
  isRemote: boolean;
  reasons: string[];
  gpuRenderer?: string;
}

const REMOTE_GPU_PATTERNS = [
  /microsoft basic render/i,
  /remotefx/i,
  /\brdp\b/i,
  /citrix/i,
  /vmware/i,
  /virtualbox/i,
  /parallels/i,
  /swiftshader/i,
  /llvmpipe/i,
  /anydesk/i,
  /teamviewer/i,
  /chrome remote desktop/i,
  /splashtop/i,
  /parsec/i,
  /rustdesk/i,
  /\bvnc\b/i,
  /xrdp/i,
  /qemu/i,
  /bochs/i,
  /virtual display/i,
  /indirect display/i,
];

const REMOTE_DEVICE_PATTERNS = [
  /remote audio/i,
  /anydesk/i,
  /teamviewer/i,
  /rustdesk/i,
  /chrome remote desktop/i,
  /parsec/i,
  /splashtop/i,
  /ultravnc/i,
  /tightvnc/i,
  /realvnc/i,
  /\brdp\b/i,
  /citrix/i,
  /remote desktop/i,
];

export async function detectRemoteEnvironment(): Promise<RemoteCheckResult> {
  if (typeof window === "undefined") {
    return { checked: false, isRemote: false, reasons: [] };
  }

  const reasons: string[] = [];
  let gpuRenderer = "";

  // 1. Deteksi WebDriver / Automasi / Remote Debugging (CDP, Playwright, Puppeteer, Selenium)
  const nav = navigator as Navigator & { webdriver?: boolean };
  const win = window as unknown as Record<string, unknown>;
  const doc = document as unknown as Record<string, unknown>;

  if (nav.webdriver === true) {
    reasons.push("Browser dikendalikan secara remote / automasi (WebDriver aktif).");
  }

  const automationKeys = [
    "__playwright",
    "__pw_manual",
    "__puppeteer_evaluation_script__",
    "_selenium",
    "callSelenium",
    "_Selenium_IDE_Recorder",
    "__webdriver_evaluate",
    "__selenium_evaluate",
    "__fxdriver_evaluate",
    "__driver_unwrapped",
    "__webdriver_script_fn",
    "__browser_use",
    "__manus",
    "__comet",
    "__perplexity",
  ];
  const foundAutoKey = automationKeys.find((k) => k in win || k in doc);
  const hasCdcKey =
    Object.keys(win).some((k) => /^cdc_[a-z0-9]+/i.test(k)) ||
    Object.keys(doc).some((k) => /^\$cdc_[a-z0-9]+/i.test(k));

  if (foundAutoKey || hasCdcKey) {
    reasons.push("Terdeteksi skrip remote control / automasi browser (CDP/Selenium/Playwright).");
  }

  if (/HeadlessChrome|PhantomJS|SlimerJS/i.test(navigator.userAgent)) {
    reasons.push("Browser berjalan dalam mode headless / remote.");
  }

  // 1b. Deteksi Chrome DevTools Protocol (CDP) / Browser Agent (Antigravity, Puppeteer CDP, Extension Agent)
  // Saat CDP Runtime.enable aktif atau DevTools terbuka, V8 akan mengevaluasi getter `stack` pada Error saat dipanggil di console.debug.
  try {
    let cdpDetected = false;
    const errProbe = new Error();
    Object.defineProperty(errProbe, "stack", {
      get() {
        cdpDetected = true;
        return "";
      },
    });
    // eslint-disable-next-line no-console
    console.debug(errProbe);
    if (cdpDetected) {
      reasons.push(
        "Terdeteksi koneksi Chrome DevTools Protocol (CDP) / Agent AI Browser aktif."
      );
    }
  } catch {
    // ignore
  }

  // 2. Deteksi Remote Desktop / Virtual GPU lewat WebGL Renderer
  try {
    const canvas = document.createElement("canvas");
    const gl =
      (canvas.getContext("webgl") as WebGLRenderingContext | null) ||
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
        const vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || "");
        gpuRenderer = `${vendor} ${renderer}`.trim();
        if (REMOTE_GPU_PATTERNS.some((re) => re.test(gpuRenderer))) {
          reasons.push(
            `Terdeteksi layar virtual / Remote Desktop (GPU: ${gpuRenderer}).`
          );
        }
      }
    }
  } catch {
    // ignore WebGL error
  }

  // 3. Deteksi kedalaman warna layar rendah khas sesi RDP / VNC
  if (typeof window.screen?.colorDepth === "number" && window.screen.colorDepth < 24) {
    reasons.push(
      `Kedalaman warna layar rendah (${window.screen.colorDepth}-bit) yang terindikasi sesi Remote Desktop (RDP/VNC).`
    );
  }

  // 4. Deteksi perangkat audio/kamera virtual dari aplikasi Remote Desktop (RDP, AnyDesk, TeamViewer, dll.)
  try {
    if (navigator.mediaDevices?.enumerateDevices) {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const matched = devices.filter(
        (d) => d.label && REMOTE_DEVICE_PATTERNS.some((re) => re.test(d.label))
      );
      if (matched.length > 0) {
        const names = Array.from(new Set(matched.map((m) => m.label))).slice(0, 3);
        reasons.push(
          `Terdeteksi perangkat remote desktop aktif: ${names.join(", ")}.`
        );
      }
    }
  } catch {
    // ignore enumerateDevices error
  }

  return {
    checked: true,
    isRemote: reasons.length > 0,
    reasons,
    gpuRenderer,
  };
}
