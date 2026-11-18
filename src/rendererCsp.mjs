// Content-Security-Policy für das Hauptfenster (React-Renderer).
//
// Seit Review Punkt 12 zeigt der Renderer auch die Detailseite mit allen
// Freitexten einer Bewerbung an. React gibt diese Werte als Text aus; die CSP
// ist die zweite Verteidigungslinie: kein Inline-Script, kein eval, keine
// fremden Quellen, keine Formular-Ziele, kein <base>.
//
// Wird von vite.config.js nur in den Produktions-Build (dist/index.html)
// geschrieben, den Electron lädt. Der Vite-Dev-Server braucht Inline-Script
// für Hot Reload und bleibt deshalb ohne diese Meta-Angabe.
export const RENDERER_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

export function cspMetaTag(policy = RENDERER_CONTENT_SECURITY_POLICY) {
  return `<meta http-equiv="Content-Security-Policy" content="${policy}" />`
}
