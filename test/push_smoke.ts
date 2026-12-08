import webpush from "npm:web-push@3.6.7";
const keys = webpush.generateVAPIDKeys();
// Een echte P-256 sleutel als 'browser'
const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const auth = b64u(crypto.getRandomValues(new Uint8Array(16)));
webpush.setVapidDetails("mailto:test@example.com", keys.publicKey, keys.privateKey);
const d = webpush.generateRequestDetails(
  { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: b64u(raw), auth } },
  JSON.stringify({ title: "Isabel +20", body: "Badkamer schoonmaken" }), { TTL: 60 });
console.log("method", d.method, "| body bytes", d.body.length, "| headers", Object.keys(d.headers).join(","));
console.log("auth header ok:", String(d.headers.Authorization).startsWith("vapid t="));
