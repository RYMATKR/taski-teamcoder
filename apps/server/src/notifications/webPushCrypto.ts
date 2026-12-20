// @effect-diagnostics nodeBuiltinImport:off
// Web Push without a dependency: RFC 8291 (aes128gcm payload) and RFC 8292 (VAPID).
import * as NodeCrypto from "node:crypto";

export interface VapidKeys {
  /** Uncompressed P-256 public key, base64url; browsers take it as `applicationServerKey`. */
  readonly publicKey: string;
  /** PKCS#8 PEM. */
  readonly privateKeyPem: string;
}

export interface PushSubscriptionKeys {
  readonly p256dh: string;
  readonly auth: string;
}

const RECORD_SIZE = 4096;

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = NodeCrypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  return {
    publicKey: base64url(rawPublicKey(publicKey)),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

function rawPublicKey(key: NodeCrypto.KeyObject): Uint8Array {
  // The last 65 bytes of a P-256 SPKI are the uncompressed point.
  const spki = key.export({ type: "spki", format: "der" });
  return spki.subarray(spki.length - 65);
}

/** Signed `Authorization` header value for one push service origin. */
export function vapidAuthorization(input: {
  readonly keys: VapidKeys;
  readonly endpoint: string;
  readonly subject: string;
  readonly nowSeconds: number;
}): string {
  const header = base64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64url(
    Buffer.from(
      JSON.stringify({
        aud: new URL(input.endpoint).origin,
        exp: input.nowSeconds + 12 * 60 * 60,
        sub: input.subject,
      }),
    ),
  );
  const signature = NodeCrypto.sign("sha256", Buffer.from(`${header}.${claims}`), {
    key: input.keys.privateKeyPem,
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${header}.${claims}.${base64url(signature)}, k=${input.keys.publicKey}`;
}

const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number) =>
  Buffer.from(NodeCrypto.hkdfSync("sha256", ikm, salt, info, length));

/** One aes128gcm record holding `payload`, encrypted for the subscription's keys. */
export function encryptPushPayload(
  payload: Uint8Array,
  subscription: PushSubscriptionKeys,
): Uint8Array {
  const ephemeral = NodeCrypto.createECDH("prime256v1");
  const senderPublic = ephemeral.generateKeys();
  const salt = NodeCrypto.randomBytes(16);
  const receiverPublic = Buffer.from(subscription.p256dh, "base64url");
  const authSecret = Buffer.from(subscription.auth, "base64url");
  const shared = ephemeral.computeSecret(receiverPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), receiverPublic, senderPublic]);
  const ikm = hkdf(shared, authSecret, keyInfo, 32);
  const cek = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = NodeCrypto.createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02 marks the last (only) record.
  const body = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(16 + 4 + 1);
  Buffer.from(salt).copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(senderPublic.length, 20);
  return Buffer.concat([header, senderPublic, body]);
}
