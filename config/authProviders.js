const { OAuth2Client } = require("google-auth-library");
const nodemailer = require("nodemailer");

const env = process.env;
const callback = env.GOOGLE_CALLBACK_URL || "http://localhost:3000/auth/google/callback";
const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET &&
  (env.NODE_ENV !== "production" || callback.startsWith("https://"))
  ? new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, callback)
  : null;
const port = Number(env.SMTP_PORT || 587);
const gmail = env.SMTP_HOST === "smtp.gmail.com";
const sender = env.SMTP_FROM || (gmail && env.SMTP_USER);
const password = gmail ? env.SMTP_PASS?.replace(/\s/g, "") : env.SMTP_PASS;
const mail = env.SMTP_HOST && env.SMTP_USER && password && sender
  ? nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: true,
    auth: { user: env.SMTP_USER, pass: password },
    connectionTimeout: 10000, socketTimeout: 15000,
  }) : null;

// Email links must point to our configured site, independent of the incoming Host header.
function siteOrigin() {
  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
  const hosted = env.NODE_ENV === "production" || env.VERCEL;
  const address = env.APP_URL || (vercelHost && "https://" + vercelHost) ||
    (!hosted && "http://localhost:" + (env.PORT || 3000));
  if (!address || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.protocol === "https:" || (!hosted && url.protocol === "http:")) return url.origin;
  return null;
}

const origin = siteOrigin();
const resetMinutes = 15;
module.exports = {
  google, resetMinutes,
  verifyMail: mail && (() => mail.verify()),
  sendResetLink: mail && origin && (async (email, token) => {
    const link = new URL("/reset-password", origin);
    link.searchParams.set("token", token);
    await mail.sendMail({
      from: sender, to: { address: email, name: "" },
      subject: "Reset your Stayo password",
      text: "Use this link to choose a new password for Stayo. It expires in " + resetMinutes +
        " minutes and works once.\n\n" + link.href + "\n\nIf you didn't request this, ignore this email.",
    });
  }),
  sendResetNotice: mail && (email => mail.sendMail({
    from: sender, to: { address: email, name: "" },
    subject: "Your Stayo password was changed",
    text: "Your Stayo password has been reset and your previous sessions have ended. If you didn't make this change, secure your email account and reset your Stayo password immediately.",
  })),
};
