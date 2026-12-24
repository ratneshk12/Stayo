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

module.exports = {
  google,
  verifyMail: mail && (() => mail.verify()),
  sendCode: mail && (async (email, code) => {
    await mail.sendMail({
      from: sender, to: { address: email, name: "" },
      subject: "Your Stayo sign-in code",
      text: "Your Stayo code is " + code + ". It expires in 5 minutes. Never share this code. If you didn't request it, ignore this email.",
    });
  }),
};
