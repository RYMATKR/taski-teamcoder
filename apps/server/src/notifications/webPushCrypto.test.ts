// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";

import { describe, expect, it } from "@effect/vitest";

import { encryptPushPayload, generateVapidKeys, vapidAuthorization } from "./webPushCrypto.ts";

/** The browser's side of RFC 8291, to prove a subscriber can read what we send. */
function decrypt(message: Uint8Array, receiver: NodeCrypto.ECDH, authSecret: Buffer): string {
  const bytes = Buffer.from(message);
  const salt = bytes.subarray(0, 16);
  const idLength = bytes.readUInt8(20);
  const senderPublic = bytes.subarray(21, 21 + idLength);
  const body = bytes.subarray(21 + idLength);
  const shared = receiver.computeSecret(senderPublic);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    receiver.getPublicKey(),
    senderPublic,
  ]);
  const hkdf = (ikm: Uint8Array, s: Uint8Array, info: string | Buffer, length: number) =>
    Buffer.from(NodeCrypto.hkdfSync("sha256", ikm, s, info, length));
  const ikm = hkdf(shared, authSecret, keyInfo, 32);
  const decipher = NodeCrypto.createDecipheriv(
    "aes-128-gcm",
    hkdf(ikm, salt, "Content-Encoding: aes128gcm\0", 16),
    hkdf(ikm, salt, "Content-Encoding: nonce\0", 12),
  );
  decipher.setAuthTag(body.subarray(body.length - 16));
  const plain = Buffer.concat([
    decipher.update(body.subarray(0, body.length - 16)),
    decipher.final(),
  ]);
  expect(plain.at(-1)).toBe(2);
  return plain.subarray(0, -1).toString("utf8");
}

describe("web push crypto", () => {
  it("encrypts a payload only the subscriber can read", () => {
    const receiver = NodeCrypto.createECDH("prime256v1");
    receiver.generateKeys();
    const authSecret = NodeCrypto.randomBytes(16);
    const message = encryptPushPayload(Buffer.from('{"title":"完了しました"}'), {
      p256dh: receiver.getPublicKey().toString("base64url"),
      auth: authSecret.toString("base64url"),
    });
    expect(decrypt(message, receiver, authSecret)).toBe('{"title":"完了しました"}');
  });

  it("signs a VAPID token the push service can verify with the public key", () => {
    const keys = generateVapidKeys();
    const header = vapidAuthorization({
      keys,
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      subject: "mailto:someone@example.com",
      nowSeconds: 1_800_000_000,
    });
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, head, claims, signature, publicKey] = match!;
    expect(publicKey).toBe(keys.publicKey);
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_800_000_000 + 12 * 60 * 60,
      sub: "mailto:someone@example.com",
    });
    const verifier = NodeCrypto.createPublicKey({
      key: Buffer.concat([
        // SPKI prefix for an uncompressed P-256 point.
        Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex"),
        Buffer.from(publicKey!, "base64url"),
      ]),
      format: "der",
      type: "spki",
    });
    expect(
      NodeCrypto.verify(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: verifier, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature!, "base64url"),
      ),
    ).toBe(true);
  });
});
