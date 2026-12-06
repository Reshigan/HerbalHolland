// Writes the "get the app" QR codes for social posts: npx tsx scripts/qr-get-app.ts
import { writeFileSync } from "node:fs";
import QRCode from "qrcode";

const link = `${process.env.APP_URL ?? "https://shop.herbalholland.com"}/get?src=social`;
const opts = { errorCorrectionLevel: "M" as const, margin: 2, color: { dark: "#0c0a09", light: "#ffffff" } };
writeFileSync("public/social/qr-get-app.svg", await QRCode.toString(link, { ...opts, type: "svg" }));
await QRCode.toFile("public/social/qr-get-app.png", link, { ...opts, width: 1080 });
console.log(link);
